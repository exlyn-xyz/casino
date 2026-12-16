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
        const adminUid = decoded.uid;

        const adminUser = await db.collection('users').doc(adminUid).get();
        if (!adminUser.exists || adminUser.data().role !== 'admin') return res.status(403).json({ error: 'Admin only' });

        const { requestId, action } = req.body;
        if (!requestId || !action) return res.status(400).json({ error: 'Missing requestId or action' });

        const reqRef = db.collection('affiliateWithdrawals').doc(requestId);
        const reqSnap = await reqRef.get();
        if (!reqSnap.exists) return res.status(404).json({ error: 'Request not found' });
        const data = reqSnap.data();
        if (data.status !== 'pending') return res.status(400).json({ error: 'Request already processed' });

        if (action === 'approve') {
            await reqRef.update({ status: 'approved', updatedAt: Date.now() });
        } else if (action === 'reject') {
            const affRef = db.collection('affiliates').doc(data.affiliateUid);
            await affRef.update({
                availableBalance: admin.firestore.FieldValue.increment(data.amount),
                updatedAt: Date.now()
            });
            await reqRef.update({ status: 'rejected', updatedAt: Date.now() });
        } else {
            return res.status(400).json({ error: 'Invalid action' });
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Withdraw approval error:', error);
        res.status(500).json({ error: error.message });
    }
});

exports.handler = serverless(app);
