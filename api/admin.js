// api/admin.js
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
app.use(express.json({ limit: '1mb' }));

async function verifyAdmin(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing auth token' });

    try {
        const decoded = await admin.auth().verifyIdToken(token);
        const userDoc = await db.collection('users').doc(decoded.uid).get();
        if (!userDoc.exists || userDoc.data().role !== 'admin') {
            return res.status(403).json({ error: 'Admin access required' });
        }
        req.user = { uid: decoded.uid, email: decoded.email };
        next();
    } catch (e) {
        return res.status(401).json({ error: 'Invalid token' });
    }
}

app.post('*', verifyAdmin, async (req, res) => {
    try {
        const { action } = req.body || {};
        if (action === 'adjustBalance') return await handleAdjustBalance(req, res);
        return res.status(400).json({ error: 'Unknown action' });
    } catch (e) {
        console.error('admin API error:', e);
        return res.status(500).json({ error: e.message || 'Server error' });
    }
});

async function handleAdjustBalance(req, res) {
    const { uid, amount, field } = req.body || {};

    if (!uid || typeof amount !== 'number' || !isFinite(amount)) {
        return res.status(400).json({ error: 'Missing uid or amount' });
    }

    const targetField = field === 'bonus' ? 'bonusBalance' : 'balance';

    try {
        const userRef = db.collection('users').doc(uid);
        const userSnap = await userRef.get();
        if (!userSnap.exists) {
            return res.status(404).json({ error: 'User not found' });
        }

        const current = userSnap.data()[targetField] || 0;
        const newValue = Math.max(0, current + amount);
        await userRef.update({ [targetField]: newValue });

        await db.collection('auditLog').add({
            message: `Adjusted ${targetField} of ${userSnap.data().name || uid} by ${amount > 0 ? '+' : ''}${amount.toFixed(2)} ৳`,
            by: req.user.email || 'admin',
            timestamp: Date.now()
        });

        return res.json({ success: true, newValue });
    } catch (e) {
        return res.status(500).json({ error: e.message || 'Adjust failed' });
    }
}

exports.handler = serverless(app);
