const admin = require('firebase-admin');
const serverless = require('serverless-http');
const express = require('express');

if (!admin.apps.length) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount), projectId: 'kmhiu-2693c' });
}
const db = admin.firestore();

const app = express();
app.use(express.json());

app.post('*', async (req, res) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
    if (req.method === 'OPTIONS') return res.status(200).json({});

    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
        const idToken = authHeader.split('Bearer ')[1];
        const decoded = await admin.auth().verifyIdToken(idToken);
        const adminUid = decoded.uid;

        const adminUser = await db.collection('users').doc(adminUid).get();
        if (!adminUser.exists || adminUser.data().role !== 'admin') return res.status(403).json({ error: 'Forbidden: Admin only' });

        const { uid, action } = req.body;
        if (!uid || !action) return res.status(400).json({ error: 'Missing uid or action' });

        const affRef = db.collection('affiliates').doc(uid);
        const affSnap = await affRef.get();
        if (!affSnap.exists) return res.status(404).json({ error: 'Affiliate not found' });
        if (affSnap.data().status !== 'pending') return res.status(400).json({ error: 'Not pending approval' });

        if (action === 'approve') {
            const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
            let code, existing;
            do {
                code = '';
                for (let i = 0; i < 8; i++) code += CHARS[Math.floor(Math.random() * CHARS.length)];
                const snap = await db.collection('affiliates').where('referralCode', '==', code).get();
                existing = !snap.empty;
            } while (existing);

            await affRef.update({
                status: 'active',
                referralCode: code,
                approvedAt: Date.now(),
                updatedAt: Date.now()
            });
            await db.collection('users').doc(uid).update({ isAffiliate: true, affiliateCode: code });
            await db.collection('notifications').add({
                uid,
                message: '🎉 Your affiliate application has been approved! Start earning now.',
                type: 'system',
                timestamp: Date.now(),
                read: false
            });
            res.json({ success: true, message: 'Affiliate approved', referralCode: code });
        } else if (action === 'reject') {
            await affRef.update({ status: 'rejected', updatedAt: Date.now() });
            await db.collection('notifications').add({
                uid,
                message: 'Your affiliate application was rejected. Contact support.',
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
});

exports.handler = serverless(app);
