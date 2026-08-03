// api/bet/sell.js
const admin = require('firebase-admin');

if (!admin.apps.length) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: serviceAccount.project_id
    });
}
const db = admin.firestore();

module.exports = async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const { uid, betId, sellAmount } = req.body;

        if (!uid || !betId || !sellAmount) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        // Get the bet
        const betDoc = await db.collection('bets').doc(betId).get();
        if (!betDoc.exists) {
            return res.status(404).json({ error: 'Bet not found' });
        }

        const bet = betDoc.data();
        
        // Check if bet belongs to user
        if (bet.uid !== uid) {
            return res.status(403).json({ error: 'Not your bet' });
        }

        // Check if bet can be sold
        if (bet.isSold) {
            return res.status(400).json({ error: 'Bet already sold' });
        }

        if (bet.status !== 'pending' && bet.status !== 'confirmed') {
            return res.status(400).json({ error: 'Bet cannot be sold at this stage' });
        }

        // Calculate sell price (dynamic based on current odds and stake)
        // For simplicity, sell price = stake * (current odds / original odds) * 0.85
        // In reality, this would be more complex
        const currentOdds = bet.totalOdds; // This should be recalculated from live odds
        const sellPrice = Math.min(
            bet.stake * 0.7, // Max 70% of stake
            bet.stake * (currentOdds / bet.totalOdds) * 0.85
        );

        // Check if user is in profit or small loss (sell available)
        const profit = bet.potentialWin - bet.stake;
        const isSmallProfit = profit > 0 && profit < bet.stake * 0.2;
        const isSmallLoss = profit < 0 && profit > -bet.stake * 0.3;

        if (!isSmallProfit && !isSmallLoss) {
            return res.status(400).json({ 
                error: 'Sell not available for this bet. Only available for small profit or small loss positions.',
                profit: profit,
                threshold: '20% profit or 30% loss'
            });
        }

        // Calculate payout
        const payout = Math.max(0, bet.stake + (isSmallProfit ? profit * 0.5 : profit * 0.3));

        // Update user balance
        const userRef = db.collection('users').doc(uid);
        await userRef.update({
            balance: admin.firestore.FieldValue.increment(payout)
        });

        // Mark bet as sold
        await db.collection('bets').doc(betId).update({
            isSold: true,
            sellPrice: payout,
            soldAt: Date.now(),
            status: 'sold'
        });

        // Log transaction
        await db.collection('transactions').add({
            uid,
            type: 'bet_sell',
            betId,
            amount: payout,
            timestamp: Date.now(),
            description: `Sold bet ${betId} for ${payout} ৳`
        });

        res.status(200).json({
            success: true,
            betId,
            sellPrice: payout,
            message: `Bet sold for ${payout} ৳`
        });

    } catch (error) {
        console.error('Sell bet error:', error);
        res.status(500).json({ error: 'Failed to sell bet', details: error.message });
    }
};
