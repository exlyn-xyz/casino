// api/bet/place.js
// Place a bet

module.exports = async function handler(req, res) {
    // Enable CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const { 
            userId, 
            matchId, 
            sport, 
            selection, 
            odds, 
            stake,
            isCopy = false,
            sourceBetId = null
        } = req.body;
        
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

        if (odds < 1.01) {
            return res.status(400).json({ 
                success: false,
                error: 'Odds must be greater than 1.01' 
            });
        }

        // In production, you would:
        // 1. Check if user exists in Firestore
        // 2. Check user balance
        // 3. Deduct stake from user balance
        // 4. Store bet in Firestore
        // 5. Return bet confirmation

        // Mock data
        const betId = `bet_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
        
        const betData = {
            id: betId,
            userId: userId,
            matchId: matchId,
            sport: sport,
            selection: selection,
            odds: odds,
            stake: stake,
            potentialPayout: (stake * odds).toFixed(2),
            status: 'pending',
            placedAt: new Date().toISOString(),
            isCopy: isCopy,
            sourceBetId: sourceBetId,
            settledAt: null,
            result: null
        };

        res.status(200).json({
            success: true,
            bet: betData,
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
