// api/affiliate-withdraw-request.js
const express = require('express');
const serverless = require('serverless-http');
const admin = require('firebase-admin');

if (!admin.apps.length) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: 'kmhiu-2693c'
    });
}
const db = admin.firestore();

const app = express();
app.use(express.json());

app.post('*', async (req, res) => {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        const idToken = authHeader.split('Bearer ')[1];
        const decoded = await admin.auth().verifyIdToken(idToken);
        const uid = decoded.uid;

        const { amount, bankDetails } = req.body;
        if (!amount || amount < 100) {
            return res.status(400).json({ error: 'Minimum withdrawal amount is 100 ৳' });
        }

        // Check affiliate exists and has enough balance
        const affRef = db.collection('affiliates').doc(uid);
        const affSnap = await affRef.get();
        if (!affSnap.exists || affSnap.data().status !== 'active') {
            return res.status(403).json({ error: 'Affiliate account not active' });
        }
        const data = affSnap.data();
        if ((data.availableBalance || 0) < amount) {
            return res.status(400).json({ error: 'Insufficient available balance' });
        }

        // Create withdrawal request
        const withdrawal = {
            affiliateUid: uid,
            amount: amount,
            status: 'pending',
            bankDetails: bankDetails || '',
            createdAt: Date.now(),
            updatedAt: Date.now()
        };
        const ref = await db.collection('affiliateWithdrawals').add(withdrawal);

        // Optionally, we could deduct from available balance immediately? But better to deduct on approval.
        // We'll keep it as pending.

        res.json({ success: true, requestId: ref.id });
    } catch (error) {
        console.error('Withdrawal request error:', error);
        res.status(500).json({ error: error.message });
    }
});

exports.handler = serverless(app);
