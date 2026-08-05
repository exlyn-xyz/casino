const API_KEY = '1c726b4e647c6d48d2a093241b453ab7';
const BASE_URL = 'https://api.the-odds-api.com/v4';

async function callOddsApi(endpoint, params = {}) {
    params.apiKey = API_KEY;
    const url = new URL(`${BASE_URL}${endpoint}`);
    Object.keys(params).forEach(key => url.searchParams.append(key, params[key]));
    const response = await fetch(url);
    if (!response.ok) {
        const text = await response.text();
        throw new Error(`Odds API error (${response.status}): ${text}`);
    }
    return response.json();
}

async function getSports() {
    const data = await callOddsApi('/sports', {});
    return data.map(s => ({ key: s.key, group: s.group, title: s.title }));
}

async function getEvents(sportKey, regions = 'us,eu', markets = 'h2h,spreads,totals') {
    const data = await callOddsApi(`/sports/${sportKey}/odds`, {
        regions,
        markets,
        oddsFormat: 'decimal'
    });
    return data.map(event => {
        // Extract markets
        const h2h = event.bookmakers[0]?.markets?.find(m => m.key === 'h2h') || null;
        const spreads = event.bookmakers[0]?.markets?.find(m => m.key === 'spreads') || null;
        const totals = event.bookmakers[0]?.markets?.find(m => m.key === 'totals') || null;
        return {
            id: event.id,
            sportKey: event.sport_key,
            homeTeam: event.home_team,
            awayTeam: event.away_team,
            commenceTime: event.commence_time,
            bookmaker: event.bookmakers[0]?.title || 'Unknown',
            markets: {
                h2h: h2h ? h2h.outcomes.map(o => ({ name: o.name, price: o.price })) : [],
                spreads: spreads ? spreads.outcomes.map(o => ({ name: o.name, price: o.price, point: o.point })) : [],
                totals: totals ? totals.outcomes.map(o => ({ name: o.name, price: o.price, point: o.point })) : []
            }
        };
    });
}

module.exports = { getSports, getEvents };
