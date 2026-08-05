const express = require('express');
const { getSports, getEvents } = require('./_lib/odds-api');
const app = express();

app.get('*', async (req, res) => {
    try {
        const { sport } = req.query;
        if (!sport) {
            // Return list of all available sports
            const sports = await getSports();
            return res.json(sports);
        } else {
            // Return events for the given sport
            const events = await getEvents(sport);
            return res.json(events);
        }
    } catch (error) {
        console.error('Events API error:', error);
        res.status(500).json({ error: error.message });
    }
});

module.exports = app;
