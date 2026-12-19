// BD win777 Aviator API — server-authoritative, provably fair, Firebase Admin wallet.
// Netlify function: /.netlify/functions/aviator (or /api/aviator via redirects)
const crypto = require('crypto');
const express = require('express');
const serverless = require('serverless-http');
const admin = require('firebase-admin');

// ============================================================================
// HOUSE RTP — single variable to tune payouts. 0.95 = 95% RTP.
// ============================================================================
const RTP = 0.95;
const HOUSE_EDGE = 1 - RTP;

// ============================================================================
// Timing (ms)
// ============================================================================
const BETTING_DURATION = 6000;
const CRASH_DURATION = 3000;
const MIN_BET_CENTS = 1000;      // ৳10
const MAX_BET_CENTS = 100000;    // ৳1,000
const MAX_FLIGHT_MS = 60000;

// Grace windows — how long after a phase boundary the server still accepts
// late requests that were clicked before the boundary.
const BET_GRACE_MS = 500;
const CASHOUT_GRACE_MS = 700;

// Multiplier curve: mult(t) = exp(MULTIPLIER_RATE * t_seconds).
const MULTIPLIER_RATE = 0.10;

// ============================================================================
// Firebase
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
function betIdFor(uid, roundId) {
  return crypto.createHash('sha256').update(uid + ':' + roundId).digest('hex').slice(0, 32);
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
// Provably fair crash
// ============================================================================
function calculateCrash(serverSeed, roundId) {
  const hash = crypto.createHmac('sha256', serverSeed).update(String(roundId)).digest();
  const h = hash.readUIntBE(0, 6);
  const E = 2 ** 48;
  const crash = (1 - HOUSE_EDGE) * E / (E - h);
  return Math.max(1.00, Math.floor(crash * 100) / 100);
}
function flightDurationFor(crashPoint) {
  const seconds = Math.log(crashPoint) / MULTIPLIER_RATE;
  return Math.min(Math.round(seconds * 1000), MAX_FLIGHT_MS);
}
function multiplierAt(elapsedMs) {
  return Math.exp(MULTIPLIER_RATE * (elapsedMs / 1000));
}

// ============================================================================
// Round lifecycle
// ----------------------------------------------------------------------------
// FAST PATH: single read of the current round doc. Only hits a transaction when
// a new round must be created (once every ~10s), so 99% of calls are O(1).
// ============================================================================
async function getCurrentRound(now) {
  const snap = await db.collection('aviatorState').doc('current').get();
  if (snap.exists) {
    const r = snap.data();
    if (now < r.roundEndsAt) return r;
  }
  return createNewRound(now);
}

async function createNewRound(now) {
  return db.runTransaction(async tx => {
    const ref = db.collection('aviatorState').doc('current');
    const snap = await tx.get(ref);

    if (snap.exists) {
      const r = snap.data();
      if (now < r.roundEndsAt) return r;
      // Archive the finished round (include bettingEndsAt so cashout can use it)
      tx.set(db.collection('aviatorRounds').doc(r.roundId), {
        roundId: r.roundId,
        crashPoint: r.crashPoint,
        serverSeed: r.serverSeed,
        serverSeedHash: r.serverSeedHash,
        startedAt: r.startTime,
        bettingEndsAt: r.bettingEndsAt,
        crashAt: r.crashAt,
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
// Public state projection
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

// ============================================================================
// STATE
// ============================================================================
async function handleState(uid, req, res) {
  const now = Date.now();
  const round = await getCurrentRound(now);
  const state = publicState(round, now);
  const betId = betIdFor(uid, round.roundId);

  const [betSnap, userSnap, historySnap] = await Promise.all([
    db.collection('aviatorBets').doc(betId).get(),
    db.collection('users').doc(uid).get(),
    db.collection('aviatorRounds').orderBy('endedAt', 'desc').limit(20).get()
  ]);

  let bet = null;
  if (betSnap.exists) {
    const b = betSnap.data();
    bet = {
      betId: betSnap.id,
      amount: taka(b.amountCents),
      amountCents: b.amountCents,
      cashedOut: !!b.cashedOut,
      cashoutMultiplier: b.cashoutMultiplier ?? null,
      payout: b.payoutCents == null ? null : taka(b.payoutCents)
    };
  }

  const history = historySnap.docs.map(d => d.data().crashPoint);
  if (state.status === 'crashed') history.unshift(state.crashPoint);

  const balance = userSnap.exists ? Number(userSnap.data().balance || 0) : 0;

  return res.json({ success: true, state, bet, balance, history });
}

// ============================================================================
// BET
// ============================================================================
async function handleBet(uid, body, res) {
  const amount = cents(body.amount);
  if (!Number.isSafeInteger(amount) || amount < MIN_BET_CENTS || amount > MAX_BET_CENTS) {
    throw err(400, `Bet must be between ৳${taka(MIN_BET_CENTS)} and ৳${taka(MAX_BET_CENTS)}.`);
  }

  const now = Date.now();
  const rawClientTime = Number(body.clientTime);
  const clientTime = Number.isFinite(rawClientTime)
    ? Math.min(now, rawClientTime)
    : now;

  const round = await getCurrentRound(now);

  // Reject if the client was aiming at a previous round
  if (body.roundId && body.roundId !== round.roundId) {
    throw err(409, 'Round has already changed. Please retry.');
  }

  // Server-side gate — must be inside the grace window
  if (now >= round.bettingEndsAt + BET_GRACE_MS) {
    throw err(409, 'Betting is closed for this round.');
  }
  // Past the natural close: only accept if the client clicked before close
  // AND the flight hasn't already crashed.
  if (now >= round.bettingEndsAt) {
    if (clientTime >= round.bettingEndsAt) {
      throw err(409, 'Betting is closed for this round.');
    }
    if (now >= round.crashAt) {
      throw err(409, 'Round already crashed. Wait for the next one.');
    }
  }

  const betId = betIdFor(uid, round.roundId);
  const userRef = db.collection('users').doc(uid);
  const betRef = db.collection('aviatorBets').doc(betId);

  const result = await db.runTransaction(async tx => {
    const stateSnap = await tx.get(db.collection('aviatorState').doc('current'));
    if (!stateSnap.exists || stateSnap.data().roundId !== round.roundId) {
      throw err(409, 'Round changed, please try again.');
    }
    const s = stateSnap.data();
    const txNow = Date.now();
    if (txNow >= s.bettingEndsAt + BET_GRACE_MS) {
      throw err(409, 'Betting is closed for this round.');
    }
    if (txNow >= s.bettingEndsAt) {
      if (clientTime >= s.bettingEndsAt) throw err(409, 'Betting is closed for this round.');
      if (txNow >= s.crashAt) throw err(409, 'Round already crashed. Wait for the next one.');
    }

    const [userSnap, existingBet] = await Promise.all([tx.get(userRef), tx.get(betRef)]);
    if (existingBet.exists) throw err(409, 'You already have a bet in this round.');
    if (!userSnap.exists) throw err(404, 'User profile not found');

    const profile = userSnap.data();
    if (profile.status?.banned || profile.status?.frozen) throw err(403, 'Account unavailable');

    const balanceCents = cents(profile.balance || 0);
    if (balanceCents < amount) throw err(400, 'Insufficient balance.');

    const newBalance = balanceCents - amount;

    tx.update(userRef, { balance: taka(newBalance) });
    tx.create(db.collection('walletTransactions').doc(), {
      uid, game: 'aviator', roundId: round.roundId, betId,
      type: 'aviator_bet', direction: 'debit',
      amount: taka(amount), amountCents: amount,
      balanceBefore: taka(balanceCents), balanceAfter: taka(newBalance),
      createdAt: txNow
    });
    tx.set(betRef, {
      betId, roundId: round.roundId, uid,
      amountCents: amount,
      placedAt: txNow,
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
    roundId: round.roundId,
    amount: taka(amount),
    balance: taka(result.newBalance)
  });
}

// ============================================================================
// CASHOUT
// ============================================================================
async function handleCashout(uid, body, res) {
  const now = Date.now();
  const rawClientTime = Number(body.clientTime);
  const clientTime = Number.isFinite(rawClientTime)
    ? Math.min(now, rawClientTime)
    : now;

  const round = await getCurrentRound(now);

  if (body.roundId && body.roundId !== round.roundId) {
    throw err(409, 'Round has already ended.');
  }

  // Client must have been flying
  if (clientTime < round.bettingEndsAt) {
    throw err(409, 'Flight has not started yet.');
  }
  // Server must still be inside the grace window
  if (now >= round.crashAt + CASHOUT_GRACE_MS) {
    throw err(409, 'Plane already flew away.');
  }
  // Client must have clicked before the crash
  if (clientTime >= round.crashAt) {
    throw err(409, 'Plane already flew away.');
  }

  const elapsed = Math.max(0, clientTime - round.bettingEndsAt);
  const multiplier = Math.floor(multiplierAt(elapsed) * 100) / 100;

  const betId = betIdFor(uid, round.roundId);
  const betRef = db.collection('aviatorBets').doc(betId);
  const userRef = db.collection('users').doc(uid);

  const result = await db.runTransaction(async tx => {
    const [stateSnap, userSnap, betSnap] = await Promise.all([
      tx.get(db.collection('aviatorState').doc('current')),
      tx.get(userRef),
      tx.get(betRef)
    ]);

    if (!stateSnap.exists || stateSnap.data().roundId !== round.roundId) {
      throw err(409, 'Round changed, cashout failed.');
    }
    const s = stateSnap.data();
    const txNow = Date.now();
    if (txNow >= s.crashAt + CASHOUT_GRACE_MS) throw err(409, 'Plane already flew away.');
    if (clientTime >= s.crashAt) throw err(409, 'Plane already flew away.');

    if (!userSnap.exists) throw err(404, 'User profile not found');
    if (!betSnap.exists) throw err(404, 'No active bet found.');
    const bet = betSnap.data();
    if (bet.cashedOut) throw err(409, 'Bet already cashed out.');

    const payoutCents = Math.round(bet.amountCents * multiplier);
    const balanceCents = cents(userSnap.data().balance || 0);
    const newBalance = balanceCents + payoutCents;

    tx.update(userRef, { balance: taka(newBalance) });
    tx.update(betRef, {
      cashedOut: true,
      cashoutMultiplier: multiplier,
      cashoutAt: txNow,
      payoutCents
    });
    tx.create(db.collection('walletTransactions').doc(), {
      uid, game: 'aviator', roundId: round.roundId, betId: bet.betId,
      type: 'aviator_cashout', direction: 'credit',
      amount: taka(payoutCents), amountCents: payoutCents,
      balanceBefore: taka(balanceCents), balanceAfter: taka(newBalance),
      createdAt: txNow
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
    if (action === 'cashout') return await handleCashout(req.uid, req.body, res);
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
