// api/plinko.js
// Authenticated, server-settled Plinko wallet endpoint for BD win777.
// Uses the same users/{uid}.balance field as api/lottery.js.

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
app.use(express.json({ limit: '32kb' }));

const MULTIPLIERS = {
  8: {
    low:    [5.6, 2.1, 1.1, 1.0, 0.5, 1.0, 1.1, 2.1, 5.6],
    medium: [13, 5, 2, 1.4, 0.5, 1.4, 2, 5, 13],
    high:   [29, 8, 3, 1, 0.3, 1, 3, 8, 29]
  },
  12: {
    low:    [8.1, 3, 1.6, 1.3, 1.1, 1, 0.5, 1, 1.1, 1.3, 1.6, 3, 8.1],
    medium: [33, 11, 4, 2, 1.4, 1.1, 0.5, 1.1, 1.4, 2, 4, 11, 33],
    high:   [170, 24, 8, 3, 1.5, 0.5, 0.3, 0.5, 1.5, 3, 8, 24, 170]
  },
  16: {
    low:    [16, 9, 2, 1.4, 1.2, 1.1, 1, 0.5, 0.3, 0.5, 1, 1.1, 1.2, 1.4, 2, 9, 16],
    medium: [100, 24, 8, 4, 2, 1.4, 1.1, 0.8, 0.5, 0.8, 1.1, 1.4, 2, 4, 8, 24, 100],
    high:   [1000, 130, 26, 9, 4, 2, 0.5, 0.3, 0.2, 0.3, 0.5, 2, 4, 9, 26, 130, 1000]
  }
};

const ALLOWED_ROWS = new Set([8, 12, 16]);
const ALLOWED_RISKS = new Set(['low', 'medium', 'high']);
const ALLOWED_BALL_COUNTS = new Set([1, 3, 5, 10]);
const MIN_STAKE_CENTS = 100; // ৳1.00 per ball
const MAX_STAKE_PER_BALL_CENTS = envMoneyCents('PLINKO_MAX_STAKE_PER_BALL_BDT', 1000);
const MAX_TOTAL_STAKE_CENTS = envMoneyCents('PLINKO_MAX_TOTAL_STAKE_BDT', 10000);
const MAX_ROUND_PAYOUT_CENTS = envMoneyCents('PLINKO_MAX_PAYOUT_BDT', 100000);
const SEED_TTL_MS = 30 * 60 * 1000;
const WAGERS_ENABLED = process.env.PLINKO_ENABLE_REAL_WAGERS === 'true';

function envMoneyCents(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : Math.round(fallback * 100);
}

function toCents(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return NaN;
  const cents = Math.round(amount * 100);
  if (!Number.isSafeInteger(cents) || Math.abs(amount * 100 - cents) > 0.000001) return NaN;
  return cents;
}

function fromCents(cents) {
  return Number((cents / 100).toFixed(2));
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function verifyUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function accountIsBlocked(profile) {
  return Boolean(profile?.status?.banned || profile?.status?.frozen);
}

function blockedReason(profile) {
  if (profile?.status?.banned) return 'Account banned';
  if (profile?.status?.frozen) return 'Account frozen';
  return 'Account unavailable';
}

function httpError(status, message) {
  const error = new Error(message);
  error.statusCode = status;
  return error;
}

async function verifyAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ success: false, error: 'Missing auth token' });

  try {
    const decoded = await admin.auth().verifyIdToken(token);
    req.user = { uid: decoded.uid, email: decoded.email };
    return next();
  } catch (error) {
    return res.status(401).json({ success: false, error: 'Invalid token' });
  }
}

app.post('*', verifyAuth, async (req, res) => {
  try {
    const { action } = req.body || {};
    if (action === 'seed') return await issueSeed(req, res);
    if (action === 'play') return await playRound(req, res);
    if (action === 'status') return await getRoundStatus(req, res);
    return res.status(400).json({ success: false, error: 'Unknown action' });
  } catch (error) {
    console.error('[plinko] API error:', error);
    const status = error.statusCode || 500;
    const message = status >= 500
      ? 'Plinko request failed. Retry with the same request ID.'
      : (error.message || 'Plinko request failed');
    return res.status(status).json({ success: false, error: message });
  }
});

async function loadEligibleUser(uid) {
  const userRef = db.collection('users').doc(uid);
  const snap = await userRef.get();
  if (!snap.exists) throw httpError(404, 'User profile not found');
  const profile = snap.data();
  if (accountIsBlocked(profile)) throw httpError(403, blockedReason(profile));
  return { userRef, profile };
}

async function issueSeed(req, res) {
  const uid = req.user.uid;
  await loadEligibleUser(uid);
  if (!WAGERS_ENABLED) {
    return res.json({ success: true, wagersEnabled: false });
  }

  const seedId = crypto.randomUUID();
  const serverSeed = crypto.randomBytes(32).toString('hex');
  const serverSeedHash = sha256Hex(serverSeed);
  const createdAt = Date.now();
  const expiresAt = createdAt + SEED_TTL_MS;

  await db.collection('plinkoSeeds').doc(seedId).create({
    uid,
    serverSeed,
    serverSeedHash,
    status: 'issued',
    createdAt,
    expiresAt
  });

  return res.json({ success: true, wagersEnabled: true, seedId, serverSeedHash, expiresAt });
}

function validatePlayInput(body) {
  const rows = Number(body.rows);
  const risk = String(body.risk || '');
  const ballCount = Number(body.ballCount);
  const stakeCents = toCents(body.stake);
  const seedId = String(body.seedId || '');
  const requestId = String(body.requestId || '');
  const clientSeed = String(body.clientSeed || '').toLowerCase();

  if (!ALLOWED_ROWS.has(rows)) throw httpError(400, 'Invalid row count');
  if (!ALLOWED_RISKS.has(risk)) throw httpError(400, 'Invalid risk level');
  if (!ALLOWED_BALL_COUNTS.has(ballCount)) throw httpError(400, 'Invalid ball count');
  if (!Number.isSafeInteger(stakeCents) || stakeCents < MIN_STAKE_CENTS) throw httpError(400, 'Minimum stake is ৳1.00 per ball');
  if (stakeCents > MAX_STAKE_PER_BALL_CENTS) throw httpError(400, `Maximum stake is ৳${fromCents(MAX_STAKE_PER_BALL_CENTS).toFixed(2)} per ball`);
  if (!verifyUuid(seedId)) throw httpError(400, 'Invalid fairness seed');
  if (!verifyUuid(requestId)) throw httpError(400, 'Invalid request ID');
  if (!/^[0-9a-f]{32,128}$/.test(clientSeed)) throw httpError(400, 'Invalid client seed');

  const totalStakeCents = stakeCents * ballCount;
  if (totalStakeCents > MAX_TOTAL_STAKE_CENTS) {
    throw httpError(400, `Maximum total stake is ৳${fromCents(MAX_TOTAL_STAKE_CENTS).toFixed(2)} per round`);
  }

  const maxMultiplier = Math.max(...MULTIPLIERS[rows][risk]);
  const maxPossiblePayoutCents = Math.round(totalStakeCents * maxMultiplier);
  if (maxPossiblePayoutCents > MAX_ROUND_PAYOUT_CENTS) {
    throw httpError(400, `This stake can exceed the current round payout limit of ৳${fromCents(MAX_ROUND_PAYOUT_CENTS).toFixed(2)}. Lower the stake or choose different settings.`);
  }

  return { rows, risk, ballCount, stakeCents, totalStakeCents, seedId, requestId, clientSeed, maxMultiplier };
}

function calculateBallResults(input, serverSeed, roundId) {
  const key = Buffer.from(serverSeed, 'hex');
  const multipliers = MULTIPLIERS[input.rows][input.risk];
  const balls = [];
  let totalPayoutCents = 0;

  for (let ballIndex = 0; ballIndex < input.ballCount; ballIndex += 1) {
    const digest = crypto.createHmac('sha256', key)
      .update(`${input.clientSeed}:${roundId}:${ballIndex}`)
      .digest();
    const path = [];
    let slot = 0;
    for (let row = 0; row < input.rows; row += 1) {
      const direction = (digest[Math.floor(row / 8)] >> (row % 8)) & 1;
      path.push(direction);
      slot += direction;
    }
    const multiplier = multipliers[slot];
    const payoutCents = Math.round(input.stakeCents * multiplier);
    totalPayoutCents += payoutCents;
    balls.push({
      index: ballIndex,
      path,
      slot,
      multiplier,
      stake: fromCents(input.stakeCents),
      stakeCents: input.stakeCents,
      payout: fromCents(payoutCents),
      payoutCents,
      net: fromCents(payoutCents - input.stakeCents)
    });
  }

  if (totalPayoutCents > MAX_ROUND_PAYOUT_CENTS) {
    throw httpError(500, 'Calculated payout exceeded the configured round limit');
  }
  return { balls, totalPayoutCents };
}

function publicRoundResult(round) {
  return {
    roundId: round.roundId,
    rows: round.rows,
    risk: round.risk,
    ballCount: round.ballCount,
    stakePerBall: round.stakePerBall,
    totalStake: round.totalStake,
    totalPayout: round.totalPayout,
    serverSeedHash: round.serverSeedHash,
    serverSeed: round.serverSeedReveal,
    clientSeed: round.clientSeed,
    balls: round.balls || [],
    createdAt: round.createdAt,
    settledAt: round.settledAt
  };
}

async function executeRound(uid, input) {
  const requestKey = sha256Hex(`${uid}:${input.requestId}`);
  const requestRef = db.collection('plinkoRequests').doc(requestKey);
  const seedRef = db.collection('plinkoSeeds').doc(input.seedId);
  const userRef = db.collection('users').doc(uid);
  const roundRef = db.collection('plinkoRounds').doc();
  const stakeLedgerRef = db.collection('walletTransactions').doc(`plinko_${roundRef.id}_stake`);
  const payoutLedgerRef = db.collection('walletTransactions').doc(`plinko_${roundRef.id}_payout`);

  const fingerprint = sha256Hex(JSON.stringify({
    seedId: input.seedId,
    clientSeed: input.clientSeed,
    rows: input.rows,
    risk: input.risk,
    ballCount: input.ballCount,
    stakeCents: input.stakeCents
  }));

  return db.runTransaction(async tx => {
    const requestSnap = await tx.get(requestRef);
    if (requestSnap.exists) {
      const requestData = requestSnap.data();
      if (requestData.uid !== uid) throw httpError(403, 'Round request does not belong to this account');
      if (requestData.fingerprint !== fingerprint) {
        throw httpError(409, 'Request ID has already been used for a different wager');
      }
      const existingRoundRef = db.collection('plinkoRounds').doc(requestData.roundId);
      const existingRoundSnap = await tx.get(existingRoundRef);
      const existingUserSnap = await tx.get(userRef);
      if (!existingRoundSnap.exists || existingRoundSnap.data().uid !== uid || !existingUserSnap.exists) {
        throw httpError(409, 'Existing Plinko round could not be recovered');
      }
      return {
        success: true,
        reused: true,
        ...publicRoundResult(existingRoundSnap.data()),
        balance: fromCents(toCents(existingUserSnap.data().balance || 0))
      };
    }

    const seedSnap = await tx.get(seedRef);
    const userSnap = await tx.get(userRef);
    if (!seedSnap.exists) throw httpError(400, 'Fairness seed not found. Refresh the game and try again.');
    if (!userSnap.exists) throw httpError(404, 'User profile not found');

    const seed = seedSnap.data();
    const profile = userSnap.data();
    if (seed.uid !== uid) throw httpError(403, 'Fairness seed does not belong to this account');
    if (seed.status !== 'issued') throw httpError(409, 'Fairness seed has already been used. Refresh the game.');
    if (Date.now() >= Number(seed.expiresAt || 0)) throw httpError(409, 'Fairness seed expired. Refresh the game and try again.');
    if (accountIsBlocked(profile)) throw httpError(403, blockedReason(profile));
    if (sha256Hex(seed.serverSeed) !== seed.serverSeedHash) throw httpError(409, 'Fairness seed commitment check failed');

    const balanceBeforeCents = toCents(profile.balance || 0);
    if (!Number.isSafeInteger(balanceBeforeCents)) throw httpError(409, 'Wallet balance is invalid');
    if (balanceBeforeCents < input.totalStakeCents) throw httpError(400, 'Insufficient balance');

    // The outcome and both wallet ledger entries are committed with the balance
    // change in one Firestore transaction. There is no partially settled wager.
    const calculated = calculateBallResults(input, seed.serverSeed, roundRef.id);
    const balanceAfterStakeCents = balanceBeforeCents - input.totalStakeCents;
    const balanceAfterPayoutCents = balanceAfterStakeCents + calculated.totalPayoutCents;
    if (!Number.isSafeInteger(balanceAfterPayoutCents)) throw httpError(409, 'Wallet balance exceeds the supported range');
    const now = Date.now();
    const roundData = {
      uid,
      roundId: roundRef.id,
      status: 'settled',
      seedId: input.seedId,
      serverSeedHash: seed.serverSeedHash,
      serverSeedReveal: seed.serverSeed,
      clientSeed: input.clientSeed,
      requestId: input.requestId,
      rows: input.rows,
      risk: input.risk,
      ballCount: input.ballCount,
      stakePerBallCents: input.stakeCents,
      stakePerBall: fromCents(input.stakeCents),
      totalStakeCents: input.totalStakeCents,
      totalStake: fromCents(input.totalStakeCents),
      maxMultiplier: input.maxMultiplier,
      balls: calculated.balls,
      totalPayoutCents: calculated.totalPayoutCents,
      totalPayout: fromCents(calculated.totalPayoutCents),
      balanceBefore: fromCents(balanceBeforeCents),
      balanceAfterStake: fromCents(balanceAfterStakeCents),
      balanceAfter: fromCents(balanceAfterPayoutCents),
      createdAt: now,
      settledAt: now
    };

    tx.update(userRef, { balance: fromCents(balanceAfterPayoutCents) });
    tx.update(seedRef, { status: 'used', usedAt: now, roundId: roundRef.id });
    tx.create(roundRef, roundData);
    tx.create(requestRef, {
      uid,
      roundId: roundRef.id,
      fingerprint,
      createdAt: now
    });
    tx.create(stakeLedgerRef, {
      uid,
      type: 'plinko_stake',
      direction: 'debit',
      amount: fromCents(input.totalStakeCents),
      amountCents: input.totalStakeCents,
      balanceBefore: fromCents(balanceBeforeCents),
      balanceAfter: fromCents(balanceAfterStakeCents),
      game: 'plinko',
      roundId: roundRef.id,
      rows: input.rows,
      risk: input.risk,
      ballCount: input.ballCount,
      createdAt: now
    });
    tx.create(payoutLedgerRef, {
      uid,
      type: 'plinko_payout',
      direction: 'credit',
      amount: fromCents(calculated.totalPayoutCents),
      amountCents: calculated.totalPayoutCents,
      balanceBefore: fromCents(balanceAfterStakeCents),
      balanceAfter: fromCents(balanceAfterPayoutCents),
      game: 'plinko',
      roundId: roundRef.id,
      createdAt: now
    });

    return {
      success: true,
      reused: false,
      ...publicRoundResult(roundData),
      balance: fromCents(balanceAfterPayoutCents)
    };
  });
}

async function playRound(req, res) {
  if (!WAGERS_ENABLED) throw httpError(503, 'Real-wallet Plinko wagers are disabled by the operator until the payout schedule is approved.');
  const uid = req.user.uid;
  const input = validatePlayInput(req.body || {});
  const result = await executeRound(uid, input);
  return res.json(result);
}

async function getRoundStatus(req, res) {
  const uid = req.user.uid;
  const requestId = String(req.body?.requestId || '');
  if (!verifyUuid(requestId)) throw httpError(400, 'Invalid request ID');

  const requestKey = sha256Hex(`${uid}:${requestId}`);
  const requestSnap = await db.collection('plinkoRequests').doc(requestKey).get();
  if (!requestSnap.exists || requestSnap.data().uid !== uid) throw httpError(404, 'Round request not found');

  const roundSnap = await db.collection('plinkoRounds').doc(requestSnap.data().roundId).get();
  const userSnap = await db.collection('users').doc(uid).get();
  if (!roundSnap.exists || !userSnap.exists || roundSnap.data().uid !== uid) {
    throw httpError(404, 'Round result not found');
  }
  return res.json({
    success: true,
    ...publicRoundResult(roundSnap.data()),
    balance: fromCents(toCents(userSnap.data().balance || 0))
  });
}

exports.handler = serverless(app);
