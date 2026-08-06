// api/affiliate/stats/index.js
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
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        const idToken = authHeader.split('Bearer ')[1];
        const decoded = await admin.auth().verifyIdToken(idToken);
        const uid = decoded.uid;

        const affRef = db.collection('affiliates').doc(uid);
        const affSnap = await affRef.get();
        if (!affSnap.exists) {
            return res.status(404).json({ error: 'Affiliate not found' });
        }
        const data = affSnap.data();

        // Check status
        if (data.status !== 'active') {
            return res.status(403).json({ error: `Affiliate account is ${data.status}. Please contact support.` });
        }

        // Build referred users details
        const referredUserIds = data.referredUsers || [];
        const userPromises = referredUserIds.map(async (uid) => {
            const userSnap = await db.collection('users').doc(uid).get();
            if (userSnap.exists) {
                const user = userSnap.data();
                // Compute deposit count and total from commissions list for this user
                const userCommissions = (data.commissions || []).filter(c => c.userId === uid);
                const depositCount = userCommissions.length;
                const totalDeposit = userCommissions.reduce((sum, c) => sum + c.depositAmount, 0);
                const commissionEarned = userCommissions.reduce((sum, c) => sum + c.commission, 0);
                return {
                    uid,
                    name: user.name || 'User',
                    email: user.email || '',
                    depositCount,
                    totalDeposit,
                    commissionEarned
                };
            }
            return null;
        });
        const referredUsers = (await Promise.all(userPromises)).filter(Boolean);

        // Build commissions with user names
        const commissions = (data.commissions || []).map(c => {
            const refUser = referredUsers.find(u => u.uid === c.userId);
            return {
                ...c,
                userName: refUser ? refUser.name : 'User'
            };
        });
        commissions.sort((a, b) => b.timestamp - a.timestamp);

        res.json({
            totalEarnings: data.totalEarnings || 0,
            availableBalance: data.availableBalance || 0,
            referredUsers,
            commissions,
            referralCode: data.referralCode || '',
            status: data.status
        });
    } catch (error) {
        console.error('Affiliate stats error:', error);
        res.status(500).json({ error: error.message });
    }
};
