// api/affiliate-portal.js
// Authenticated affiliate portal API.
// Public action: trackClick
// Authenticated actions: dashboard, createCode, campaigns, createCampaign,
// materials, support, createTicket, saveSettings, withdraw

const crypto = require('crypto');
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

const now = () => Date.now();
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const validCode = v => /^[A-Z0-9_-]{4,16}$/.test(v);

function responseError(res, status, message) {
    return res.status(status).json({ success: false, error: message });
}

async function getUser(req) {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return null;

    try {
        const decoded = await admin.auth().verifyIdToken(header.slice(7).trim());
        return { uid: decoded.uid, email: decoded.email || '' };
    } catch {
        return null;
    }
}

async function requireActiveAffiliate(req, res) {
    const user = await getUser(req);
    if (!user) {
        responseError(res, 401, 'Please sign in again.');
        return null;
    }

    const ref = db.collection('affiliates').doc(user.uid);
    const snap = await ref.get();

    if (!snap.exists) {
        responseError(res, 403, 'Affiliate account not found.');
        return null;
    }

    const affiliate = snap.data();
    if (affiliate.status !== 'active') {
        responseError(res, 403, 'Affiliate account is not active.');
        return null;
    }

    return { user, ref, affiliate };
}

function safeAffiliate(a) {
    return {
        uid: a.uid || '',
        name: a.name || '',
        email: a.email || '',
        status: a.status || '',
        referralCode: a.referralCode || '',
        referralCodes: Array.isArray(a.referralCodes) ? a.referralCodes : [],
        totalEarnings: Number(a.totalEarnings) || 0,
        availableBalance: Number(a.availableBalance) || 0,
        paymentDetails: a.paymentDetails || {},
        notificationPreferences: a.notificationPreferences || {}
    };
}

async function buildDashboard(uid, affiliate) {
    const [clicksSnap, codesSnap, campaignsSnap, usersSnap, depositsSnap, betsSnap] =
        await Promise.all([
            db.collection('affiliateClicks').where('affiliateUid', '==', uid).get(),
            db.collection('promoCodes').where('affiliateUid', '==', uid).get(),
            db.collection('affiliateCampaigns').where('affiliateUid', '==', uid).get(),
            db.collection('users').where('referredBy', '==', uid).get(),
            db.collection('requests').where('type', '==', 'deposit').get(),
            db.collection('bets').get().catch(() => null)
        ]);

    const clicks = clicksSnap.docs.map(d => d.data());
    const users = usersSnap.docs.map(d => ({ uid: d.id, ...d.data() }));
    const referredUids = new Set(users.map(u => u.uid));

    const deposits = depositsSnap.docs
        .map(d => d.data())
        .filter(r => r.status === 'approved' && referredUids.has(r.uid));

    const firstDepositUids = new Set();
    for (const deposit of deposits) {
        if (deposit.uid) firstDepositUids.add(deposit.uid);
    }

    const activeCutoff = now() - 30 * 24 * 60 * 60 * 1000;
    const activePlayers = users.filter(u =>
        Number(u.lastActive || u.lastSeenAt || 0) >= activeCutoff
    ).length;

    const uniqueVisitors = new Set(
        clicks.map(c => c.visitorHash).filter(Boolean)
    ).size;

    const totalClicks = clicks.length;
    const registeredPlayers = users.length;
    const conversionRate = uniqueVisitors
        ? (registeredPlayers / uniqueVisitors) * 100
        : 0;

    // This is an estimate based on the existing user.stats fields.
    // A complete NGR figure requires consistent wager/payout records.
    const ngr = users.reduce((sum, u) => {
        const wagered = Number(u.stats?.wagered) || 0;
        const won = Number(u.stats?.won) || 0;
        return sum + wagered - won;
    }, 0);

    const commissions = Array.isArray(affiliate.commissions)
        ? affiliate.commissions
        : [];
    const pendingCommission = commissions.reduce((sum, c) =>
        c.status === 'pending' ? sum + (Number(c.commission) || 0) : sum, 0);

    const notificationsSnap = await db.collection('notifications')
        .where('uid', '==', uid)
        .limit(100)
        .get();

    return {
        affiliate: safeAffiliate(affiliate),
        metrics: {
            totalEarnings: Number(affiliate.totalEarnings) || 0,
            availableBalance: Number(affiliate.availableBalance) || 0,
            pendingCommission,
            totalClicks,
            uniqueVisitors,
            registeredPlayers,
            firstTimeDepositors: firstDepositUids.size,
            activePlayers,
            conversionRate,
            ngr
        },
        codes: codesSnap.docs.map(d => ({ id: d.id, ...d.data() })),
        campaigns: campaignsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
        commissions: commissions.slice(-100).reverse(),
        notifications: notificationsSnap.docs
            .map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0)),
        materials: await loadMaterials(),
        // Keep this field for future detailed reports; the aggregate metrics
        // above are what the current dashboard displays.
        hasBetRecords: !!betsSnap
    };
}

async function loadMaterials() {
    try {
        const snap = await db.collection('affiliateMaterials')
            .where('active', '==', true)
            .limit(100)
            .get();
        return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch {
        return [];
    }
}

app.post('*', async (req, res) => {
    try {
        const body = req.body || {};
        const action = clean(body.action, 40);

        // Public tracking endpoint. It stores a hashed visitor identifier,
        // not the raw identifier or IP address.
        if (action === 'trackClick') {
            const code = clean(body.code, 16).toUpperCase();
            const visitorId = clean(body.visitorId, 100);
            const campaignId = clean(body.campaignId, 100);

            if (!validCode(code)) return responseError(res, 400, 'Invalid referral code.');

            const codeSnap = await db.collection('promoCodes').doc(code).get();
            let affiliateUid = null;

            if (codeSnap.exists && codeSnap.data().active === true) {
                affiliateUid = codeSnap.data().affiliateUid;
            } else {
                const affiliateSnap = await db.collection('affiliates')
                    .where('referralCode', '==', code)
                    .where('status', '==', 'active')
                    .limit(1)
                    .get();
                if (!affiliateSnap.empty) affiliateUid = affiliateSnap.docs[0].id;
            }

            if (!affiliateUid) return res.json({ success: true });

            const secret = process.env.AFFILIATE_HASH_SECRET;
            const visitorHash = visitorId
                ? crypto.createHmac('sha256', secret || 'set-AFFILIATE_HASH_SECRET')
                    .update(`${affiliateUid}:${visitorId}`)
                    .digest('hex')
                : null;

            await db.collection('affiliateClicks').add({
                affiliateUid,
                code,
                campaignId: campaignId || null,
                visitorHash,
                createdAt: now()
            });

            return res.json({ success: true });
        }

        const ctx = await requireActiveAffiliate(req, res);
        if (!ctx) return;

        const { user, ref, affiliate } = ctx;

        if (action === 'dashboard') {
            return res.json({ success: true, ...(await buildDashboard(user.uid, affiliate)) });
        }

        if (action === 'createCode') {
            const code = clean(body.code, 16).toUpperCase();
            if (!validCode(code)) {
                return responseError(res, 400, 'Code must be 4–16 letters or numbers.');
            }

            const codeRef = db.collection('promoCodes').doc(code);
            await db.runTransaction(async tx => {
                const [affSnap, codeSnap] = await Promise.all([
                    tx.get(ref),
                    tx.get(codeRef)
                ]);

                if (!affSnap.exists || affSnap.data().status !== 'active') {
                    throw new Error('Affiliate account is not active.');
                }
                if (codeSnap.exists) throw new Error('That code is already in use.');

                tx.set(codeRef, {
                    code,
                    affiliateUid: user.uid,
                    active: true,
                    isPrimary: false,
                    label: clean(body.label, 60) || 'Custom link',
                    clicks: 0,
                    signups: 0,
                    createdAt: now()
                });

                const codes = Array.isArray(affSnap.data().referralCodes)
                    ? affSnap.data().referralCodes
                    : [];
                tx.update(ref, {
                    referralCodes: [...new Set([...codes, code])],
                    updatedAt: now()
                });
            });

            return res.json({ success: true, code });
        }

        if (action === 'createCampaign') {
            const name = clean(body.name, 80);
            const code = clean(body.code, 16).toUpperCase();
            if (!name || !validCode(code)) {
                return responseError(res, 400, 'Campaign name and a valid referral code are required.');
            }

            const codeSnap = await db.collection('promoCodes').doc(code).get();
            const isPrimary = affiliate.referralCode === code;
            if ((!codeSnap.exists || codeSnap.data().affiliateUid !== user.uid) && !isPrimary) {
                return responseError(res, 403, 'That code does not belong to your account.');
            }

            const campaign = {
                affiliateUid: user.uid,
                name,
                code,
                destination: clean(body.destination, 300) || '/register',
                createdAt: now(),
                active: true
            };
            const doc = await db.collection('affiliateCampaigns').add(campaign);
            return res.json({ success: true, campaign: { id: doc.id, ...campaign } });
        }

        if (action === 'createTicket') {
            const subject = clean(body.subject, 120);
            const message = clean(body.message, 4000);
            if (!subject || !message) {
                return responseError(res, 400, 'Subject and message are required.');
            }

            const ticket = {
                affiliateUid: user.uid,
                email: user.email,
                subject,
                message,
                status: 'open',
                createdAt: now(),
                updatedAt: now()
            };
            const doc = await db.collection('affiliateSupportTickets').add(ticket);
            return res.json({ success: true, ticketId: doc.id });
        }

        if (action === 'saveSettings') {
            const paymentDetails = body.paymentDetails || {};
            const notificationPreferences = body.notificationPreferences || {};

            await ref.update({
                paymentDetails: {
                    method: clean(paymentDetails.method, 40),
                    accountName: clean(paymentDetails.accountName, 100),
                    accountNumber: clean(paymentDetails.accountNumber, 120),
                    notes: clean(paymentDetails.notes, 500)
                },
                notificationPreferences: {
                    commissions: notificationPreferences.commissions !== false,
                    withdrawals: notificationPreferences.withdrawals !== false,
                    announcements: notificationPreferences.announcements !== false
                },
                updatedAt: now()
            });

            return res.json({ success: true });
        }

        if (action === 'withdraw') {
            const amount = Number(body.amount);
            if (!Number.isFinite(amount) || amount < 100) {
                return responseError(res, 400, 'Minimum withdrawal is 100 ৳.');
            }

            const withdrawalRef = db.collection('affiliateWithdrawals').doc();
            await db.runTransaction(async tx => {
                const snap = await tx.get(ref);
                if (!snap.exists || snap.data().status !== 'active') {
                    throw new Error('Affiliate account is not active.');
                }

                const current = Number(snap.data().availableBalance) || 0;
                if (amount > current) throw new Error('Insufficient available balance.');

                tx.update(ref, {
                    availableBalance: current - amount,
                    updatedAt: now()
                });

                tx.set(withdrawalRef, {
                    affiliateUid: user.uid,
                    amount,
                    bankDetails: JSON.stringify(snap.data().paymentDetails || {}),
                    status: 'pending',
                    createdAt: now(),
                    updatedAt: now()
                });
            });

            return res.json({ success: true, requestId: withdrawalRef.id });
        }

        return responseError(res, 400, 'Unknown action.');
    } catch (error) {
        console.error('Affiliate portal error:', error);
        return responseError(res, 500, error.message || 'Internal server error.');
    }
});

exports.handler = serverless(app);
