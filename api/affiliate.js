// api/affiliate.js
// Affiliate API — register, withdraw, create/delete promo codes.
// Admin approval flow lives in /api/affiliate-approve + /api/affiliate-withdraw-approve.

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
const MAX_CODES_PER_AFFILIATE = 20;
const CODE_MIN_LEN = 3;
const CODE_MAX_LEN = 20;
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
            case 'register':         return await handleRegister(req, res);
            case 'withdraw':         return await handleWithdraw(req, res);
            case 'createCode':       return await handleCreateCode(req, res);
            case 'deleteCode':       return await handleDeleteCode(req, res);
            case 'updateCode':       return await handleUpdateCode(req, res);
            case 'getCodeStats':     return await handleGetCodeStats(req, res);
            default:
                return res.status(400).json({ error: 'Unknown action' });
        }
    } catch (e) {
        console.error('affiliate API error:', e);
        return res.status(500).json({ error: e.message || 'Server error' });
    }
});

// =====================================================================
//  REGISTER
// =====================================================================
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

    // Pick a unique referral code (base referral for the affiliate doc)
    let baseCode = (userData.referralCode || '').toUpperCase();
    if (!baseCode || await codeInUse(baseCode, uid)) {
        baseCode = await generateUniqueCode();
    }

    // Create the affiliate's FIRST promo code automatically.
    // Stored both on the affiliate doc AND in the global promo-codes collection
    // so signup lookups can be done with a single query.
    const firstCode = {
        code: baseCode,
        ownerUid: uid,
        label: 'Default',
        active: true,
        createdAt: Date.now(),
        clicks: 0,
        signups: 0,
        deposits: 0,
        totalCommission: 0
    };

    // Use batch to keep it atomic-ish
    const batch = db.batch();
    batch.set(affRef, {
        uid,
        name: name.trim(),
        email: userData.email || req.user.email,
        paymentMethod: String(paymentMethod).trim(),
        paymentNumber: String(paymentNumber).trim(),
        message: (message || '').trim().slice(0, 500),
        referralCode: baseCode,
        status: 'pending',
        totalEarnings: 0,
        availableBalance: 0,
        referredUsers: [],
        commissions: [],
        createdAt: Date.now()
    });
    batch.set(db.collection('promoCodes').doc(baseCode), firstCode);
    await batch.commit();

    return res.json({ success: true, message: 'Application submitted. Admin will review shortly.' });
}

// =====================================================================
//  CREATE PROMO CODE
// =====================================================================
async function handleCreateCode(req, res) {
    const uid = req.user.uid;
    const { code, label } = req.body || {};

    // Confirm affiliate is active
    const affSnap = await db.collection('affiliates').doc(uid).get();
    if (!affSnap.exists) return res.status(404).json({ error: 'Affiliate profile not found' });
    const aff = affSnap.data();
    if (aff.status !== 'active') {
        return res.status(403).json({ error: 'Only active affiliates can create codes' });
    }

    // Validate the code
    const upper = String(code || '').trim().toUpperCase();
    if (upper.length < CODE_MIN_LEN || upper.length > CODE_MAX_LEN) {
        return res.status(400).json({ error: `Code must be ${CODE_MIN_LEN}-${CODE_MAX_LEN} characters` });
    }
    if (!CODE_RE.test(upper)) {
        return res.status(400).json({ error: 'Code may contain A-Z, 0-9, _, - only' });
    }
    if (['ADMIN', 'SYSTEM', 'NULL', 'SUPPORT', 'BDWIN', 'WIN777'].includes(upper)) {
        return res.status(400).json({ error: 'This code is reserved' });
    }

    // Check global uniqueness
    const existing = await db.collection('promoCodes').doc(upper).get();
    if (existing.exists) {
        return res.status(409).json({ error: `Code "${upper}" is already taken` });
    }

    // Enforce per-affiliate cap
    const mineSnap = await db.collection('promoCodes').where('ownerUid', '==', uid).get();
    if (mineSnap.size >= MAX_CODES_PER_AFFILIATE) {
        return res.status(400).json({ error: `You can have at most ${MAX_CODES_PER_AFFILIATE} promo codes` });
    }

    const newCode = {
        code: upper,
        ownerUid: uid,
        ownerName: aff.name,
        label: (label || '').trim().slice(0, 40) || 'Promo code',
        active: true,
        createdAt: Date.now(),
        clicks: 0,
        signups: 0,
        deposits: 0,
        totalCommission: 0
    };

    await db.collection('promoCodes').doc(upper).set(newCode);
    return res.json({ success: true, code: newCode });
}

// =====================================================================
//  DELETE PROMO CODE
// =====================================================================
async function handleDeleteCode(req, res) {
    const uid = req.user.uid;
    const { code } = req.body || {};
    const upper = String(code || '').trim().toUpperCase();
    if (!upper) return res.status(400).json({ error: 'Missing code' });

    const ref = db.collection('promoCodes').doc(upper);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: 'Code not found' });

    const data = snap.data();
    if (data.ownerUid !== uid) {
        return res.status(403).json({ error: 'You can only delete your own codes' });
    }

    // Prevent deleting the base referral code if it's the last one
    const mineSnap = await db.collection('promoCodes').where('ownerUid', '==', uid).get();
    const affSnap = await db.collection('affiliates').doc(uid).get();
    const baseCode = affSnap.exists ? affSnap.data().referralCode : null;

    if (mineSnap.size === 1 && upper === baseCode) {
        return res.status(400).json({ error: 'Cannot delete your only promo code' });
    }

    await ref.delete();

    // If deleting the base code, update affiliate.referralCode to another active code
    if (baseCode === upper) {
        const remaining = mineSnap.docs.filter(d => d.id !== upper);
        if (remaining.length) {
            await db.collection('affiliates').doc(uid).update({
                referralCode: remaining[0].id
            });
        }
    }

    return res.json({ success: true });
}

// =====================================================================
//  UPDATE PROMO CODE (label / active toggle)
// =====================================================================
async function handleUpdateCode(req, res) {
    const uid = req.user.uid;
    const { code, label, active } = req.body || {};
    const upper = String(code || '').trim().toUpperCase();
    if (!upper) return res.status(400).json({ error: 'Missing code' });

    const ref = db.collection('promoCodes').doc(upper);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: 'Code not found' });
    if (snap.data().ownerUid !== uid) {
        return res.status(403).json({ error: 'You can only edit your own codes' });
    }

    const update = {};
    if (label !== undefined) update.label = String(label).slice(0, 40);
    if (active !== undefined) update.active = !!active;

    if (Object.keys(update).length === 0) {
        return res.status(400).json({ error: 'Nothing to update' });
    }

    await ref.update(update);
    return res.json({ success: true });
}

// =====================================================================
//  CODE STATS
// =====================================================================
async function handleGetCodeStats(req, res) {
    const uid = req.user.uid;
    const { code } = req.body || {};
    const upper = String(code || '').trim().toUpperCase();
    if (!upper) return res.status(400).json({ error: 'Missing code' });

    const snap = await db.collection('promoCodes').doc(upper).get();
    if (!snap.exists) return res.status(404).json({ error: 'Code not found' });
    if (snap.data().ownerUid !== uid) {
        return res.status(403).json({ error: 'Not your code' });
    }

    // Fetch the referred users for this code
    const usersSnap = await db.collection('users').where('referredByCode', '==', upper).get();
    const referred = usersSnap.docs.map(d => {
        const u = d.data();
        return {
            uid: d.id,
            name: u.name,
            joined: u.createdAt,
            totalDeposits: u.totalDeposits || 0
        };
    });

    return res.json({
        success: true,
        code: snap.data(),
        referred,
        referredCount: referred.length
    });
}

// =====================================================================
//  WITHDRAW
// =====================================================================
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

        return res.json({ success: true, message: 'Withdrawal request submitted' });
    } catch (e) {
        return res.status(400).json({ error: e.message || 'Withdrawal failed' });
    }
}

// ===== Helpers =====
async function codeInUse(code, exceptUid) {
    const snap = await db.collection('promoCodes').doc(code).get();
    if (!snap.exists) return false;
    if (exceptUid && snap.data().ownerUid === exceptUid) return false;
    return true;
}
// (fix typo above — see corrected version below)
async function codeInUseFixed(code, exceptUid) {
    const snap = await db.collection('promoCodes').doc(code).get();
    if (!snap.exists) return false;
    if (exceptUid && snap.data().ownerUid === exceptUid) return false;
    return true;
}

async function generateUniqueCode() {
    for (let i = 0; i < 8; i++) {
        const code = 'BDW' + Math.random().toString(36).substring(2, 8).toUpperCase();
        if (!(await codeInUseFixed(code, null))) return code;
    }
    throw new Error('Could not generate unique code');
}

exports.handler = serverless(app);
