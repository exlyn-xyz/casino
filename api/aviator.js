// BD win777 Aviator API — server-authoritative, provably fair, Firebase Admin wallet.
// Netlify function: /.netlify/functions/aviator (or /api/aviator via redirects)
const crypto = require('crypto');
const express = require('express');
const serverless = require('serverless-http');
const admin = require('firebase-admin');

// ============================================================================
// HOUSE RTP — change this one number to tune payouts.
// 0.95 = 95% RTP (5% house edge). 0.97 = 97% RTP. 0.99 = 99% RTP.
// ============================================================================
const RTP = 0.95;
const HOUSE_EDGE = 1 - RTP;

// ============================================================================
// Timing (milliseconds)
// ============================================================================
const BETTING_DURATION = 6000;
const CRASH_DURATION = 3000;
const MIN_BET_CENTS = 1000;       // ৳10
const MAX_BET_CENTS = 100000;     // ৳1,000
const MAX_FLIGHT_MS = 60000;      // 60s cap → max crash ≈ 403×

// Multiplier curve: multiplier(t) = exp(RATE * t_seconds).
// 0.10 gives 2× at ~6.9s, 5× at ~16.1s, 10× at ~23.0s.
const MULTIPLIER_RATE = 0.10;

// ============================================================================
// Firebase init
// ============================================================================
if (!admin.apps.length) {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT is not configured');
  admin.initializeApp({
    credential: admin.credential.cert(JSON.parse(raw)),
    projectId: 'kmhiu-2693c'
  });
}
const db = admin.firestore();
const app = express();
app.use(express.json({ limit: '32kb' }));

// ============================================================================
// Helpers
// ============================================================================
function err(status, message) {
  const e = new Error(message);
  e.statusCode = status;
  return e;
}
function taka(v) { return Number((v / 100).toFixed(2)); }
function cents(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return NaN;
  return Math.round(n * 100);
}

async function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!token) return res.status(401).json({ success: false, error: 'Missing auth token' });
  try {
    const d = await admin.auth().verifyIdToken(token);
    req.uid = d.uid;
    next();
  } catch {
    return res.status(401).json({ success: false, error: 'Invalid auth token' });
  }
}

// ============================================================================
// Provably fair crash point
// P(crash >= m) = (1 - houseEdge) / m
// Using uniform u ∈ [0, 1): crash = (1 - houseEdge) / (1 - u)
// Integer form: h ∈ [0, 2^48), crash = (1 - houseEdge) * E / (E - h)
// ============================================================================
function calculateCrash(serverSeed, roundId) {
  const hash = crypto.createHmac('sha256', serverSeed).update(String(roundId)).digest();
  const h = hash.readUIntBE(0, 6);
  const E = 2 ** 48;
  const crash = (1 - HOUSE_EDGE) * E / (E - h);
  return Math.max(1.00, Math.floor(crash * 100) / 100);
}

function flightDurationFor(crashPoint) {
  // Solve exp(RATE * t) = crashPoint  →  t = ln(crashPoint) / RATE
  const seconds = Math.log(crashPoint) / MULTIPLIER_RATE;
  return Math.min(Math.round(seconds * 1000), MAX_FLIGHT_MS);
}

function multiplierAt(elapsedMs) {
  return Math.exp(MULTIPLIER_RATE * (elapsedMs / 1000));
}

// ============================================================================
// Round management
// ============================================================================
function publicState(round, now) {
  const status = now < round.bettingEndsAt
    ? 'betting'
    : now < round.crashAt
      ? 'flying'
      : 'crashed';

  const base = {
    roundId: round.roundId,
    status,
    serverTime: now,
    serverSeedHash: round.serverSeedHash,
    bettingEndsAt: round.bettingEndsAt
  };

  if (status === 'flying') {
    const elapsed = now - round.bettingEndsAt;
    base.multiplier = Math.floor(multiplierAt(elapsed) * 100) / 100;
  } else if (status === 'crashed') {
    base.crashPoint = round.crashPoint;
    base.serverSeed = round.serverSeed;
    base.crashAt = round.crashAt;
    base.roundEndsAt = round.roundEndsAt;
  }
  return base;
}

async function getCurrentRound(now) {
  return db.runTransaction(async tx => {
    const ref = db.collection('aviatorState').doc('current');
    const snap = await tx.get(ref);

    if (snap.exists) {
      const r = snap.data();
      if (now < r.roundEndsAt) return r;
      // Archive the finished round
      tx.set(db.collection('aviatorRounds').doc(r.roundId), {
        roundId: r.roundId,
        crashPoint: r.crashPoint,
        serverSeed: r.serverSeed,
        serverSeedHash: r.serverSeedHash,
        startedAt: r.startTime,
        endedAt: r.crashAt,
        roundEndsAt: r.roundEndsAt
      });
    }

    const roundId = crypto.randomUUID();
    const serverSeed = crypto.randomBytes(32).toString('hex');
    const serverSeedHash = crypto.createHash('sha256').update(serverSeed).digest('hex');
    const crashPoint = calculateCrash(serverSeed, roundId);
    const flightMs = flightDurationFor(crashPoint);
    const startTime = now;
    const bettingEndsAt = startTime + BETTING_DURATION;
    const crashAt = bettingEndsAt + flightMs;
    const roundEndsAt = crashAt + CRASH_DURATION;

    const newRound = {
      roundId, serverSeed, serverSeedHash, crashPoint,
      startTime, bettingEndsAt, crashAt, roundEndsAt
    };
    tx.set(ref, newRound);
    return newRound;
  });
}

// ============================================================================
// Actions
// ============================================================================
async function handleState(uid, req, res) {
  const now = Date.now();
  const round = await getCurrentRound(now);
  const state = publicState(round, now);

  // My active bet for this round
  const betSnap = await db.collection('aviatorBets')
    .where('uid', '==', uid)
    .where('roundId', '==', round.roundId)
    .limit(1)
    .get();

  const bet = betSnap.empty ? null : (() => {
    const d = betSnap.docs[0];
    const b = d.data();
    return {
      betId: d.id,
      amount: taka(b.amountCents),
      amountCents: b.amountCents,
      cashedOut: !!b.cashedOut,
      cashoutMultiplier: b.cashoutMultiplier ?? null,
      payout: b.payoutCents == null ? null : taka(b.payoutCents)
    };
  })();

  // Recent history
  const historySnap = await db.collection('aviatorRounds')
    .orderBy('endedAt', 'desc')
    .limit(20)
    .get();
  const history = historySnap.docs.map(d => d.data().crashPoint);
  if (state.status === 'crashed') history.unshift(state.crashPoint);

  // Balance
  const userSnap = await db.collection('users').doc(uid).get();
  const balance = userSnap.exists ? Number(userSnap.data().balance || 0) : 0;

  return res.json({ success: true, state, bet, balance, history });
}

async function handleBet(uid, body, res) {
  const amount = cents(body.amount);
  if (!Number.isSafeInteger(amount) || amount < MIN_BET_CENTS || amount > MAX_BET_CENTS) {
    throw err(400, `Bet must be between ৳${taka(MIN_BET_CENTS)} and ৳${taka(MAX_BET_CENTS)}.`);
  }

  const now = Date.now();
  const round = await getCurrentRound(now);
  if (now >= round.bettingEndsAt) throw err(409, 'Betting is closed for this round.');

  const betId = crypto.randomUUID();

  const result = await db.runTransaction(async tx => {
    // Verify round hasn't changed
    const stateSnap = await tx.get(db.collection('aviatorState').doc('current'));
    if (!stateSnap.exists || stateSnap.data().roundId !== round.roundId) {
      throw err(409, 'Round changed, please try again.');
    }
    if (Date.now() >= stateSnap.data().bettingEndsAt) {
      throw err(409, 'Betting is closed for this round.');
    }

    const userRef = db.collection('users').doc(uid);
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists) throw err(404, 'User profile not found');

    const profile = userSnap.data();
    if (profile.status?.banned || profile.status?.frozen) throw err(403, 'Account unavailable');

    const existing = await tx.get(
      db.collection('aviatorBets')
        .where('uid', '==', uid)
        .where('roundId', '==', round.roundId)
        .limit(1)
    );
    if (!existing.empty) throw err(409, 'You already have a bet in this round.');

    const balanceCents = cents(profile.balance || 0);
    if (balanceCents < amount) throw err(400, 'Insufficient balance.');

    const newBalance = balanceCents - amount;

    tx.update(userRef, { balance: taka(newBalance) });
    tx.create(db.collection('walletTransactions').doc(), {
      uid, game: 'aviator', roundId: round.roundId, betId,
      type: 'aviator_bet', direction: 'debit',
      amount: taka(amount), amountCents: amount,
      balanceBefore: taka(balanceCents), balanceAfter: taka(newBalance),
      createdAt: now
    });
    tx.set(db.collection('aviatorBets').doc(betId), {
      betId, roundId: round.roundId, uid,
      amountCents: amount,
      placedAt: now,
      cashedOut: false,
      cashoutMultiplier: null,
      cashoutAt: null,
      payoutCents: null
    });

    return { newBalance };
  });

  return res.json({
    success: true,
    betId,
    amount: taka(amount),
    balance: taka(result.newBalance)
  });
}

async function handleCashout(uid, req, res) {
  const now = Date.now();
  const round = await getCurrentRound(now);
  if (now < round.bettingEndsAt) throw err(409, 'Flight has not started yet.');
  if (now >= round.crashAt) throw err(409, 'Plane already flew away.');

  const result = await db.runTransaction(async tx => {
    const stateSnap = await tx.get(db.collection('aviatorState').doc('current'));
    if (!stateSnap.exists || stateSnap.data().roundId !== round.roundId) {
      throw err(409, 'Round changed, cashout failed.');
    }
    const currentNow = Date.now();
    const s = stateSnap.data();
    if (currentNow >= s.crashAt) throw err(409, 'Plane already flew away.');

    const elapsed = currentNow - s.bettingEndsAt;
    const multiplier = Math.floor(multiplierAt(elapsed) * 100) / 100;

    const userRef = db.collection('users').doc(uid);
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists) throw err(404, 'User profile not found');

    const betSnap = await tx.get(
      db.collection('aviatorBets')
        .where('uid', '==', uid)
        .where('roundId', '==', round.roundId)
        .limit(1)
    );
    if (betSnap.empty) throw err(404, 'No active bet found.');

    const betDoc = betSnap.docs[0];
    const bet = betDoc.data();
    if (bet.cashedOut) throw err(409, 'Bet already cashed out.');

    const payoutCents = Math.round(bet.amountCents * multiplier);
    const balanceCents = cents(userSnap.data().balance || 0);
    const newBalance = balanceCents + payoutCents;

    tx.update(userRef, { balance: taka(newBalance) });
    tx.update(betDoc.ref, {
      cashedOut: true,
      cashoutMultiplier: multiplier,
      cashoutAt: currentNow,
      payoutCents
    });
    tx.create(db.collection('walletTransactions').doc(), {
      uid, game: 'aviator', roundId: round.roundId, betId: bet.betId,
      type: 'aviator_cashout', direction: 'credit',
      amount: taka(payoutCents), amountCents: payoutCents,
      balanceBefore: taka(balanceCents), balanceAfter: taka(newBalance),
      createdAt: currentNow
    });

    return { newBalance, payoutCents, multiplier };
  });

  return res.json({
    success: true,
    multiplier: result.multiplier,
    payout: taka(result.payoutCents),
    balance: taka(result.newBalance)
  });
}

// ============================================================================
// Router
// ============================================================================
app.post('*', auth, async (req, res) => {
  try {
    const { action } = req.body || {};
    if (action === 'state') return await handleState(req.uid, req, res);
    if (action === 'bet') return await handleBet(req.uid, req.body, res);
    if (action === 'cashout') return await handleCashout(req.uid, req, res);
    return res.status(400).json({ success: false, error: 'Unknown action' });
  } catch (e) {
    console.error('[aviator]', e);
    return res.status(e.statusCode || 500).json({
      success: false,
      error: e.statusCode ? e.message : 'Aviator request failed'
    });
  }
});

exports.handler = serverless(app);
