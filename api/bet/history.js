// api/bet/history.js
// Get bet history for a user

module.exports = async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'GET') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const { userId, limit = 20, offset = 0 } = req.query;
        
        if (!userId) {
            return res.status(400).json({ 
                success: false,
                error: 'userId is required' 
            });
        }

        // In production, fetch from Firestore
        // Mock history data
        const mockHistory = [
            {
                id: 'bet_1',
                userId: userId,
                match: 'Manchester United vs Liverpool',
                sport: 'soccer',
                selection: 'Manchester United',
                odds: 2.10,
                stake: 100,
                potentialPayout: 210,
                status: 'won',
                placedAt: new Date(Date.now() - 3600000).toISOString(),
                settledAt: new Date().toISOString()
            },
            {
                id: 'bet_2',
                userId: userId,
                match: 'Bangladesh vs India',
                sport: 'cricket',
                selection: 'India',
                odds: 1.60,
                stake: 50,
                potentialPayout: 80,
                status: 'lost',
                placedAt: new Date(Date.now() - 7200000).toISOString(),
                settledAt: new Date().toISOString()
            },
            {
                id: 'bet_3',
                userId: userId,
                match: 'Djokovic vs Nadal',
                sport: 'tennis',
                selection: 'Djokovic',
                odds: 1.50,
                stake: 200,
                potentialPayout: 300,
                status: 'pending',
                placedAt: new Date().toISOString(),
                settledAt: null
            }
        ];

        // Paginate
        const paginated = mockHistory.slice(offset, offset + limit);

        res.status(200).json({
            success: true,
            userId: userId,
            count: paginated.length,
            total: mockHistory.length,
            history: paginated
        });
    } catch (error) {
        console.error('Bet history error:', error);
        res.status(500).json({ 
            success: false,
            error: 'Failed to fetch bet history', 
            details: error.message 
        });
    }
};
