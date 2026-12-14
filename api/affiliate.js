// api/affiliate.js
// User-facing affiliate API: register, withdraw, promo codes, profile update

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
const MAX_PROMO_CODES = 10;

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
        if (action === 'register') return await handleRegister(req, res);
        if (action === 'withdraw') return await handleWithdraw(req, res);
        if (action === 'createPromoCode') return await handleCreatePromoCode(req, res);
        if (action === 'deletePromoCode') return await handleDeletePromoCode(req, res);
        if (action === 'updateProfile') return await handleUpdateProfile(req, res);
        return res.status(400).json({ error: 'Unknown action' });
    } catch (e) {
        console.error('affiliate API error:', e);
        return res.status(500).json({ error: e.message || 'Server error' });
    }
});

// ===== Register =====
async function handleRegister(req, res) {
    const uid = req.user.uid;
    const { name, paymentMethod, paymentNumber, message } = req.body || {};

    if (!name || !name.trim() || name.trim().length < 2) {
        return res.status(400).json({ error: 'Enter your full name (2+ chars)' });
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
    if (!userData.emailVerified) {
        return res.status(403).json({ error: 'Please verify your email before applying' });
    }
    if (userData.status?.banned || userData.status?.frozen) {
        return res.status(403).json({ error: 'Account is restricted' });
    }

    const affRef = db.collection('affiliates').doc(uid);
    const affSnap = await affRef.get();
    if (affSnap.exists) {
        const existing = affSnap.data();
        if (existing.status === 'active') return res.status(400).json({ error: 'You are already an active affiliate' });
        if (existing.status === 'pending') return res.status(400).json({ error: 'Your application is already pending review' });
        if (existing.status === 'rejected') {
            return res.status(403).json({ error: 'Previous application was rejected. Contact support to reapply.' });
        }
    }

    let code = (userData.referralCode || '').toUpperCase();
    if (!code || await codeInUse(code, uid)) {
        code = await generateUniqueCode();
        if (code !== userData.referralCode) {
            await userRef.update({ referralCode: code });
        }
    }

    const affDoc = {
        uid,
        name: name.trim(),
        email: userData.email || req.user.email,
        paymentMethod: String(paymentMethod).trim(),
        paymentNumber: String(paymentNumber).trim(),
        message: (message || '').trim().slice(0, 500),
        referralCode: code,
        status: 'pending',
        totalEarnings: 0,
        availableBalance: 0,
        referredUsers: [],
        commissions: [],
        createdAt: Date.now()
    };
    await affRef.set(affDoc);

    try {
        await db.collection('promoCodes').doc(code).set({
            code,
            affiliateUid: uid,
            label: 'Primary link',
            active: false,
            clicks: 0,
            signups: 0,
            isPrimary: true,
            createdAt: Date.now()
        });
    } catch (e) {
        console.warn('Could not pre-create promo code:', e.message);
    }

    return res.json({ success: true, message: 'Application submitted. Admin will review shortly.' });
}

async function codeInUse(code, exceptUid) {
    const snap = await db.collection('affiliates').where('referralCode', '==', code).limit(2).get();
    for (const doc of snap.docs) {
        if (doc.id !== exceptUid) return true;
    }
    const promoSnap = await db.collection('promoCodes').doc(code).get();
    if (promoSnap.exists && promoSnap.data().affiliateUid !== exceptUid) return true;
    return false;
}

async function generateUniqueCode() {
    for (let i = 0; i < 8; i++) {
        const code = 'BDW' + Math.random().toString(36).substring(2, 8).toUpperCase();
        if (!(await codeInUse(code, null))) return code;
    }
    throw new Error('Could not generate unique code');
}

// ===== Withdraw =====
async function handleWithdraw(req, res) {
    const uid = req.user.uid;
    const { amount, bankDetails } = req.body || {};

    const amt = Number(amount);
    if (!amt || amt < MIN_WITHDRAW) {
        return res.status(400).json({ error: `Minimum withdrawal is ${MIN_WITHDRAW} ৳` });
    }
    if (!bankDetails || bankDetails.trim().length < 6) {
        return res.status(400).json({ error: 'Enter bank / Bkash / Nagad details' });
    }

    const affRef = db.collection('affiliates').doc(uid);

    try {
        await db.runTransaction(async tx => {
            const freshSnap = await tx.get(affRef);
            if (!freshSnap.exists) throw new Error('Affiliate profile not found');
            const fresh = freshSnap.data();
            if (fresh.status !== 'active') throw new Error('Only active affiliates can withdraw');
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

        return res.json({ success: true, message: 'Withdrawal request submitted. Admin will review shortly.' });
    } catch (e) {
        return res.status(400).json({ error: e.message || 'Withdrawal failed' });
    }
}

// ===== Create promo code =====
async function handleCreatePromoCode(req, res) {
    const uid = req.user.uid;
    const { code, label } = req.body || {};

    const normalizedCode = String(code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{4,12}$/.test(normalizedCode)) {
        return res.status(400).json({ error: 'Code must be 4-12 uppercase letters and numbers only' });
    }
    if (['PRIMARY', 'ADMIN', 'TEST', 'BDWIN'].includes(normalizedCode)) {
        return res.status(400).json({ error: 'This code is reserved' });
    }

    const affRef = db.collection('affiliates').doc(uid);
    const affSnap = await affRef.get();
    if (!affSnap.exists) return res.status(403).json({ error: 'Not an affiliate' });
    if (affSnap.data().status !== 'active') return res.status(403).json({ error: 'Affiliate not active' });

    const existing = await db.collection('promoCodes').where('affiliateUid', '==', uid).get();
    if (existing.size >= MAX_PROMO_CODES) {
        return res.status(400).json({ error: `Maximum ${MAX_PROMO_CODES} promo codes per affiliate` });
    }

    const ref = db.collection('promoCodes').doc(normalizedCode);
    try {
        await db.runTransaction(async tx => {
            const snap = await tx.get(ref);
            if (snap.exists) throw new Error('This code is already taken');
            tx.set(ref, {
                code: normalizedCode,
                affiliateUid: uid,
                label: (label || normalizedCode).trim().slice(0, 40),
                active: true,
                clicks: 0,
                signups: 0,
                isPrimary: false,
                createdAt: Date.now()
            });
        });
        return res.json({ success: true, code: normalizedCode });
    } catch (e) {
        return res.status(400).json({ error: e.message || 'Could not create code' });
    }
}

// ===== Delete promo code =====
async function handleDeletePromoCode(req, res) {
    const uid = req.user.uid;
    const { code } = req.body || {};
    const normalizedCode = String(code || '').trim().toUpperCase();
    if (!normalizedCode) return res.status(400).json({ error: 'Missing code' });

    const ref = db.collection('promoCodes').doc(normalizedCode);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: 'Code not found' });
    if (snap.data().affiliateUid !== uid) return res.status(403).json({ error: 'Not your code' });
    if (snap.data().isPrimary) return res.status(400).json({ error: 'Cannot delete the primary code' });

    await ref.delete();
    return res.json({ success: true });
}

// ===== Update profile (name + payment info) =====
async function handleUpdateProfile(req, res) {
    const uid = req.user.uid;
    const { name, paymentMethod, paymentNumber } = req.body || {};

    if (!name || !name.trim() || name.trim().length < 2) {
        return res.status(400).json({ error: 'Enter your full name (2+ chars)' });
    }
    if (!paymentMethod || !paymentNumber) {
        return res.status(400).json({ error: 'Payment method and number required' });
    }
    if (!/^\d{11}$/.test(String(paymentNumber).trim())) {
        return res.status(400).json({ error: 'Payment number must be 11 digits' });
    }

    const affRef = db.collection('affiliates').doc(uid);
    const affSnap = await affRef.get();
    if (!affSnap.exists) return res.status(403).json({ error: 'Not an affiliate' });

    await affRef.update({
        name: name.trim(),
        paymentMethod: String(paymentMethod).trim(),
        paymentNumber: String(paymentNumber).trim(),
        updatedAt: Date.now()
    });

    return res.json({ success: true, message: 'Profile updated' });
}

exports.handler = serverless(app);
