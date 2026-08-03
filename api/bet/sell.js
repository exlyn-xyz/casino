// api/bet/sell.js
// Sell/cashout a bet before settlement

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
        const { betId, userId } = req.body;
        
        if (!betId || !userId) {
            return res.status(400).json({ 
                success: false,
                error: 'betId and userId are required' 
            });
        }

        // In production:
        // 1. Verify bet exists and belongs to user
        // 2. Check if bet is still active
        // 3. Calculate cashout value (usually less than potential payout)
        // 4. Refund to user balance
        // 5. Update bet status to 'cashed_out'

        // Mock response
        const cashoutAmount = 75.50; // Example cashout value

        res.status(200).json({
            success: true,
            betId: betId,
            userId: userId,
            cashoutAmount: cashoutAmount,
            status: 'cashed_out',
            message: `Bet cashed out for ${cashoutAmount.toFixed(2)} ৳`
        });
    } catch (error) {
        console.error('Cashout error:', error);
        res.status(500).json({ 
            success: false,
            error: 'Failed to cashout bet', 
            details: error.message 
        });
    }
};
