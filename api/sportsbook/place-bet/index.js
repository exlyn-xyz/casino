const admin = require('firebase-admin');

// Ensure Firebase Admin is initialized (if not already)
if (!admin.apps.length) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: 'kmhiu-2693c'
    });
}
const db = admin.firestore();

module.exports = async (req, res) => {
    try {
        // Only POST allowed
        if (req.method !== 'POST') {
            return res.status(405).json({ error: 'Method not allowed' });
        }

        const { selections, stake, betType, totalOdds } = req.body;

        // Verify Firebase ID token
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        const idToken = authHeader.split('Bearer ')[1];
        const decoded = await admin.auth().verifyIdToken(idToken);
        const uid = decoded.uid;

        // Validate selections
        if (!selections || selections.length === 0) {
            return res.status(400).json({ error: 'No selections provided' });
        }
        if (!stake || stake < 20) {
            return res.status(400).json({ error: 'Minimum stake is 20 ৳' });
        }

        // Check user balance
        const userRef = db.collection('users').doc(uid);
        const userSnap = await userRef.get();
        if (!userSnap.exists) return res.status(404).json({ error: 'User not found' });
        const userData = userSnap.data();
        const balance = userData.balance || 0;
        if (balance < stake) {
            return res.status(400).json({ error: 'Insufficient balance' });
        }

        // (Optional) re-fetch odds to confirm – we'll trust client for now

        // Deduct balance
        await userRef.update({ balance: balance - stake });

        // Save bet to Firestore
        const betRecord = {
            uid,
            selections,
            stake,
            betType,
            totalOdds,
            potentialPayout: stake * totalOdds,
            status: 'pending',
            createdAt: Date.now(),
            settled: false
        };
        const betRef = await db.collection('bets').add(betRecord);

        // Log transaction
        await db.collection('transactions').add({
            uid,
            type: 'bet',
            amount: -stake,
            description: `Bet placed (${betType})`,
            timestamp: Date.now()
        });

        return res.json({ success: true, betId: betRef.id, newBalance: balance - stake });
    } catch (error) {
        console.error('Place bet error:', error);
        res.status(500).json({ error: error.message });
    }
};
