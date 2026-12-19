// BD win777 Blackjack API — server-authoritative, Firebase Admin wallet.
// Netlify function: /.netlify/functions/blackjack (or /api/blackjack via redirects)
const crypto = require('crypto');
const express = require('express');
const serverless = require('serverless-http');
const admin = require('firebase-admin');

// ============================================================================
// HOUSE RTP — change this single number to tune payouts.
// 0.95 = 95% RTP (5% house edge).
// Six-deck basic-strategy baseline RTP is ~99.5%, so net winnings are scaled
// by RTP / 0.995 to hit the configured target over time.
// ============================================================================
const RTP = 0.95;
const BASELINE_RTP = 0.995;
const WIN_PAYOUT_SCALE = RTP / BASELINE_RTP;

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

const ENABLE_WAGERS = process.env.BLACKJACK_ENABLE_REAL_WAGERS === 'true';
const MIN_CENTS = moneyEnv('BLACKJACK_MIN_BET_BDT', 10);
const MAX_CENTS = moneyEnv('BLACKJACK_MAX_BET_BDT', 1000);

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];

function moneyEnv(k, fallback) {
  const n = Number(process.env[k]);
  return Math.round((Number.isFinite(n) && n > 0 ? n : fallback) * 100);
}
function cents(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return NaN;
  return Math.round(n * 100);
}
function taka(v) { return Number((v / 100).toFixed(2)); }
function err(status, message) {
  const e = new Error(message);
  e.statusCode = status;
  return e;
}

async function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!token) return res.status(401).json({success:false, error:'Missing auth token'});
  try {
    const d = await admin.auth().verifyIdToken(token);
    req.uid = d.uid;
    next();
  } catch {
    return res.status(401).json({success:false, error:'Invalid auth token'});
  }
}

app.post('*', auth, async (req, res) => {
  try {
    const {action} = req.body || {};
    if (!ENABLE_WAGERS && !['balance','resume'].includes(action)) {
      throw err(503, 'Blackjack real-wallet play is disabled by the operator.');
    }
    if (action === 'resume') return await resumeGame(req.uid, res);
    if (action === 'start') return res.json(await startGame(req.uid, req.body));
    if (action === 'hit' || action === 'stand' || action === 'double') {
      return res.json(await act(req.uid, req.body, action));
    }
    if (action === 'balance') {
      const u = await db.collection('users').doc(req.uid).get();
      if (!u.exists) throw err(404, 'User profile not found');
      return res.json({success:true, balance:Number(u.data().balance || 0)});
    }
    return res.status(400).json({success:false, error:'Unknown action'});
  } catch (e) {
    console.error('[blackjack]', e);
    return res.status(e.statusCode || 500).json({
      success:false,
      error: e.statusCode ? e.message : 'Blackjack request failed'
    });
  }
});

async function resumeGame(uid, res) {
  const snap = await db.collection('blackjackGames')
    .where('uid', '==', uid)
    .where('status', '==', 'playing')
    .limit(1)
    .get();
  if (snap.empty) return res.json({success:true, game:null});
  const game = snap.docs[0].data();
  const user = await db.collection('users').doc(uid).get();
  if (!user.exists) throw err(404, 'User profile not found');
  return res.json({success:true, game:publicGame(game), balance:Number(user.data().balance || 0)});
}

function makeDeck() {
  const d = [];
  for (let deck = 0; deck < 6; deck++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) d.push({rank, suit});
    }
  }
  for (let i = d.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}
function value(card) {
  if (card.rank === 'A') return 11;
  if (['K','Q','J'].includes(card.rank)) return 10;
  return Number(card.rank);
}
function score(hand) {
  let total = hand.reduce((s,c) => s + value(c), 0);
  let aces = hand.filter(c => c.rank === 'A').length;
  while (total > 21 && aces) { total -= 10; aces--; }
  return {
    total,
    soft: hand.some(c => c.rank === 'A') && total <= 21 &&
          hand.reduce((s,c) => s + value(c), 0) === total
  };
}
function natural(hand) { return hand.length === 2 && score(hand).total === 21; }
function draw(g) {
  if (g.deckIndex >= g.deck.length) { g.deck = makeDeck(); g.deckIndex = 0; }
  return g.deck[g.deckIndex++];
}
function publicGame(g) {
  return {
    gameId: g.gameId,
    status: g.status,
    player: g.player,
    dealer: g.status === 'playing' ? [g.dealer[0], {hidden:true}] : g.dealer,
    bet: taka(g.betCents),
    balance: g.balanceAfter,
    playerTotal: score(g.player).total,
    dealerTotal: g.status === 'playing' ? null : score(g.dealer).total,
    result: g.result || null,
    payout: g.payoutCents == null ? null : taka(g.payoutCents),
    createdAt: g.createdAt,
    settledAt: g.settledAt || null
  };
}

async function startGame(uid, body) {
  const bet = cents(body.bet);
  if (!Number.isSafeInteger(bet) || bet < MIN_CENTS || bet > MAX_CENTS) {
    throw err(400, `Bet must be between ৳${taka(MIN_CENTS)} and ৳${taka(MAX_CENTS)}.`);
  }
  const requestId = String(body.requestId || '');
  if (!/^[a-f0-9-]{36}$/i.test(requestId)) throw err(400, 'Invalid request ID');

  const userRef = db.collection('users').doc(uid);
  const gameRef = db.collection('blackjackGames').doc();
  const requestRef = db.collection('blackjackRequests')
    .doc(crypto.createHash('sha256').update(uid + ':' + requestId).digest('hex'));

  const g = {
    gameId: gameRef.id,
    uid,
    status: 'playing',
    deck: makeDeck(),
    deckIndex: 0,
    player: [],
    dealer: [],
    betCents: bet,
    targetRtp: RTP,
    createdAt: Date.now(),
    requestId
  };
  g.player.push(draw(g), draw(g));
  g.dealer.push(draw(g), draw(g));

  const result = await db.runTransaction(async tx => {
    const [uSnap, rSnap] = await Promise.all([tx.get(userRef), tx.get(requestRef)]);

    if (rSnap.exists) {
      const old = await tx.get(db.collection('blackjackGames').doc(rSnap.data().gameId));
      if (!old.exists) throw err(409, 'Previous game could not be recovered');
      return {
        game: old.data(),
        balance: Number(uSnap.data()?.balance || 0),
        reused: true
      };
    }

    const activeSnap = await tx.get(
      db.collection('blackjackGames')
        .where('uid', '==', uid)
        .where('status', '==', 'playing')
        .limit(1)
    );
    if (!activeSnap.empty) throw err(409, 'Finish your current hand before starting another.');

    if (!uSnap.exists) throw err(404, 'User profile not found');
    const u = uSnap.data();
    if (u.status?.banned || u.status?.frozen) throw err(403, 'Account unavailable');

    const before = cents(u.balance || 0);
    if (!Number.isSafeInteger(before) || before < bet) throw err(400, 'Insufficient balance');

    g.balanceAfter = taka(before - bet);
    let ledger = [];

    if (natural(g.player) || natural(g.dealer)) {
      settle(g);
      const after = before - bet + g.payoutCents;
      g.balanceAfter = taka(after);
      ledger.push({
        type: 'blackjack_settlement',
        direction: 'credit',
        amount: taka(g.payoutCents),
        amountCents: g.payoutCents,
        balanceBefore: taka(before - bet),
        balanceAfter: taka(after)
      });
      tx.update(userRef, {balance: taka(after)});
    } else {
      tx.update(userRef, {balance: taka(before - bet)});
    }

    ledger.unshift({
      type: 'blackjack_bet',
      direction: 'debit',
      amount: taka(bet),
      amountCents: bet,
      balanceBefore: taka(before),
      balanceAfter: taka(before - bet)
    });

    for (const item of ledger) {
      tx.create(db.collection('walletTransactions').doc(), {
        uid,
        game: 'blackjack',
        gameId: g.gameId,
        ...item,
        createdAt: Date.now()
      });
    }

    tx.create(gameRef, serialize(g));
    tx.create(requestRef, {uid, gameId: g.gameId, createdAt: Date.now()});

    return {game: g, balance: g.balanceAfter, reused: false};
  });

  return {
    success: true,
    reused: result.reused,
    ...publicGame(result.game),
    balance: result.balance
  };
}

function serialize(g) { return {...g, deck: g.deck}; }

function calibratePayout(betCents, rawPayoutCents) {
  if (rawPayoutCents <= betCents) return rawPayoutCents;
  const profit = rawPayoutCents - betCents;
  return betCents + Math.round(profit * WIN_PAYOUT_SCALE);
}

function settle(g) {
  const p = score(g.player).total;
  const d = score(g.dealer).total;
  if (natural(g.player) && natural(g.dealer)) {
    g.result = 'push'; g.payoutCents = g.betCents;
  } else if (natural(g.player)) {
    g.result = 'blackjack';
    g.payoutCents = calibratePayout(g.betCents, Math.round(g.betCents * 2.5));
  } else if (natural(g.dealer)) {
    g.result = 'dealer_blackjack'; g.payoutCents = 0;
  } else if (p > 21) {
    g.result = 'bust'; g.payoutCents = 0;
  } else if (d > 21 || p > d) {
    g.result = 'win';
    g.payoutCents = calibratePayout(g.betCents, g.betCents * 2);
  } else if (p === d) {
    g.result = 'push'; g.payoutCents = g.betCents;
  } else {
    g.result = 'lose'; g.payoutCents = 0;
  }
  g.status = 'settled';
  g.settledAt = Date.now();
}

async function act(uid, body, action) {
  const gameId = String(body.gameId || '');
  if (!/^[A-Za-z0-9_-]{10,150}$/.test(gameId)) throw err(400, 'Invalid game ID');

  const gameRef = db.collection('blackjackGames').doc(gameId);
  const userRef = db.collection('users').doc(uid);

  return db.runTransaction(async tx => {
    const [gs, us] = await Promise.all([tx.get(gameRef), tx.get(userRef)]);
    if (!gs.exists || gs.data().uid !== uid) throw err(404, 'Game not found');
    if (!us.exists) throw err(404, 'User profile not found');

    const g = gs.data();
    if (g.status !== 'playing') {
      return {
        success: true,
        ...publicGame(g),
        balance: Number(us.data().balance || 0),
        reused: true
      };
    }

    const profile = us.data();
    if (profile.status?.banned || profile.status?.frozen) throw err(403, 'Account unavailable');

    const before = cents(profile.balance || 0);
    let extraDebit = 0;

    if (action === 'hit') {
      g.player.push(draw(g));
      if (score(g.player).total >= 21) finishDealer(g);
    } else if (action === 'stand') {
      finishDealer(g);
    } else if (action === 'double') {
      if (g.player.length !== 2) throw err(400, 'Double is only available on your first two cards');
      if (before < g.betCents) throw err(400, 'Insufficient balance to double');
      extraDebit = g.betCents;
      g.betCents *= 2;
      g.player.push(draw(g));
      finishDealer(g);
    }

    if (g.status === 'settled') {
      const after = before - extraDebit + g.payoutCents;
      tx.update(userRef, {balance: taka(after)});
      if (extraDebit) {
        tx.create(db.collection('walletTransactions').doc(), {
          uid, game: 'blackjack', gameId,
          type: 'blackjack_double', direction: 'debit',
          amount: taka(extraDebit), amountCents: extraDebit,
          balanceBefore: taka(before), balanceAfter: taka(before - extraDebit),
          createdAt: Date.now()
        });
      }
      tx.create(db.collection('walletTransactions').doc(), {
        uid, game: 'blackjack', gameId,
        type: 'blackjack_settlement', direction: 'credit',
        amount: taka(g.payoutCents), amountCents: g.payoutCents,
        balanceBefore: taka(before - extraDebit), balanceAfter: taka(after),
        createdAt: Date.now()
      });
      g.balanceAfter = taka(after);
    } else if (extraDebit) {
      tx.update(userRef, {balance: taka(before - extraDebit)});
      g.balanceAfter = taka(before - extraDebit);
      tx.create(db.collection('walletTransactions').doc(), {
        uid, game: 'blackjack', gameId,
        type: 'blackjack_double', direction: 'debit',
        amount: taka(extraDebit), amountCents: extraDebit,
        balanceBefore: taka(before), balanceAfter: taka(before - extraDebit),
        createdAt: Date.now()
      });
    }

    tx.update(gameRef, serialize(g));
    return {success: true, ...publicGame(g), balance: Number(g.balanceAfter)};
  });
}

function finishDealer(g) {
  while (score(g.dealer).total < 17) g.dealer.push(draw(g));
  settle(g);
}

exports.handler = serverless(app);
