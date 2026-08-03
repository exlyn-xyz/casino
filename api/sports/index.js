// api/sports/index.js
const THE_ODDS_API_KEY = '1c726b4e647c6d48d2a093241b453ab7';
const API_BASE = 'https://api.the-odds-api.com/v4';

module.exports = async function handler(req, res) {
    // Enable CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    try {
        // Get all sports from The Odds API
        const response = await fetch(`${API_BASE}/sports/?apiKey=${THE_ODDS_API_KEY}`);
        
        if (!response.ok) {
            const errorText = await response.text();
            return res.status(response.status).json({ error: errorText });
        }

        const sports = await response.json();
        
        // Filter to only football, cricket, tennis (and any others they want)
        const allowedSports = ['soccer', 'cricket', 'tennis'];
        const filtered = sports.filter(s => allowedSports.includes(s.key));
        
        // Add metadata
        const result = filtered.map(s => ({
            key: s.key,
            title: s.title,
            description: s.description,
            active: s.active,
            hasLive: s.has_live,
            lastUpdated: s.last_updated,
            groups: s.groups || []
        }));

        res.status(200).json({
            success: true,
            sports: result,
            total: result.length,
            remainingRequests: response.headers.get('x-requests-remaining') || 'N/A'
        });
    } catch (error) {
        console.error('Sports API error:', error);
        res.status(500).json({ error: 'Failed to fetch sports', details: error.message });
    }
};
