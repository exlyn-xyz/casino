const admin = require('firebase-admin');

if (!admin.apps.length) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: 'kmhiu-2693c'
    });
}
const db = admin.firestore();

module.exports = async (req, res) => {
    try {
        const { code } = req.query;
        if (!code) {
            return res.status(400).json({ error: 'Bet code required' });
        }

        const snapshot = await db.collection('bets')
            .where('code', '==', code.toUpperCase())
            .limit(1)
            .get();

        if (snapshot.empty) {
            return res.status(404).json({ error: 'Bet code not found' });
        }

        const doc = snapshot.docs[0];
        const data = doc.data();
        res.json({
            id: doc.id,
            selections: data.originalSelections || data.selections,
            stake: data.stake,
            betType: data.betType,
            totalOdds: data.totalOdds,
            potentialPayout: data.potentialPayout,
            code: data.code,
            createdAt: data.createdAt
        });
    } catch (error) {
        console.error('Get bet error:', error);
        res.status(500).json({ error: error.message });
    }
};
