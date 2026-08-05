const fetch = require('node-fetch');

const API_KEY = '1c726b4e647c6d48d2a093241b453ab7';
const BASE_URL = 'https://api.the-odds-api.com/v4';

// Helper to call The Odds API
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

// Get list of sports
async function getSports() {
    const data = await callOddsApi('/sports', {});
    return data.map(s => ({ key: s.key, group: s.group, title: s.title }));
}

// Get events with odds for a specific sport
async function getEvents(sportKey, regions = 'us,eu', markets = 'h2h,spreads,totals') {
    const data = await callOddsApi(`/sports/${sportKey}/odds`, {
        regions,
        markets,
        oddsFormat: 'decimal'
    });
    return data.map(event => ({
        id: event.id,
        sportKey: event.sport_key,
        homeTeam: event.home_team,
        awayTeam: event.away_team,
        commenceTime: event.commence_time,
        bookmakers: event.bookmakers,
        // We'll simplify: take the first bookmaker's odds for each market
        odds: event.bookmakers[0]?.markets || []
    }));
}

module.exports = { getSports, getEvents };
