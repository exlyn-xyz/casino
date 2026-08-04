// api/bet/place.js
const admin = require('firebase-admin');

// Initialize Firebase Admin (only once)
if (!admin.apps.length) {
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: 'kmhiu-2693c'
  });
}
const db = admin.firestore();

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { userId, match, selection, odds, stake, sport, market } = req.body;
    if (!userId || !match || !selection || !odds || !stake) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    // Validate stake > 0
    if (stake <= 0) return res.status(400).json({ error: 'Stake must be positive' });

    // Perform balance deduction in a transaction
    const userRef = db.collection('users').doc(userId);
    const betRef = db.collection('bets').doc();

    await db.runTransaction(async (tx) => {
      const userDoc = await tx.get(userRef);
      if (!userDoc.exists) throw new Error('User not found');
      const balance = userDoc.data().balance || 0;
      if (balance < stake) throw new Error('Insufficient balance');

      // Deduct balance
      tx.update(userRef, { balance: balance - stake });

      // Create bet document
      tx.set(betRef, {
        userId,
        match,
        selection,
        odds,
        stake,
        sport,
        market,
        status: 'pending', // pending, won, lost, cashed
        potentialPayout: stake * odds,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        settled: false
      });
    });

    res.status(200).json({ success: true, betId: betRef.id, message: 'Bet placed' });
  } catch (error) {
    console.error('Place bet error:', error);
    res.status(500).json({ error: error.message || 'Failed to place bet' });
  }
};
