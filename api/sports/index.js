// api/sports/index.js
// Returns list of all available sports

const sportsData = [
    { id: 'soccer', name: 'Soccer', icon: '⚽', popular: true },
    { id: 'cricket', name: 'Cricket', icon: '🏏', popular: true },
    { id: 'tennis', name: 'Tennis', icon: '🎾', popular: true },
    { id: 'basketball', name: 'Basketball', icon: '🏀', popular: false },
    { id: 'americanfootball_nfl', name: 'NFL', icon: '🏈', popular: false },
    { id: 'baseball_mlb', name: 'MLB', icon: '⚾', popular: false },
    { id: 'icehockey_nhl', name: 'NHL', icon: '🏒', popular: false },
    { id: 'mma_mixed_martial_arts', name: 'MMA', icon: '🥊', popular: false }
];

module.exports = async function handler(req, res) {
    // Enable CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    try {
        const { popular } = req.query;
        let sports = sportsData;
        
        // Filter popular if requested
        if (popular === 'true') {
            sports = sports.filter(s => s.popular);
        }

        res.status(200).json({
            success: true,
            count: sports.length,
            sports: sports
        });
    } catch (error) {
        console.error('Sports API error:', error);
        res.status(500).json({ 
            success: false, 
            error: 'Failed to fetch sports',
            details: error.message 
        });
    }
};
