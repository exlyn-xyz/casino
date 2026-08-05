const { getSports, getEvents } = require('../_lib/odds-api');

module.exports = async (req, res) => {
    try {
        const { sport } = req.query;
        if (!sport) {
            const sports = await getSports();
            return res.json(sports);
        } else {
            try {
                const events = await getEvents(sport);
                return res.json(events);
            } catch (apiError) {
                // If the API fails (e.g., unsupported sport), return empty array
                console.warn(`Odds API error for ${sport}:`, apiError.message);
                return res.json([]);
            }
        }
    } catch (error) {
        console.error('Events API error:', error);
        res.status(500).json({ error: error.message });
    }
};
