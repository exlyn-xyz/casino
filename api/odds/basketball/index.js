// api/odds/soccer/index.js
const THE_ODDS_API_KEY = process.env.THE_ODDS_API_KEY;
const API_BASE = 'https://api.the-odds-api.com/v4';

module.exports = async function handler(req, res) {
  // Enable CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const { region = 'eu', markets = 'h2h,totals,spreads,outrights,player_props' } = req.query;
    
    // The Odds API sport key for soccer is 'soccer' (or 'soccer_epl' for specific leagues)
    // We'll use the generic 'soccer' to get all leagues
    const sportKey = 'basketball_nba'; // For cricket: 'cricket', for tennis: 'tennis'

    const url = `${API_BASE}/sports/${sportKey}/odds/?apiKey=${THE_ODDS_API_KEY}&regions=${region}&markets=${markets}&oddsFormat=decimal`;

    const response = await fetch(url);
    if (!response.ok) {
      const errorText = await response.text();
      return res.status(response.status).json({ error: errorText });
    }

    const data = await response.json();

    // Structure the response
    const events = data.map(event => ({
      id: event.id,
      sportKey: event.sport_key,
      sportTitle: event.sport_title,
      commenceTime: event.commence_time,
      completed: event.completed,
      homeTeam: event.home_team,
      awayTeam: event.away_team,
      scores: event.scores || [],
      bookmakers: event.bookmakers.map(b => ({
        key: b.key,
        title: b.title,
        lastUpdate: b.last_update,
        markets: b.markets.map(m => ({
          key: m.key,
          outcomes: m.outcomes.map(o => ({
            name: o.name,
            price: o.price,
            point: o.point || null
          }))
        }))
      })),
      // Best odds per selection (for display)
      bestOdds: (() => {
        const odds = {};
        event.bookmakers.forEach(b => {
          b.markets.forEach(m => {
            m.outcomes.forEach(o => {
              const key = `${m.key}_${o.name}`;
              if (!odds[key] || o.price > odds[key]) odds[key] = o.price;
            });
          });
        });
        return odds;
      })()
    }));

    res.status(200).json({
      success: true,
      sport: sportKey,
      events,
      count: events.length,
      remainingRequests: response.headers.get('x-requests-remaining') || 'N/A',
      lastUpdated: new Date().toISOString()
    });
  } catch (error) {
    console.error('Odds API error:', error);
    res.status(500).json({ error: 'Failed to fetch odds', details: error.message });
  }
};
