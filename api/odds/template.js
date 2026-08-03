// api/odds/template.js
// COPY THIS FILE TO EACH SPORT FOLDER (soccer, cricket, tennis, etc.)
// Replace [SPORT] with the actual sport key (e.g., 'soccer', 'cricket')

const THE_ODDS_API_KEY = process.env.THE_ODDS_API_KEY || '1c726b4e647c6d48d2a093241b453ab7';
const API_BASE = 'https://api.the-odds-api.com/v4';

// Map sport IDs to The Odds API sport keys
const SPORT_MAP = {
    soccer: 'soccer_epl',
    cricket: 'cricket',
    tennis: 'tennis',
    basketball: 'basketball_nba',
    americanfootball_nfl: 'americanfootball_nfl',
    baseball_mlb: 'baseball_mlb',
    icehockey_nhl: 'icehockey_nhl'
};

module.exports = async function handler(req, res) {
    // Enable CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    try {
        // This file is located at /api/odds/[sport]/index.js
        // The folder name is the sport
        const sportPath = __dirname.split('/').pop(); // Gets 'soccer', 'cricket', etc.
        const sportKey = SPORT_MAP[sportPath] || sportPath;
        
        const { region = 'eu', markets = 'h2h,totals,spreads' } = req.query;
        
        // Build URL for The Odds API
        const url = `${API_BASE}/sports/${sportKey}/odds/?apiKey=${THE_ODDS_API_KEY}&regions=${region}&markets=${markets}&oddsFormat=decimal`;
        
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
        
        // Process the data into a cleaner format
        const processed = data.map(event => {
            const bookmakers = event.bookmakers || [];
            
            // Get best odds from all bookmakers
            const bestOdds = {};
            bookmakers.forEach(book => {
                book.markets?.forEach(market => {
                    market.outcomes?.forEach(outcome => {
                        const key = outcome.name;
                        if (!bestOdds[key] || outcome.price > bestOdds[key]) {
                            bestOdds[key] = outcome.price;
                        }
                    });
                });
            });

            return {
                id: event.id,
                sportKey: event.sport_key,
                sportTitle: event.sport_title,
                commenceTime: event.commence_time,
                completed: event.completed,
                homeTeam: event.home_team,
                awayTeam: event.away_team,
                scores: event.scores || [],
                bookmakers: bookmakers.map(b => ({
                    key: b.key,
                    title: b.title,
                    lastUpdate: b.last_update,
                    markets: b.markets?.map(m => ({
                        key: m.key,
                        outcomes: m.outcomes?.map(o => ({
                            name: o.name,
                            price: o.price,
                            point: o.point
                        })) || []
                    })) || []
                })),
                bestOdds: bestOdds
            };
        });

        res.status(200).json({
            success: true,
            sport: sportPath,
            sportKey: sportKey,
            count: processed.length,
            events: processed,
            remainingRequests: response.headers.get('x-requests-remaining') || 'N/A',
            lastUpdated: new Date().toISOString()
        });
    } catch (error) {
        console.error('Odds API error:', error);
        res.status(500).json({ 
            success: false,
            error: 'Failed to fetch odds', 
            details: error.message 
        });
    }
};
