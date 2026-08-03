// api/bet/place.js
const admin = require('firebase-admin');

// Firebase Admin SDK init (if not already)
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
        const { uid, selections, stake, betType, eventId } = req.body;

        // Validate inputs
        if (!uid || !selections || !stake || !betType) {
            return res.status(400).json({ error: 'Missing required fields: uid, selections, stake, betType' });
        }

        if (selections.length < 1) {
            return res.status(400).json({ error: 'At least one selection required' });
        }

        if (stake < 20) {
            return res.status(400).json({ error: 'Minimum stake is 20 ৳' });
        }

        // Get user profile
        const userDoc = await db.collection('users').doc(uid).get();
        if (!userDoc.exists) {
            return res.status(404).json({ error: 'User not found' });
        }

        const user = userDoc.data();
        if (user.status?.banned) {
            return res.status(403).json({ error: 'Account is banned' });
        }

        // Calculate total odds
        let totalOdds = 1;
        selections.forEach(sel => {
            totalOdds *= sel.odds;
        });

        // For accumulator, total odds is the product
        const potentialWin = stake * totalOdds;

        // Check balance
        if ((user.balance || 0) < stake) {
            return res.status(400).json({ error: 'Insufficient balance' });
        }

        // Create bet slip
        const betData = {
            uid,
            selections,
            stake,
            totalOdds,
            potentialWin,
            betType, // 'single', 'accumulator', 'system', etc.
            eventId,
            status: 'pending', // pending, confirmed, settled, void, lost
            placedAt: Date.now(),
            confirmedAt: null,
            settledAt: null,
            result: null,
            payout: 0,
            isSellable: false,
            sellPrice: 0,
            isSold: false,
            copiedFrom: null,
            copyCount: 0
        };

        // Create a delay before confirming (5 seconds) to prevent losses
        // This is handled client-side with a confirmation step

        // Store the bet
        const betRef = await db.collection('bets').add(betData);
        betData.id = betRef.id;

        // Deduct balance (but only after confirmation)
        // For now, we'll hold the amount (pending status)

        res.status(200).json({
            success: true,
            betId: betRef.id,
            bet: betData,
            message: 'Bet placed successfully. Confirming in 5 seconds...',
            estimatedWin: potentialWin
        });

    } catch (error) {
        console.error('Place bet error:', error);
        res.status(500).json({ error: 'Failed to place bet', details: error.message });
    }
};
