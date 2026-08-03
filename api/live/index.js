// api/live/index.js
const THE_ODDS_API_KEY = '1c726b4e647c6d48d2a093241b453ab7';
const API_BASE = 'https://api.the-odds-api.com/v4';

module.exports = async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Content-Type', 'application/json');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    try {
        const { sport = 'soccer', region = 'eu', markets = 'h2h,totals,spreads' } = req.query;

        // Use the same odds endpoint
        const url = `${API_BASE}/sports/${sport}/odds/?apiKey=${THE_ODDS_API_KEY}&regions=${region}&markets=${markets}&oddsFormat=decimal`;
        
        const response = await fetch(url);
        
        if (!response.ok) {
            const errorText = await response.text();
            return res.status(response.status).json({ error: errorText });
        }

        const data = await response.json();

        // Process live data
        const liveEvents = data.filter(event => {
            // Check if event is live (has scores or is in progress)
            return event.scores && event.scores.length > 0;
        });

        const result = liveEvents.map(event => ({
            id: event.id,
            homeTeam: event.home_team,
            awayTeam: event.away_team,
            commenceTime: event.commence_time,
            scores: event.scores,
            bookmakers: event.bookmakers,
            isLive: true
        }));

        res.status(200).json({
            success: true,
            sport,
            events: result,
            count: result.length,
            timestamp: Date.now(),
            remainingRequests: response.headers.get('x-requests-remaining') || 'N/A',
            updateInterval: 5000 // milliseconds
        });

    } catch (error) {
        console.error('Live odds error:', error);
        res.status(500).json({ error: 'Failed to fetch live odds', details: error.message });
    }
};
