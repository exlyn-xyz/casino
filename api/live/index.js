// api/live/index.js
// Live odds updates (polling)

const THE_ODDS_API_KEY = process.env.THE_ODDS_API_KEY || '1c726b4e647c6d48d2a093241b453ab7';
const API_BASE = 'https://api.the-odds-api.com/v4';

module.exports = async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    try {
        const { sport = 'soccer_epl', region = 'eu', markets = 'h2h' } = req.query;
        
        const url = `${API_BASE}/sports/${sport}/odds/?apiKey=${THE_ODDS_API_KEY}&regions=${region}&markets=${markets}&oddsFormat=decimal`;
        
        const response = await fetch(url);
        
        if (!response.ok) {
            const errorText = await response.text();
            return res.status(response.status).json({ 
                success: false,
                error: `Live API returned ${response.status}`,
                details: errorText
            });
        }

        const data = await response.json();

        res.status(200).json({
            success: true,
            timestamp: new Date().toISOString(),
            count: data.length,
            events: data,
            remainingRequests: response.headers.get('x-requests-remaining') || 'N/A'
        });
    } catch (error) {
        console.error('Live API error:', error);
        res.status(500).json({ 
            success: false,
            error: 'Failed to fetch live updates', 
            details: error.message 
        });
    }
};
