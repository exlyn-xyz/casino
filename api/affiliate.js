// api/affiliate.js
// Affiliate API — registration, promo codes, withdrawals.
// All balance and code operations run in Firestore transactions via Admin SDK.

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

const MIN_WITHDRAW = 500;
const MAX_CODES_PER_AFFILIATE = 10;
const CODE_MIN_LEN = 4;
const CODE_MAX_LEN = 16;
const CODE_RE = /^[A-Z0-9_-]+$/;

const app = express();
app.use(express.json({ limit: '1mb' }));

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
        switch (action) {
            case 'register':        return await handleRegister(req, res);
            case 'createCode':      return await handleCreateCode(req, res);
            case 'deleteCode':      return await handleDeleteCode(req, res);
            case 'withdraw':        return await handleWithdraw(req, res);
            case 'updatePayment':   return await handleUpdatePayment(req, res);
            default:                return res.status(400).json({ error: 'Unknown action' });
        }
    } catch (e) {
        console.error('affiliate API error:', e);
        return res.status(500).json({ error: e.message || 'Server error' });
    }
});

// ============================================================
//  REGISTRATION
// ============================================================
async function handleRegister(req, res) {
    const uid = req.user.uid;
    const { name, paymentMethod, paymentNumber, message } = req.body || {};

    if (!name || name.trim().length < 2) {
        return res.status(400).json({ error: 'Enter your full name' });
    }
    if (!paymentMethod || !paymentNumber) {
        return res.status(400).json({ error: 'Payment method and number are required' });
    }
    if (!/^\d{11}$/.test(String(paymentNumber).trim())) {
        return res.status(400).json({ error: 'Payment number must be 11 digits' });
    }

    const userRef = db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) return res.status(404).json({ error: 'User profile not found' });
    const userData = userSnap.data();
    if (!userData.emailVerified) return res.status(403).json({ error: 'Verify your email first' });
    if (userData.status?.banned || userData.status?.frozen) {
        return res.status(403).json({ error: 'Account restricted' });
    }

    const affRef = db.collection('affiliates').doc(uid);
    const affSnap = await affRef.get();
    if (affSnap.exists) {
        const existing = affSnap.data();
        if (existing.status === 'active') return res.status(400).json({ error: 'Already an affiliate' });
        if (existing.status === 'pending') return res.status(400).json({ error: 'Application already pending' });
        if (existing.status === 'rejected') {
            return res.status(403).json({ error: 'Previous application was rejected — contact support' });
        }
    }

    // First code = user's existing referral code (created at signup) if it's free
    let defaultCode = (userData.referralCode || '').toUpperCase();
    if (!defaultCode || await isCodeTaken(defaultCode, uid)) {
        defaultCode = await generateUniqueCode();
        await userRef.update({ referralCode: defaultCode });
    }

    const affDoc = {
        uid,
        name: name.trim(),
        email: userData.email || req.user.email,
        paymentMethod: String(paymentMethod).trim(),
        paymentNumber: String(paymentNumber).trim(),
        message: (message || '').trim().slice(0, 500),
        status: 'pending',
        totalEarnings: 0,
        availableBalance: 0,
        referredUsers: [],
        commissions: [],
        createdAt: Date.now()
    };

    // Reservation: promo code reservation so two affiliates can't claim the same code
    const codeRef = db.collection('promoCodes').doc(defaultCode);
    await db.runTransaction(async tx => {
        const codeSnap = await tx.get(codeRef);
        if (codeSnap.exists) {
            const owner = codeSnap.data().affiliateUid;
            if (owner && owner !== uid) {
                throw new Error('Referral code already in use — try again');
            }
        }
        tx.set(affRef, affDoc, { merge: true });
        tx.set(codeRef, {
            code: defaultCode,
            affiliateUid: uid,
            label: 'Primary',
            active: true,
            createdAt: Date.now()
        }, { merge: true });
    });

    return res.json({ success: true, message: 'Application submitted. Admin will review shortly.' });
}

// ============================================================
//  PROMO CODES
// ============================================================
async function handleCreateCode(req, res) {
    const uid = req.user.uid;
    const { code, label } = req.body || {};

    const cleanCode = String(code || '').trim().toUpperCase();
    if (cleanCode.length < CODE_MIN_LEN || cleanCode.length > CODE_MAX_LEN) {
        return res.status(400).json({ error: `Code must be ${CODE_MIN_LEN}-${CODE_MAX_LEN} characters` });
    }
    if (!CODE_RE.test(cleanCode)) {
        return res.status(400).json({ error: 'Code can only contain letters, numbers, _ and -' });
    }
    const cleanLabel = String(label || '').trim().slice(0, 60) || 'Promo';

    const affRef = db.collection('affiliates').doc(uid);
    const affSnap = await affRef.get();
    if (!affSnap.exists) return res.status(404).json({ error: 'Affiliate profile not found' });
    if (affSnap.data().status !== 'active') return res.status(403).json({ error: 'Affiliate is not active' });

    // Count affiliate's codes
    const existingCodes = await db.collection('promoCodes').where('affiliateUid', '==', uid).get();
    if (existingCodes.size >= MAX_CODES_PER_AFFILIATE) {
        return res.status(400).json({ error: `You can have up to ${MAX_CODES_PER_AFFILIATE} codes` });
    }

    const codeRef = db.collection('promoCodes').doc(cleanCode);

    try {
        await db.runTransaction(async tx => {
            const snap = await tx.get(codeRef);
            if (snap.exists) {
                const owner = snap.data().affiliateUid;
                if (owner === uid) throw new Error('You already own this code');
                throw new Error('This code is already taken');
            }
            tx.set(codeRef, {
                code: cleanCode,
                affiliateUid: uid,
                label: cleanLabel,
                active: true,
                createdAt: Date.now()
            });
        });
        return res.json({ success: true, code: cleanCode, label: cleanLabel });
    } catch (e) {
        return res.status(400).json({ error: e.message || 'Could not create code' });
    }
}

async function handleDeleteCode(req, res) {
    const uid = req.user.uid;
    const { code } = req.body || {};
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode) return res.status(400).json({ error: 'Missing code' });

    const codeRef = db.collection('promoCodes').doc(cleanCode);
    const snap = await codeRef.get();
    if (!snap.exists) return res.status(404).json({ error: 'Code not found' });
    if (snap.data().affiliateUid !== uid) return res.status(403).json({ error: 'Not your code' });

    // Cannot delete if it's the user's own default referral code from users/{uid}
    const userSnap = await db.collection('users').doc(uid).get();
    if (userSnap.exists && userSnap.data().referralCode === cleanCode) {
        return res.status(400).json({ error: 'Cannot delete your primary referral code' });
    }

    await codeRef.delete();
    return res.json({ success: true });
}

async function isCodeTaken(code, exceptUid) {
    const snap = await db.collection('promoCodes').doc(code).get();
    if (!snap.exists) return false;
    return snap.data().affiliateUid !== exceptUid;
}

async function generateUniqueCode() {
    for (let i = 0; i < 8; i++) {
        const code = 'BDW' + Math.random().toString(36).substring(2, 8).toUpperCase();
        if (!(await isCodeTaken(code, null))) return code;
    }
    throw new Error('Could not generate unique code');
}

// ============================================================
//  WITHDRAW
// ============================================================
async function handleWithdraw(req, res) {
    const uid = req.user.uid;
    const { amount, bankDetails } = req.body || {};
    const amt = Number(amount);

    if (!amt || amt < MIN_WITHDRAW) {
        return res.status(400).json({ error: `Minimum withdrawal is ${MIN_WITHDRAW} ৳` });
    }
    if (!bankDetails || bankDetails.trim().length < 6) {
        return res.status(400).json({ error: 'Enter payment details' });
    }

    const affRef = db.collection('affiliates').doc(uid);

    try {
        await db.runTransaction(async tx => {
            const freshSnap = await tx.get(affRef);
            if (!freshSnap.exists) throw new Error('Affiliate profile not found');
            const fresh = freshSnap.data();
            if (fresh.status !== 'active') throw new Error('Not an active affiliate');
            if ((fresh.availableBalance || 0) < amt) throw new Error('Insufficient available balance');

            tx.update(affRef, { availableBalance: (fresh.availableBalance || 0) - amt });
            tx.set(db.collection('affiliateWithdrawals').doc(), {
                affiliateUid: uid,
                affiliateName: fresh.name,
                affiliateEmail: fresh.email,
                amount: amt,
                bankDetails: bankDetails.trim(),
                status: 'pending',
                createdAt: Date.now()
            });
        });
        return res.json({ success: true, message: 'Withdrawal requested — admin will review shortly' });
    } catch (e) {
        return res.status(400).json({ error: e.message || 'Withdrawal failed' });
    }
}

// ============================================================
//  PAYMENT METHOD UPDATE
// ============================================================
async function handleUpdatePayment(req, res) {
    const uid = req.user.uid;
    const { paymentMethod, paymentNumber } = req.body || {};

    if (!paymentMethod || !paymentNumber) {
        return res.status(400).json({ error: 'Payment method and number are required' });
    }
    if (!/^\d{11}$/.test(String(paymentNumber).trim())) {
        return res.status(400).json({ error: 'Payment number must be 11 digits' });
    }

    const affRef = db.collection('affiliates').doc(uid);
    const snap = await affRef.get();
    if (!snap.exists) return res.status(404).json({ error: 'Affiliate profile not found' });

    await affRef.update({
        paymentMethod: String(paymentMethod).trim(),
        paymentNumber: String(paymentNumber).trim(),
        updatedAt: Date.now()
    });
    return res.json({ success: true });
}

exports.handler = serverless(app);
