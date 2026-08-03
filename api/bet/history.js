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
        const { userId, limit = 20, offset = 0, includeCopies = true } = req.query;
        
        if (!userId) {
            return res.status(400).json({ 
                success: false,
                error: 'userId is required' 
            });
        }

        // In production, fetch from Firestore
        // Mock history data with copy support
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
                isCopy: false,
                sourceBetId: null,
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
                isCopy: false,
                sourceBetId: null,
                placedAt: new Date(Date.now() - 7200000).toISOString(),
                settledAt: new Date().toISOString()
            },
            {
                id: 'bet_copy_1',
                userId: userId,
                match: 'Real Madrid vs Barcelona',
                sport: 'soccer',
                selection: 'Real Madrid',
                odds: 1.80,
                stake: 25,
                potentialPayout: 45,
                status: 'pending',
                isCopy: true,
                sourceBetId: 'bet_12345',
                placedAt: new Date().toISOString(),
                settledAt: null
            }
        ];

        // Filter if needed
        let filtered = mockHistory;
        if (includeCopies === 'false') {
            filtered = filtered.filter(b => !b.isCopy);
        }

        // Paginate
        const paginated = filtered.slice(offset, offset + limit);

        res.status(200).json({
            success: true,
            userId: userId,
            count: paginated.length,
            total: filtered.length,
            includeCopies: includeCopies === 'true',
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
