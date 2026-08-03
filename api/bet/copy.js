// api/bet/copy.js
// Copy a bet slip from another user (social betting feature)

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
            userId,           // ID of the user copying the bet
            sourceUserId,     // ID of the user whose bet is being copied
            betId,           // The specific bet ID to copy
            stake,           // The stake amount (optional, user can set their own)
            adjustStake      // Whether to adjust stake based on balance
        } = req.body;
        
        // Validate required fields
        if (!userId || !sourceUserId || !betId) {
            return res.status(400).json({ 
                success: false,
                error: 'Missing required fields: userId, sourceUserId, betId' 
            });
        }

        // In production, you would:
        // 1. Verify the source bet exists in Firestore
        // 2. Check if the source bet is still active/valid
        // 3. Check if the user has sufficient balance
        // 4. Create a new bet with the same selections but different user ID
        // 5. Store the reference to the original bet

        // Mock data - in production, fetch from Firestore
        const sourceBet = {
            id: betId,
            userId: sourceUserId,
            match: 'Manchester United vs Liverpool',
            sport: 'soccer',
            selection: 'Manchester United',
            odds: 2.10,
            stake: 100,
            status: 'pending',
            placedAt: new Date().toISOString()
        };

        // Check if user has enough balance (mock check)
        const userBalance = 500; // In production, fetch from Firestore
        const defaultStake = stake || Math.min(sourceBet.stake, userBalance * 0.2);
        
        if (defaultStake > userBalance) {
            return res.status(400).json({
                success: false,
                error: 'Insufficient balance to copy this bet',
                required: defaultStake,
                available: userBalance
            });
        }

        // Create the copied bet
        const newBetId = `copy_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
        
        const copiedBet = {
            id: newBetId,
            userId: userId,
            sourceBetId: betId,
            sourceUserId: sourceUserId,
            match: sourceBet.match,
            sport: sourceBet.sport,
            selection: sourceBet.selection,
            odds: sourceBet.odds,
            stake: defaultStake,
            potentialPayout: (defaultStake * sourceBet.odds).toFixed(2),
            status: 'pending',
            copiedAt: new Date().toISOString(),
            placedAt: new Date().toISOString(),
            isCopy: true
        };

        // In production, save to Firestore
        // await db.collection('bets').doc(newBetId).set(copiedBet);
        // await db.collection('users').doc(userId).update({
        //     balance: admin.firestore.FieldValue.increment(-defaultStake)
        // });

        res.status(200).json({
            success: true,
            message: 'Bet copied successfully',
            copiedBet: copiedBet,
            originalBet: {
                id: sourceBet.id,
                userId: sourceBet.userId,
                match: sourceBet.match,
                selection: sourceBet.selection,
                odds: sourceBet.odds,
                stake: sourceBet.stake
            },
            stakeUsed: defaultStake,
            remainingBalance: userBalance - defaultStake
        });
    } catch (error) {
        console.error('Copy bet error:', error);
        res.status(500).json({ 
            success: false,
            error: 'Failed to copy bet', 
            details: error.message 
        });
    }
};
