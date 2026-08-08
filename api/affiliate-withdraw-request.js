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

    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
        const idToken = authHeader.split('Bearer ')[1];
        const decoded = await admin.auth().verifyIdToken(idToken);
        const uid = decoded.uid;

        const { amount, bankDetails } = req.body;
        if (!amount || amount < 100) return res.status(400).json({ error: 'Minimum withdrawal is 100 ৳' });

        const affRef = db.collection('affiliates').doc(uid);
        const affSnap = await affRef.get();
        if (!affSnap.exists) return res.status(404).json({ error: 'Affiliate not found' });
        const affData = affSnap.data();
        if (affData.status !== 'active') return res.status(403).json({ error: 'Affiliate not active' });

        const available = affData.availableBalance || 0;
        if (amount > available) return res.status(400).json({ error: 'Insufficient balance' });

        await affRef.update({
            availableBalance: available - amount,
            updatedAt: Date.now()
        });

        const withdrawal = {
            affiliateUid: uid,
            amount,
            bankDetails: bankDetails || '',
            status: 'pending',
            createdAt: Date.now(),
            updatedAt: Date.now()
        };
        const ref = await db.collection('affiliateWithdrawals').add(withdrawal);

        res.json({ success: true, requestId: ref.id });
    } catch (error) {
        console.error('Withdraw request error:', error);
        res.status(500).json({ error: error.message });
    }
});

exports.handler = serverless(app);
