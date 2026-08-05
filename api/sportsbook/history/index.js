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
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        const idToken = authHeader.split('Bearer ')[1];
        const decoded = await admin.auth().verifyIdToken(idToken);
        const uid = decoded.uid;

        const { status, limit = 50 } = req.query;
        let query = db.collection('bets')
            .where('uid', '==', uid)
            .orderBy('createdAt', 'desc')
            .limit(parseInt(limit));
        if (status && status !== 'all') {
            query = query.where('status', '==', status);
        }
        const snapshot = await query.get();
        const bets = snapshot.docs.map(doc => {
            const data = doc.data();
            return { id: doc.id, ...data };
        });
        res.json(bets);
    } catch (error) {
        console.error('History error:', error);
        res.status(500).json({ error: error.message });
    }
};
