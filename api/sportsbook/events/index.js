const { getSports, getEvents } = require('../_lib/odds-api');

module.exports = async (req, res) => {
    try {
        const { sport } = req.query;
        if (!sport) {
            const sports = await getSports();
            return res.json(sports);
        } else {
            const events = await getEvents(sport);
            return res.json(events);
        }
    } catch (error) {
        console.error('Events API error:', error);
        // Always return a valid JSON array
        res.json([]);
    }
};
