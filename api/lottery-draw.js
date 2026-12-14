// api/lottery-draw.js
// Scheduled Netlify function — runs every minute via self-declared `config.schedule`.
// Also callable via POST /api/lottery-draw as a client fallback trigger.
const crypto = require('crypto');
const admin = require('firebase-admin');

if (!admin.apps.length) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: 'kmhiu-2693c'
    });
}
const db = admin.firestore();

exports.config = { schedule: '* * * * *' };

function hmacSha256Hex(keyHex, msg) {
    const keyBytes = Buffer.from(keyHex, 'hex');
    return crypto.createHmac('sha256', keyBytes).update(msg).digest('hex');
}

function toMillis(v) {
    if (typeof v === 'number') return v;
    if (typeof v === 'string') return parseInt(v, 10) || 0;
    if (v && typeof v.toMillis === 'function') return v.toMillis();
    if (v && typeof v._seconds === 'number') return v._seconds * 1000;
    if (v && typeof v.seconds === 'number') return v.seconds * 1000;
    return 0;
}

async function selectWinners(tickets, prizeCount, serverSeed, lotteryId, nonce) {
    const available = [...tickets].sort((a, b) => a.poolNumber - b.poolNumber);
    const winners = [];
    for (let place = 1; place <= prizeCount; place++) {
        if (!available.length) break;
        const hash = hmacSha256Hex(serverSeed, `${lotteryId}:${nonce}:${place}`);
        const idx = parseInt(hash.slice(0, 8), 16) % available.length;
        const selected = available.splice(idx, 1)[0];
        winners.push({ ...selected, place });
    }
    return winners;
}

async function attemptDraw(lotteryId, lottery) {
    const ticketsSnap = await db.collection('lotteryTickets')
        .where('lotteryId', '==', lotteryId).get();
    const tickets = ticketsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    const lotteryRef = db.collection('lotteries').doc(lotteryId);

    // ===== CANCEL PATH =====
    if (tickets.length < (lottery.minTickets || 0)) {
        await db.runTransaction(async tx => {
            // Phase 1: reads
            const snap = await tx.get(lotteryRef);
            if (!snap.exists) return;
            const d = snap.data();
            if (d.status === 'drawn' || d.status === 'cancelled') return;

            const uniqueUids = [...new Set(tickets.map(t => t.uid))];
            const userRefs = new Map();
            const userSnaps = new Map();
            for (const uid of uniqueUids) {
                const uRef = db.collection('users').doc(uid);
                const uSnap = await tx.get(uRef);
                userRefs.set(uid, uRef);
                userSnaps.set(uid, uSnap);
            }

            // Phase 2: writes — sum refunds per user
            const refundsByUid = new Map();
            for (const t of tickets) {
                refundsByUid.set(t.uid, (refundsByUid.get(t.uid) || 0) + (t.entryFee || 0));
            }
            for (const [uid, totalRefund] of refundsByUid) {
                const uSnap = userSnaps.get(uid);
                if (uSnap && uSnap.exists) {
                    tx.update(userRefs.get(uid), {
                        balance: (uSnap.data().balance || 0) + totalRefund
                    });
                }
            }

            tx.update(lotteryRef, {
                status: 'cancelled',
                cancelledAt: Date.now(),
                cancelReason: `Only ${tickets.length} of ${lottery.minTickets} min tickets sold`
            });
        });
        return { cancelled: true };
    }

    // ===== DRAW PATH =====
    const prizeList = (lottery.prizes || []).filter(p => p.amount > 0);
    const winners = await selectWinners(
        tickets,
        Math.min(prizeList.length, tickets.length),
        lottery.serverSeed,
        lotteryId,
        lottery.nonce || 1
    );
    for (let i = 0; i < winners.length; i++) winners[i].prize = prizeList[i].amount;

    await db.runTransaction(async tx => {
        // Phase 1: reads
        const snap = await tx.get(lotteryRef);
        if (!snap.exists) return;
        const d = snap.data();
        if (d.status === 'drawn' || d.status === 'cancelled') return;

        const uniqueUids = [...new Set(winners.map(w => w.uid))];
        const userRefs = new Map();
        const userSnaps = new Map();
        for (const uid of uniqueUids) {
            const uRef = db.collection('users').doc(uid);
            const uSnap = await tx.get(uRef);
            userRefs.set(uid, uRef);
            userSnaps.set(uid, uSnap);
        }

        // Phase 2: writes — sum all prizes per user
        const prizesByUid = new Map();
        for (const w of winners) {
            prizesByUid.set(w.uid, (prizesByUid.get(w.uid) || 0) + (w.prize || 0));
        }
        for (const [uid, totalPrize] of prizesByUid) {
            const uSnap = userSnaps.get(uid);
            if (uSnap && uSnap.exists) {
                tx.update(userRefs.get(uid), {
                    balance: (uSnap.data().balance || 0) + totalPrize
                });
            }
        }

        // One notification per winning ticket
        for (const w of winners) {
            tx.set(db.collection('notifications').doc(), {
                uid: w.uid,
                message: `🎉 You won ${w.prize.toFixed(2)} ৳ (place #${w.place}) in "${lottery.title}"!`,
                type: 'admin',
                timestamp: Date.now(),
                read: false
            });
        }

        tx.update(lotteryRef, {
            status: 'drawn',
            drawnAt: Date.now(),
            drawnBy: 'system',
            winners,
            prizePool: tickets.length * (lottery.entryFee || 0)
        });
    });

    return { success: true, winners };
}

// ============================================================
//  HANDLER — this is what Netlify actually invokes.
//  Called by the schedule (no httpMethod) and by the client
//  fallback (POST /api/lottery-draw).
// ============================================================
exports.handler = async (event, context) => {
    const now = Date.now();
    const trigger = event?.httpMethod ? 'http' : 'schedule';
    console.log(`[lottery-draw] invoked — trigger=${trigger} at ${new Date(now).toISOString()}`);

    try {
        const snap = await db.collection('lotteries').where('status', '==', 'open').get();
        console.log(`[lottery-draw] found ${snap.size} open lotteries`);

        let drawn = 0;
        let cancelled = 0;
        let skipped = 0;
        const errors = [];

        for (const doc of snap.docs) {
            const lot = doc.data();
            const drawAt = toMillis(lot.drawAt);
            if (!drawAt || now < drawAt) {
                skipped++;
                continue;
            }

            console.log(`[lottery-draw] drawing ${doc.id} "${lot.title}" (due ${new Date(drawAt).toISOString()}, now ${new Date(now).toISOString()})`);

            try {
                const result = await attemptDraw(doc.id, lot);
                if (result?.success) drawn++;
                else if (result?.cancelled) cancelled++;
            } catch (e) {
                errors.push({ id: doc.id, error: e.message });
                console.error(`[lottery-draw] failed for ${doc.id}:`, e);
            }
        }

        console.log(`[lottery-draw] done — drawn=${drawn}, cancelled=${cancelled}, skipped=${skipped}, errors=${errors.length}`);

        return {
            statusCode: 200,
            body: JSON.stringify({ drawn, cancelled, skipped, errors, trigger })
        };
    } catch (e) {
        console.error('[lottery-draw] fatal error:', e);
        return {
            statusCode: 500,
            body: JSON.stringify({ error: e.message, trigger })
        };
    }
};
