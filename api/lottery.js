// api/lottery.js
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

function toMillis(v) {
    if (typeof v === 'number') return v;
    if (typeof v === 'string') return parseInt(v, 10) || 0;
    if (v && typeof v.toMillis === 'function') return v.toMillis();
    if (v && typeof v._seconds === 'number') return v._seconds * 1000;
    if (v && typeof v.seconds === 'number') return v.seconds * 1000;
    return 0;
}

async function verifyAuth(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing auth token' });

    try {
        const decoded = await admin.auth().verifyIdToken(token);
        req.user = { uid: decoded.uid, email: decoded.email };
        next();
    } catch (e) {
        return res.status(401).json({ error: 'Invalid token' });
    }
}

app.post('*', verifyAuth, async (req, res) => {
    try {
        const { action } = req.body || {};
        if (action === 'purchase') return await handlePurchase(req, res);
        return res.status(400).json({ error: 'Unknown action' });
    } catch (e) {
        console.error('lottery API error:', e);
        return res.status(500).json({ error: e.message || 'Server error' });
    }
});

async function handlePurchase(req, res) {
    const uid = req.user.uid;
    const { lotteryId, secretNumber } = req.body || {};

    if (!lotteryId) return res.status(400).json({ error: 'Missing lotteryId' });
    if (!secretNumber || !/^\d{6}$/.test(String(secretNumber))) {
        return res.status(400).json({ error: 'Secret must be 6 digits' });
    }

    const lotRef = db.collection('lotteries').doc(lotteryId);
    const userRef = db.collection('users').doc(uid);

    try {
        const result = await db.runTransaction(async tx => {
            const lotSnap = await tx.get(lotRef);
            if (!lotSnap.exists) throw new Error('Lottery not found');
            const lot = lotSnap.data();

            if (lot.status !== 'open') throw new Error('Sales closed');
            if (Date.now() >= toMillis(lot.drawAt)) throw new Error('Sales ended');
            if ((lot.ticketCount || 0) >= (lot.poolSize || 0)) throw new Error('Pool is full');

            const userSnap = await tx.get(userRef);
            if (!userSnap.exists) throw new Error('User not found');
            const userData = userSnap.data();
            if (userData.status?.banned) throw new Error('Account banned');
            if (userData.status?.frozen) throw new Error('Account frozen');
            if ((userData.balance || 0) < lot.entryFee) throw new Error('Insufficient balance');

            tx.update(userRef, { balance: (userData.balance || 0) - lot.entryFee });

            const poolNumber = (lot.ticketCount || 0) + 1;
            const ticketRef = db.collection('lotteryTickets').doc();
            tx.set(ticketRef, {
                lotteryId,
                uid,
                userName: userData.name || userData.username || 'Player',
                poolNumber,
                secretNumber: String(secretNumber),
                purchasedAt: Date.now(),
                entryFee: lot.entryFee
            });

            tx.update(lotRef, { ticketCount: poolNumber });

            return {
                poolNumber,
                secretNumber: String(secretNumber),
                ticketId: ticketRef.id
            };
        });

        return res.json({ success: true, ...result });
    } catch (e) {
        return res.status(400).json({ error: e.message || 'Purchase failed' });
    }
}

exports.handler = serverless(app);
