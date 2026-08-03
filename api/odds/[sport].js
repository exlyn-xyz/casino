// api/odds/[sport].js
module.exports = async (req, res) => {
  // For @vercel/node, dynamic segment is available on req.query
  const { sport } = req.query;
  res.json({ ok: true, sport });
};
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
        const { region = 'eu', markets = 'h2h,totals,spreads,outrights,player_props' } = req.query;
        
        if (!sport) {
            return res.status(400).json({ error: 'Sport parameter is required' });
        }

        // The Odds API expects specific sport keys
        const sportKey = sport.replace('.js', '');
        
        // Build URL with all markets
        const url = `${API_BASE}/sports/${sportKey}/odds/?apiKey=${THE_ODDS_API_KEY}&regions=${region}&markets=${markets}&oddsFormat=decimal`;
        
        const response = await fetch(url);
        
        if (!response.ok) {
            const errorText = await response.text();
            return res.status(response.status).json({ error: errorText });
        }

        const data = await response.json();
        
        // Process and structure the odds data
        const processed = data.map(event => {
            const homeTeam = event.home_team;
            const awayTeam = event.away_team;
            const bookmakers = event.bookmakers || [];
            
            // Get the best odds from all bookmakers
            const bestOdds = {};
            bookmakers.forEach(book => {
                book.markets.forEach(market => {
                    market.outcomes.forEach(outcome => {
                        const key = `${market.key}_${outcome.name}`;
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
                homeTeam,
                awayTeam,
                scores: event.scores || [],
                bookmakers: bookmakers.map(b => ({
                    key: b.key,
                    title: b.title,
                    lastUpdate: b.last_update,
                    markets: b.markets.map(m => ({
                        key: m.key,
                        outcomes: m.outcomes.map(o => ({
                            name: o.name,
                            price: o.price,
                            point: o.point
                        }))
                    }))
                })),
                bestOdds
            };
        });

        res.status(200).json({
            success: true,
            sport: sportKey,
            events: processed,
            count: processed.length,
            remainingRequests: response.headers.get('x-requests-remaining') || 'N/A',
            lastUpdated: new Date().toISOString()
        });
    } catch (error) {
        console.error('Odds API error:', error);
        res.status(500).json({ error: 'Failed to fetch odds', details: error.message });
    }
};
