// api/odds/basketball/index.js
// Basketball odds - NBA

const THE_ODDS_API_KEY = process.env.THE_ODDS_API_KEY || '1c726b4e647c6d48d2a093241b453ab7';
const API_BASE = 'https://api.the-odds-api.com/v4';
const SPORT_KEY = 'basketball_nba';

module.exports = async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    try {
        const { region = 'us', markets = 'h2h,spreads,totals' } = req.query;
        
        const url = `${API_BASE}/sports/${SPORT_KEY}/odds/?apiKey=${THE_ODDS_API_KEY}&regions=${region}&markets=${markets}&oddsFormat=decimal`;
        
        const response = await fetch(url);
        
        if (!response.ok) {
            const errorText = await response.text();
            console.error(`Odds API error (${response.status}):`, errorText);
            return res.status(response.status).json({ 
                success: false,
                error: `Odds API returned ${response.status}`,
                details: errorText
            });
        }

        const data = await response.json();
        
        const processed = data.map(event => ({
            id: event.id,
            sportKey: event.sport_key,
            sportTitle: event.sport_title,
            commenceTime: event.commence_time,
            completed: event.completed,
            homeTeam: event.home_team,
            awayTeam: event.away_team,
            scores: event.scores || [],
            bookmakers: event.bookmakers || [],
        }));

        res.status(200).json({
            success: true,
            sport: 'basketball',
            sportKey: SPORT_KEY,
            count: processed.length,
            events: processed,
            remainingRequests: response.headers.get('x-requests-remaining') || 'N/A',
            lastUpdated: new Date().toISOString()
        });
    } catch (error) {
        console.error('Basketball odds error:', error);
        res.status(500).json({ 
            success: false,
            error: 'Failed to fetch basketball odds', 
            details: error.message 
        });
    }
};
