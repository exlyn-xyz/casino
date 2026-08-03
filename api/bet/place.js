// api/bet/place.js
// Place a bet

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
        const { userId, matchId, sport, selection, odds, stake } = req.body;
        
        // Validate required fields
        if (!userId || !matchId || !selection || !odds || !stake) {
            return res.status(400).json({ 
                success: false,
                error: 'Missing required fields: userId, matchId, selection, odds, stake' 
            });
        }

        if (stake <= 0) {
            return res.status(400).json({ 
                success: false,
                error: 'Stake must be greater than 0' 
            });
        }

        // In production, you would:
        // 1. Check user balance from Firestore
        // 2. Deduct stake from user balance
        // 3. Store bet in Firestore
        // 4. Return bet confirmation

        // Mock response
        const betId = `bet_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
        
        res.status(200).json({
            success: true,
            betId: betId,
            userId: userId,
            matchId: matchId,
            sport: sport,
            selection: selection,
            odds: odds,
            stake: stake,
            potentialPayout: (stake * odds).toFixed(2),
            status: 'pending',
            placedAt: new Date().toISOString(),
            message: 'Bet placed successfully'
        });
    } catch (error) {
        console.error('Place bet error:', error);
        res.status(500).json({ 
            success: false,
            error: 'Failed to place bet', 
            details: error.message 
        });
    }
};
