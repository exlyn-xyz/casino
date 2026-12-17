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
    const [
        clicksSnap,
        codesSnap,
        campaignsSnap,
        usersSnap,
        depositsSnap,
        betsSnap,
        withdrawalsSnap
    ] = await Promise.all([
        db.collection('affiliateClicks')
            .where('affiliateUid', '==', uid)
            .get(),

        db.collection('promoCodes')
            .where('affiliateUid', '==', uid)
            .get(),

        db.collection('affiliateCampaigns')
            .where('affiliateUid', '==', uid)
            .get(),

        db.collection('users')
            .where('referredBy', '==', uid)
            .get(),

        db.collection('requests')
            .where('type', '==', 'deposit')
            .get(),

        db.collection('bets').get().catch(() => null),

        db.collection('affiliateWithdrawals')
            .where('affiliateUid', '==', uid)
            .get().catch(() => null)
    ]);

    const clicks = clicksSnap.docs.map(doc => doc.data());
    const users = usersSnap.docs.map(doc => ({
        uid: doc.id,
        ...doc.data()
    }));

    const codesByName = new Map();

    // Include the affiliate's primary code even if the admin approval flow
    // did not create a promoCodes document for it.
    if (affiliate.referralCode) {
        const primaryCode = String(affiliate.referralCode).toUpperCase();
        codesByName.set(primaryCode, {
            code: primaryCode,
            label: 'Primary',
            active: true,
            isPrimary: true
        });
    }

    // Add custom codes.
    for (const doc of codesSnap.docs) {
        const codeData = doc.data();
        const code = String(codeData.code || doc.id).toUpperCase();

        codesByName.set(code, {
            id: doc.id,
            ...codeData,
            code,
            isPrimary: codeData.isPrimary === true ||
                code === String(affiliate.referralCode || '').toUpperCase()
        });
    }

    // Count clicks and distinct visitors from actual click event documents.
    const clickCounts = {};
    const visitorsByCode = {};

    for (const click of clicks) {
        const code = String(click.code || '').toUpperCase();
        if (!code) continue;

        clickCounts[code] = (clickCounts[code] || 0) + 1;

        if (!visitorsByCode[code]) {
            visitorsByCode[code] = new Set();
        }

        if (click.visitorHash) {
            visitorsByCode[code].add(click.visitorHash);
        }
    }

    // Signup attribution is stored on users/{uid}. The signup handler should
    // set referredBy to this affiliate UID and referredByCode to the code used.
    const signupCounts = {};

    for (const player of users) {
        const usedCode = String(
            player.referredByCode ||
            player.affiliateReferralCode ||
            player.affiliateCode ||
            player.promoCode ||
            ''
        ).toUpperCase();

        // Older referrals may have the affiliate UID but no recorded code.
        // Attribute those to the primary link instead of losing the signup.
        const code = usedCode || String(affiliate.referralCode || '').toUpperCase();

        if (code) {
            signupCounts[code] = (signupCounts[code] || 0) + 1;
        }
    }

    const codeRows = Array.from(codesByName.values()).map(codeData => {
        const code = codeData.code;
        const clicks = clickCounts[code] || 0;
        const signups = signupCounts[code] || 0;
        const uniqueVisitors = visitorsByCode[code]?.size || 0;

        return {
            ...codeData,
            code,
            clicks,
            uniqueVisitors,
            signups,
            conversionRate: uniqueVisitors
                ? (signups / uniqueVisitors) * 100
                : 0
        };
    }).sort((a, b) => {
        if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
        return String(a.code).localeCompare(String(b.code));
    });

    const referredUids = new Set(users.map(player => player.uid));

    const approvedDeposits = depositsSnap.docs
        .map(doc => doc.data())
        .filter(deposit =>
            deposit.status === 'approved' &&
            referredUids.has(deposit.uid)
        );

    const depositors = new Set(
        approvedDeposits.map(deposit => deposit.uid).filter(Boolean)
    );

    const activeCutoff = now() - 30 * 24 * 60 * 60 * 1000;
    const activePlayers = users.filter(player =>
        Number(player.lastActive || player.lastSeenAt || 0) >= activeCutoff
    ).length;

    const totalClicks = clicks.length;
    const uniqueVisitors = new Set(
        clicks.map(click => click.visitorHash).filter(Boolean)
    ).size;

    const registeredPlayers = users.length;
    const conversionRate = uniqueVisitors
        ? (registeredPlayers / uniqueVisitors) * 100
        : 0;

    const ngr = users.reduce((sum, player) => {
        const wagered = Number(player.stats?.wagered) || 0;
        const won = Number(player.stats?.won) || 0;
        return sum + wagered - won;
    }, 0);

    const commissions = Array.isArray(affiliate.commissions)
        ? affiliate.commissions
        : [];

    const pendingCommission = commissions.reduce((sum, commission) =>
        commission.status === 'pending'
            ? sum + (Number(commission.commission) || 0)
            : sum,
        0
    );

    const notificationsSnap = await db.collection('notifications')
        .where('uid', '==', uid)
        .limit(100)
        .get();

    const withdrawals = withdrawalsSnap
        ? withdrawalsSnap.docs
            .map(doc => ({ id: doc.id, ...doc.data() }))
            .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
        : [];

    return {
        affiliate: safeAffiliate(affiliate),

        metrics: {
            totalEarnings: Number(affiliate.totalEarnings) || 0,
            availableBalance: Number(affiliate.availableBalance) || 0,
            pendingCommission,
            totalClicks,
            uniqueVisitors,
            registeredPlayers,
            firstTimeDepositors: depositors.size,
            activePlayers,
            conversionRate,
            ngr
        },

        codes: codeRows,

        campaigns: campaignsSnap.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        })),

        commissions: commissions.slice(-100).reverse(),

        withdrawals,

        notifications: notificationsSnap.docs
            .map(doc => ({ id: doc.id, ...doc.data() }))
            .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0)),

        materials: await loadMaterials(),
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
            // Attribute a newly registered player to the affiliate code they used.
        if (action === 'attributeSignup') {
            const player = await getUser(req);

            if (!player) {
                return responseError(res, 401, 'Please sign in again.');
            }

            const code = clean(body.code, 16).toUpperCase();
            if (!validCode(code)) {
                return responseError(res, 400, 'Invalid referral code.');
            }

            const userRef = db.collection('users').doc(player.uid);
            const userSnap = await userRef.get();

            if (!userSnap.exists) {
                return responseError(res, 404, 'Player profile was not found.');
            }

            let affiliateUid = null;

            const promoSnap = await db.collection('promoCodes').doc(code).get();

            if (promoSnap.exists && promoSnap.data().active === true) {
                affiliateUid = promoSnap.data().affiliateUid || null;
            } else {
                const affiliateSnap = await db.collection('affiliates')
                    .where('referralCode', '==', code)
                    .where('status', '==', 'active')
                    .limit(1)
                    .get();

                if (!affiliateSnap.empty) {
                    affiliateUid = affiliateSnap.docs[0].id;
                }
            }

            if (!affiliateUid) {
                return responseError(
                    res,
                    404,
                    'Referral code was not found or is inactive.'
                );
            }

            const affiliateSnap = await db.collection('affiliates')
                .doc(affiliateUid)
                .get();

            if (!affiliateSnap.exists || affiliateSnap.data().status !== 'active') {
                return responseError(res, 400, 'This affiliate referral is inactive.');
            }

            await db.runTransaction(async tx => {
                const freshUserSnap = await tx.get(userRef);

                if (!freshUserSnap.exists) {
                    throw new Error('Player profile was not found.');
                }

                const playerData = freshUserSnap.data();

                // Preserve any referral attribution already recorded.
                if (playerData.referredBy || playerData.affiliateUid) {
                    return;
                }

                tx.update(userRef, {
                    referredBy: affiliateUid,
                    affiliateUid,
                    referredByCode: code,
                    affiliateReferralCode: code,
                    referredAt: now()
                });
            });

            return res.json({ success: true });
        }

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



        // Attribute a newly registered player to the affiliate code they used.
        if (action === 'attributeSignup') {
            const player = await getUser(req);

            if (!player) {
                return responseError(res, 401, 'Please sign in again.');
            }

            const code = clean(body.code, 16).toUpperCase();
            if (!validCode(code)) {
                return responseError(res, 400, 'Invalid referral code.');
            }

            const userRef = db.collection('users').doc(player.uid);
            const userSnap = await userRef.get();

            if (!userSnap.exists) {
                return responseError(res, 404, 'Player profile was not found.');
            }

            let affiliateUid = null;

            const promoSnap = await db.collection('promoCodes').doc(code).get();

            if (promoSnap.exists && promoSnap.data().active === true) {
                affiliateUid = promoSnap.data().affiliateUid || null;
            } else {
                const affiliateSnap = await db.collection('affiliates')
                    .where('referralCode', '==', code)
                    .where('status', '==', 'active')
                    .limit(1)
                    .get();

                if (!affiliateSnap.empty) {
                    affiliateUid = affiliateSnap.docs[0].id;
                }
            }

            if (!affiliateUid) {
                return responseError(
                    res,
                    404,
                    'Referral code was not found or is inactive.'
                );
            }

            const affiliateSnap = await db.collection('affiliates')
                .doc(affiliateUid)
                .get();

            if (!affiliateSnap.exists || affiliateSnap.data().status !== 'active') {
                return responseError(res, 400, 'This affiliate referral is inactive.');
            }

            await db.runTransaction(async tx => {
                const freshUserSnap = await tx.get(userRef);

                if (!freshUserSnap.exists) {
                    throw new Error('Player profile was not found.');
                }

                const playerData = freshUserSnap.data();

                // Preserve any referral attribution already recorded.
                if (playerData.referredBy || playerData.affiliateUid) {
                    return;
                }

                tx.update(userRef, {
                    referredBy: affiliateUid,
                    affiliateUid,
                    referredByCode: code,
                    affiliateReferralCode: code,
                    referredAt: now()
                });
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
            const updates = { updatedAt: now() };

            if (body.paymentDetails) {
                const paymentDetails = body.paymentDetails;

                updates.paymentDetails = {
                    method: clean(paymentDetails.method, 40),
                    accountName: clean(paymentDetails.accountName, 100),
                    accountNumber: clean(paymentDetails.accountNumber, 120),
                    notes: clean(paymentDetails.notes, 500)
                };
            }

            if (body.notificationPreferences) {
                const preferences = body.notificationPreferences;

                updates.notificationPreferences = {
                    commissions: preferences.commissions !== false,
                    withdrawals: preferences.withdrawals !== false,
                    announcements: preferences.announcements !== false
                };
            }

            await ref.update(updates);
            return res.json({ success: true });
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
