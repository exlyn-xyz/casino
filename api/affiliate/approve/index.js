// api/affiliate/approve/index.js
const admin = require('firebase-admin');

if (!admin.apps.length) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: 'kmhiu-2693c'
    });
}
const db = admin.firestore();

module.exports = async (req, res) => {
    try {
        if (req.method !== 'POST') {
            return res.status(405).json({ error: 'Method not allowed' });
        }

        // Admin auth check
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        const idToken = authHeader.split('Bearer ')[1];
        const decoded = await admin.auth().verifyIdToken(idToken);
        const adminUid = decoded.uid;

        // Verify admin role
        const adminUser = await db.collection('users').doc(adminUid).get();
        if (!adminUser.exists || adminUser.data().role !== 'admin') {
            return res.status(403).json({ error: 'Forbidden: Admin only' });
        }

        const { uid, action } = req.body; // action: 'approve' or 'reject'
        if (!uid || !action) {
            return res.status(400).json({ error: 'Missing uid or action' });
        }

        const affRef = db.collection('affiliates').doc(uid);
        const affSnap = await affRef.get();
        if (!affSnap.exists) {
            return res.status(404).json({ error: 'Affiliate not found' });
        }
        const affData = affSnap.data();

        if (affData.status !== 'pending') {
            return res.status(400).json({ error: 'Affiliate is not pending approval' });
        }

        if (action === 'approve') {
            // Generate unique referral code for affiliate
            const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
            let code;
            let existing;
            do {
                code = '';
                for (let i = 0; i < 8; i++) {
                    code += CHARS[Math.floor(Math.random() * CHARS.length)];
                }
                const snap = await db.collection('affiliates').where('referralCode', '==', code).get();
                existing = !snap.empty;
            } while (existing);

            await affRef.update({
                status: 'active',
                referralCode: code,
                approvedAt: Date.now(),
                updatedAt: Date.now()
            });

            // Also update user doc to mark as affiliate (optional)
            await db.collection('users').doc(uid).update({ isAffiliate: true, affiliateCode: code });

            // Notify user
            await db.collection('notifications').add({
                uid,
                message: '🎉 Your affiliate application has been approved! You can now start earning commissions.',
                type: 'system',
                timestamp: Date.now(),
                read: false
            });

            res.json({ success: true, message: 'Affiliate approved', referralCode: code });
        } else if (action === 'reject') {
            await affRef.update({ status: 'rejected', updatedAt: Date.now() });
            await db.collection('notifications').add({
                uid,
                message: 'Your affiliate application was rejected. Please contact support for more information.',
                type: 'system',
                timestamp: Date.now(),
                read: false
            });
            res.json({ success: true, message: 'Affiliate rejected' });
        } else {
            res.status(400).json({ error: 'Invalid action' });
        }
    } catch (error) {
        console.error('Affiliate approve error:', error);
        res.status(500).json({ error: error.message });
    }
};
