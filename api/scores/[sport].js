// api/scores/[sport].js
const THE_ODDS_API_KEY = '1c726b4e647c6d48d2a093241b453ab7';
const API_BASE = 'https://api.the-odds-api.com/v4';

module.exports = async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    try {
        const { sport } = req.query;
        const { days = 3 } = req.query;
        
        if (!sport) {
            return res.status(400).json({ error: 'Sport parameter is required' });
        }

        const sportKey = sport.replace('.js', '');
        const url = `${API_BASE}/sports/${sportKey}/scores/?apiKey=${THE_ODDS_API_KEY}&daysFrom=${days}`;
        
        const response = await fetch(url);
        
        if (!response.ok) {
            const errorText = await response.text();
            return res.status(response.status).json({ error: errorText });
        }

        const scores = await response.json();

        // Process scores
        const processed = scores.map(event => ({
            id: event.id,
            sportKey: event.sport_key,
            sportTitle: event.sport_title,
            commenceTime: event.commence_time,
            completed: event.completed,
            homeTeam: event.home_team,
            awayTeam: event.away_team,
            scores: event.scores || [],
            lastUpdate: event.last_update || null
        }));

        res.status(200).json({
            success: true,
            sport: sportKey,
            scores: processed,
            count: processed.length,
            remainingRequests: response.headers.get('x-requests-remaining') || 'N/A'
        });
    } catch (error) {
        console.error('Scores API error:', error);
        res.status(500).json({ error: 'Failed to fetch scores', details: error.message });
    }
};
