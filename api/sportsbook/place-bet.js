const express = require('express');
const admin = require('firebase-admin');
const app = express();
app.use(express.json());

// Ensure Firebase Admin is initialized (same as in email API)
// We'll reuse the existing admin instance – assume it's already available.

const db = admin.firestore();

app.post('*', async (req, res) => {
    try {
        const { selections, stake, betType, totalOdds } = req.body;
        // Verify user authentication (we need Firebase ID token)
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

        // (Optional) Re‑fetch current odds to confirm they haven't changed
        // For simplicity, we trust the frontend sent the latest odds.
        // In production, you should re‑fetch and compare.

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
            status: 'pending', // or 'accepted'
            createdAt: Date.now(),
            settled: false
        };
        const betRef = await db.collection('bets').add(betRecord);

        // Add to user's bet history (optional)
        // Also log transaction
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
});

module.exports = app;
