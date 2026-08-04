// api/bet/copy.js
const admin = require('firebase-admin');
if (!admin.apps.length) {
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: 'kmhiu-2693c'
  });
}
const db = admin.firestore();

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { sourceBetId, targetUserId, stake } = req.body;
    if (!sourceBetId || !targetUserId || !stake) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    // Fetch the original bet
    const sourceBetDoc = await db.collection('bets').doc(sourceBetId).get();
    if (!sourceBetDoc.exists) throw new Error('Source bet not found');
    const sourceBet = sourceBetDoc.data();

    // Create a new bet for target user with same match, selection, odds
    const newBetRef = db.collection('bets').doc();
    const userRef = db.collection('users').doc(targetUserId);

    await db.runTransaction(async (tx) => {
      const userDoc = await tx.get(userRef);
      if (!userDoc.exists) throw new Error('User not found');
      const balance = userDoc.data().balance || 0;
      if (balance < stake) throw new Error('Insufficient balance');

      tx.update(userRef, { balance: balance - stake });
      tx.set(newBetRef, {
        userId: targetUserId,
        match: sourceBet.match,
        selection: sourceBet.selection,
        odds: sourceBet.odds,
        stake: stake,
        sport: sourceBet.sport || 'unknown',
        market: sourceBet.market || 'h2h',
        status: 'pending',
        potentialPayout: stake * sourceBet.odds,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        copiedFrom: sourceBetId,
        settled: false
      });
    });

    res.status(200).json({ success: true, betId: newBetRef.id });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
