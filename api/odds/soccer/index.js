const THE_ODDS_API_KEY = process.env.THE_ODDS_API_KEY;
const API_BASE = 'https://api.the-odds-api.com/v4';
const SPORT_KEY = 'soccer';

// Valid markets for soccer via the /odds endpoint
const VALID_MARKETS = ['h2h', 'totals', 'spreads', 'outrights'];

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const { region = 'eu', markets: rawMarkets } = req.query;

    // Filter out invalid markets
    let marketsParam = 'h2h,totals'; // default fallback
    if (rawMarkets) {
      const requested = rawMarkets.split(',');
      const filtered = requested.filter(m => VALID_MARKETS.includes(m));
      marketsParam = filtered.length > 0 ? filtered.join(',') : 'h2h,totals';
    }

    const url = `${API_BASE}/sports/${SPORT_KEY}/odds/?apiKey=${THE_ODDS_API_KEY}&regions=${region}&markets=${VALID_MARKETS}&oddsFormat=decimal`;

    console.log(`Fetching: ${url}`); // Debug log – remove in production

    const response = await fetch(url);
    if (!response.ok) {
      const errorText = await response.text();
      return res.status(response.status).json({ error: errorText });
    }

    const data = await response.json();

    // Process and return data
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
      sport: SPORT_KEY,
      events,
      count: events.length,
      marketsUsed: marketsParam,
      remainingRequests: response.headers.get('x-requests-remaining') || 'N/A',
      lastUpdated: new Date().toISOString()
    });
  } catch (error) {
    console.error('Odds API error:', error);
    res.status(500).json({ error: 'Failed to fetch odds', details: error.message });
  }
};
