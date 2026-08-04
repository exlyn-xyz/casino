const THE_ODDS_API_KEY = process.env.THE_ODDS_API_KEY;
const API_BASE = 'https://api.the-odds-api.com/v4';
const SPORT_KEY = 'cricket';
const VALID_MARKETS = 'h2h,totals,outrights'; // cricket does not have spreads or player_props

module.exports = async function handler(req, res) {
  // ... same as soccer, but with SPORT_KEY = 'cricket' and VALID_MARKETS = 'h2h,totals,outrights'
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const { region = 'eu', markets } = req.query;
    const marketsParam = markets || VALID_MARKETS;

    const url = `${API_BASE}/sports/${SPORT_KEY}/odds/?apiKey=${THE_ODDS_API_KEY}&regions=${region}&markets=${marketsParam}&oddsFormat=decimal`;

    const response = await fetch(url);
    if (!response.ok) {
      const errorText = await response.text();
      return res.status(response.status).json({ error: errorText });
    }

    const data = await response.json();
    // ... (rest of the processing)
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
