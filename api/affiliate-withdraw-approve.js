// api/affiliate-withdraw-approve.js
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
        const adminUid = decoded.uid;

        // Check admin role
        const adminSnap = await db.collection('users').doc(adminUid).get();
        if (!adminSnap.exists || adminSnap.data().role !== 'admin') {
            return res.status(403).json({ error: 'Forbidden: Admin only' });
        }

        const { requestId, action } = req.body; // action: 'approve' or 'reject'
        if (!requestId || !action) {
            return res.status(400).json({ error: 'Missing requestId or action' });
        }

        const reqRef = db.collection('affiliateWithdrawals').doc(requestId);
        const reqSnap = await reqRef.get();
        if (!reqSnap.exists) {
            return res.status(404).json({ error: 'Request not found' });
        }
        const reqData = reqSnap.data();
        if (reqData.status !== 'pending') {
            return res.status(400).json({ error: 'Request already processed' });
        }

        if (action === 'approve') {
            // Deduct from affiliate balance and credit to user balance
            const affRef = db.collection('affiliates').doc(reqData.affiliateUid);
            const userRef = db.collection('users').doc(reqData.affiliateUid);

            await db.runTransaction(async (tx) => {
                const affSnap = await tx.get(affRef);
                const userSnap = await tx.get(userRef);
                if (!affSnap.exists) throw new Error('Affiliate not found');
                const affData = affSnap.data();
                if ((affData.availableBalance || 0) < reqData.amount) {
                    throw new Error('Insufficient balance');
                }

                // Deduct from affiliate available balance
                tx.update(affRef, {
                    availableBalance: (affData.availableBalance || 0) - reqData.amount,
                    updatedAt: Date.now()
                });

                // Credit to user main balance
                const userData = userSnap.exists ? userSnap.data() : { balance: 0 };
                tx.update(userRef, {
                    balance: (userData.balance || 0) + reqData.amount
                });

                // Update withdrawal request status
                tx.update(reqRef, {
                    status: 'approved',
                    processedAt: Date.now()
                });

                // Log transaction
                const txnRef = db.collection('transactions').doc();
                tx.set(txnRef, {
                    uid: reqData.affiliateUid,
                    type: 'affiliate_withdrawal',
                    amount: reqData.amount,
                    description: `Affiliate withdrawal (${requestId}) approved`,
                    timestamp: Date.now()
                });
            });

            // Notify affiliate
            await db.collection('notifications').add({
                uid: reqData.affiliateUid,
                message: `✅ Your withdrawal of ${reqData.amount} ৳ has been approved and credited to your main balance.`,
                type: 'system',
                timestamp: Date.now(),
                read: false
            });

            res.json({ success: true, message: 'Withdrawal approved' });
        } else if (action === 'reject') {
            await reqRef.update({
                status: 'rejected',
                processedAt: Date.now()
            });
            await db.collection('notifications').add({
                uid: reqData.affiliateUid,
                message: `❌ Your withdrawal of ${reqData.amount} ৳ has been rejected.`,
                type: 'system',
                timestamp: Date.now(),
                read: false
            });
            res.json({ success: true, message: 'Withdrawal rejected' });
        } else {
            res.status(400).json({ error: 'Invalid action' });
        }
    } catch (error) {
        console.error('Withdrawal approval error:', error);
        res.status(500).json({ error: error.message });
    }
});

exports.handler = serverless(app);
