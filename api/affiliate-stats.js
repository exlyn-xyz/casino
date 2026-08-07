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

app.get('*', async (req, res) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
    if (req.method === 'OPTIONS') return res.status(200).json({});

    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
        const idToken = authHeader.split('Bearer ')[1];
        const decoded = await admin.auth().verifyIdToken(idToken);
        const uid = decoded.uid;

        const affSnap = await db.collection('affiliates').doc(uid).get();
        if (!affSnap.exists) return res.status(404).json({ error: 'Affiliate not found' });
        const data = affSnap.data();
        if (data.status !== 'active') return res.status(403).json({ error: `Affiliate account is ${data.status}.` });

        const referredUserIds = data.referredUsers || [];
        const userPromises = referredUserIds.map(async (uid) => {
            const userSnap = await db.collection('users').doc(uid).get();
            if (!userSnap.exists) return null;
            const user = userSnap.data();
            const userCommissions = (data.commissions || []).filter(c => c.userId === uid);
            return {
                uid,
                name: user.name || 'User',
                email: user.email || '',
                depositCount: userCommissions.length,
                totalDeposit: userCommissions.reduce((s, c) => s + c.depositAmount, 0),
                commissionEarned: userCommissions.reduce((s, c) => s + c.commission, 0)
            };
        });
        const referredUsers = (await Promise.all(userPromises)).filter(Boolean);

        const commissions = (data.commissions || []).map(c => {
            const refUser = referredUsers.find(u => u.uid === c.userId);
            return { ...c, userName: refUser ? refUser.name : 'User' };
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
});

exports.handler = serverless(app);
