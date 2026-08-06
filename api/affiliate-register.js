// api/affiliate-register.js
const express = require('express');
const serverless = require('serverless-http');
const admin = require('firebase-admin');

if (!admin.apps.length) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount), projectId: 'kmhiu-2693c' });
}
const db = admin.firestore();

const app = express();
app.use(express.json());

app.post('*', async (req, res) => {
    // CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
        const idToken = authHeader.split('Bearer ')[1];
        const decoded = await admin.auth().verifyIdToken(idToken);
        const uid = decoded.uid;

        const userSnap = await db.collection('users').doc(uid).get();
        if (!userSnap.exists) return res.status(404).json({ error: 'User not found' });

        const affSnap = await db.collection('affiliates').doc(uid).get();
        if (affSnap.exists) {
            const status = affSnap.data().status;
            if (status === 'active') return res.status(400).json({ error: 'Already an active affiliate.' });
            if (status === 'pending') return res.status(400).json({ error: 'Application pending approval.' });
            return res.status(400).json({ error: 'Application rejected. Contact support.' });
        }

        const userData = userSnap.data();
        await db.collection('affiliates').doc(uid).set({
            uid,
            status: 'pending',
            totalEarnings: 0,
            availableBalance: 0,
            referredUsers: [],
            commissions: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
            name: userData.name || 'User',
            email: userData.email || ''
        });

        res.json({ success: true, message: 'Affiliate application submitted. Awaiting admin approval.' });
    } catch (error) {
        console.error('Affiliate register error:', error);
        res.status(500).json({ error: error.message || 'Internal server error' });
    }
});

exports.handler = serverless(app);
