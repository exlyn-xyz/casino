// api/bet/sell.js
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
    const { betId, userId, sellAmount } = req.body;
    if (!betId || !userId || !sellAmount) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const betRef = db.collection('bets').doc(betId);
    const userRef = db.collection('users').doc(userId);

    await db.runTransaction(async (tx) => {
      const betDoc = await tx.get(betRef);
      if (!betDoc.exists) throw new Error('Bet not found');
      const bet = betDoc.data();
      if (bet.userId !== userId) throw new Error('Not your bet');
      if (bet.status !== 'pending') throw new Error('Bet already settled');

      // Add sellAmount to user balance
      tx.update(userRef, { balance: admin.firestore.FieldValue.increment(sellAmount) });
      // Mark bet as cashed (or partially cashed – we can store cashout amount)
      tx.update(betRef, { status: 'cashed', cashoutAmount: sellAmount });
    });

    res.status(200).json({ success: true, message: 'Bet sold' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
