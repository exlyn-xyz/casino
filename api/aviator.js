// BD win777 Aviator API — server-authoritative rounds and wallet.
// Netlify function: /.netlify/functions/aviator (redirect /api/aviator)
'use strict';
const crypto = require('crypto');
const express = require('express');
const serverless = require('serverless-http');
const admin = require('firebase-admin');

const RTP = 0.15;
const HOUSE_EDGE = 1 - RTP;
const BETTING_DURATION = 8000;
const CRASH_DURATION = 3000;
const MIN_BET_CENTS = 1000;
const MAX_BET_CENTS = 100000;
const MAX_FLIGHT_MS = 60000;
const MULTIPLIER_RATE = 0.10;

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

function err(status, message) { const e = new Error(message); e.statusCode = status; return e; }
function taka(v) { return Number((v / 100).toFixed(2)); }
function cents(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return NaN;
  return Math.round(n * 100);
}
function betIdFor(uid, roundId, slot) {
  return crypto.createHash('sha256').update(`${uid}:${roundId}:${slot}`).digest('hex').slice(0, 32);
}
async function auth(req, res, next) {
  // Timestamp the action as soon as it reaches our server, before token checks
  // and Firestore work. Database/transaction latency must not move a click later.
  req.receivedAt = Date.now();
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!token) return res.status(401).json({ success:false, error:'Missing auth token' });
  try { req.uid = (await admin.auth().verifyIdToken(token)).uid; return next(); }
  catch { return res.status(401).json({ success:false, error:'Invalid auth token' }); }
}
function calculateCrash(seed, roundId) {
  const h = crypto.createHmac('sha256', seed).update(String(roundId)).digest().readUIntBE(0, 6);
  const E = 2 ** 48;
  return Math.max(1, Math.floor((RTP * E / (E - h)) * 100) / 100);
}
function flightDurationFor(crash) { return Math.min(Math.round(Math.log(crash) / MULTIPLIER_RATE * 1000), MAX_FLIGHT_MS); }
function multiplierAt(ms) { return Math.exp(MULTIPLIER_RATE * (ms / 1000)); }

async function getCurrentRound(now) {
  const snap = await db.collection('aviatorState').doc('current').get();
  if (snap.exists && now < snap.data().roundEndsAt) return snap.data();
  return createNewRound(now);
}
async function createNewRound(now) {
  return db.runTransaction(async tx => {
    const ref = db.collection('aviatorState').doc('current');
    const snap = await tx.get(ref);
    if (snap.exists && now < snap.data().roundEndsAt) return snap.data();
    if (snap.exists) {
      const r = snap.data();
      tx.set(db.collection('aviatorRounds').doc(r.roundId), {
        roundId:r.roundId, crashPoint:r.crashPoint, serverSeed:r.serverSeed,
        serverSeedHash:r.serverSeedHash, startedAt:r.startTime,
        bettingEndsAt:r.bettingEndsAt, crashAt:r.crashAt,
        endedAt:r.crashAt, roundEndsAt:r.roundEndsAt
      });
    }
    const roundId = crypto.randomUUID();
    const serverSeed = crypto.randomBytes(32).toString('hex');
    const serverSeedHash = crypto.createHash('sha256').update(serverSeed).digest('hex');
    const crashPoint = calculateCrash(serverSeed, roundId);
    const startTime = Date.now();
    const bettingEndsAt = startTime + BETTING_DURATION;
    const crashAt = bettingEndsAt + flightDurationFor(crashPoint);
    const round = { roundId, serverSeed, serverSeedHash, crashPoint, startTime, bettingEndsAt, crashAt, roundEndsAt:crashAt + CRASH_DURATION };
    tx.set(ref, round);
    return round;
  });
}
function publicState(r, now) {
  const status = now < r.bettingEndsAt ? 'betting' : now < r.crashAt ? 'flying' : 'crashed';
  const out = { roundId:r.roundId, status, serverTime:now, serverSeedHash:r.serverSeedHash, bettingEndsAt:r.bettingEndsAt, crashAt:r.crashAt };
  if (status === 'flying') out.multiplier = Math.floor(multiplierAt(now - r.bettingEndsAt) * 100) / 100;
  if (status === 'crashed') Object.assign(out, { crashPoint:r.crashPoint, serverSeed:r.serverSeed, roundEndsAt:r.roundEndsAt });
  return out;
}
function serializeBet(snap) {
  if (!snap.exists) return null;
  const b = snap.data();
  return { betId:snap.id, slot:b.slot, amount:taka(b.amountCents), amountCents:b.amountCents,
    cashedOut:!!b.cashedOut, cashoutMultiplier:b.cashoutMultiplier ?? null,
    payout:b.payoutCents == null ? null : taka(b.payoutCents) };
}
async function handleState(uid, res) {
  const now = Date.now(), round = await getCurrentRound(now);
  const state = publicState(round, now);
  const ids = [1,2].map(slot => betIdFor(uid, round.roundId, slot));
  const [betSnaps, userSnap, historySnap] = await Promise.all([
    Promise.all(ids.map(id => db.collection('aviatorBets').doc(id).get())),
    db.collection('users').doc(uid).get(),
    db.collection('aviatorRounds').orderBy('endedAt','desc').limit(20).get()
  ]);
  const bets = betSnaps.map(serializeBet);
  const history = historySnap.docs.map(d => d.data().crashPoint);
  if (state.status === 'crashed') history.unshift(state.crashPoint);
  const balance = userSnap.exists ? Number(userSnap.data().balance || 0) : 0;
  return res.json({ success:true, state, bets, bet:bets[0], balance, history });
}
async function handleBet(uid, body, res, receivedAt) {
  const slot = Number(body.slot);
  if (![1,2].includes(slot)) throw err(400,'Choose betting panel 1 or 2.');
  const amount = cents(body.amount);
  if (!Number.isSafeInteger(amount) || amount < MIN_BET_CENTS || amount > MAX_BET_CENTS)
    throw err(400,'Bet must be between ৳10 and ৳1,000.');
  const requestAt = Number.isFinite(receivedAt) ? receivedAt : Date.now();
  const now = requestAt, round = await getCurrentRound(now);
  if (body.roundId && body.roundId !== round.roundId) throw err(409,'Round changed. Please retry.');
  const betId = betIdFor(uid, round.roundId, slot);
  const userRef = db.collection('users').doc(uid), betRef = db.collection('aviatorBets').doc(betId);
  const result = await db.runTransaction(async tx => {
    const stateRef = db.collection('aviatorState').doc('current');
    const stateSnap = await tx.get(stateRef);
    if (!stateSnap.exists || stateSnap.data().roundId !== round.roundId) throw err(409,'Round changed. Please retry.');
    const s = stateSnap.data(), txNow = requestAt;
    // Server ingress time is authoritative. Firestore processing time must not
    // reject a bet that reached this server before the betting deadline.
    if (txNow >= s.bettingEndsAt) throw err(409,'Betting is closed. Next round is coming.');
    const [userSnap, existing] = await Promise.all([tx.get(userRef),tx.get(betRef)]);
    if (existing.exists) throw err(409,`Panel ${slot} already has a bet this round.`);
    if (!userSnap.exists) throw err(404,'User profile not found.');
    const profile = userSnap.data();
    if (profile.status?.banned || profile.status?.frozen) throw err(403,'Account unavailable.');
    const balanceCents = cents(profile.balance || 0);
    if (balanceCents < amount) throw err(400,'Insufficient balance.');
    const newBalance = balanceCents - amount;
    tx.update(userRef,{balance:taka(newBalance)});
    tx.create(db.collection('walletTransactions').doc(),{
      uid,game:'aviator',roundId:round.roundId,betId,slot,type:'aviator_bet',direction:'debit',
      amount:taka(amount),amountCents:amount,balanceBefore:taka(balanceCents),balanceAfter:taka(newBalance),createdAt:txNow
    });
    tx.create(betRef,{betId,roundId:round.roundId,uid,slot,amountCents:amount,placedAt:txNow,
      cashedOut:false,cashoutMultiplier:null,cashoutAt:null,payoutCents:null});
    return {newBalance};
  });
  return res.json({success:true,betId,slot,roundId:round.roundId,amount:taka(amount),balance:taka(result.newBalance)});
}
async function handleCashout(uid, body, res, receivedAt) {
  const slot = Number(body.slot);
  if (![1,2].includes(slot)) throw err(400,'Choose betting panel 1 or 2.');
  const requestAt = Number.isFinite(receivedAt) ? receivedAt : Date.now();
  const now = requestAt, round = await getCurrentRound(now);
  if (body.roundId && body.roundId !== round.roundId) throw err(409,'Round has changed.');
  const betId = betIdFor(uid,round.roundId,slot);
  const betRef = db.collection('aviatorBets').doc(betId), userRef = db.collection('users').doc(uid);
  const result = await db.runTransaction(async tx => {
    const stateRef = db.collection('aviatorState').doc('current');
    const [stateSnap,userSnap,betSnap] = await Promise.all([tx.get(stateRef),tx.get(userRef),tx.get(betRef)]);
    if (!stateSnap.exists || stateSnap.data().roundId !== round.roundId) throw err(409,'Round changed. Refreshing game state.');
    const s = stateSnap.data(), txNow = requestAt;
    // Cashout valuation uses when this request first reached our server, not
    // when Firestore finished its reads/transaction. Never trust client clocks.
    if (txNow < s.bettingEndsAt) throw err(409,'Flight has not started.');
    if (txNow >= s.crashAt) throw err(409,'Plane already crashed.');
    if (!userSnap.exists) throw err(404,'User profile not found.');
    if (!betSnap.exists) throw err(404,'No bet found in this panel.');
    const b = betSnap.data();
    if (b.cashedOut) throw err(409,'This bet was already cashed out.');
    const multiplier = Math.floor(multiplierAt(txNow - s.bettingEndsAt) * 100) / 100;
    const payoutCents = Math.round(b.amountCents * multiplier);
    const balanceCents = cents(userSnap.data().balance || 0), newBalance = balanceCents + payoutCents;
    tx.update(userRef,{balance:taka(newBalance)});
    tx.update(betRef,{cashedOut:true,cashoutMultiplier:multiplier,cashoutAt:txNow,payoutCents});
    tx.create(db.collection('walletTransactions').doc(),{
      uid,game:'aviator',roundId:round.roundId,betId,slot,type:'aviator_cashout',direction:'credit',
      amount:taka(payoutCents),amountCents:payoutCents,balanceBefore:taka(balanceCents),balanceAfter:taka(newBalance),createdAt:txNow
    });
    return {newBalance,payoutCents,multiplier};
  });
  return res.json({success:true,slot,multiplier:result.multiplier,payout:taka(result.payoutCents),balance:taka(result.newBalance)});
}
app.post('*',auth,async(req,res)=>{
  try {
    const {action}=req.body||{};
    if(action==='state') return await handleState(req.uid,res);
    if(action==='bet') return await handleBet(req.uid,req.body,res,req.receivedAt);
    if(action==='cashout') return await handleCashout(req.uid,req.body,res,req.receivedAt);
    return res.status(400).json({success:false,error:'Unknown action'});
  } catch(e) {
    console.error('[aviator]',e);
    return res.status(e.statusCode||500).json({success:false,error:e.statusCode?e.message:'Aviator request failed'});
  }
});
exports.handler=serverless(app);
