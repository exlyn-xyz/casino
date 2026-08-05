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
        // Verify Firebase ID token
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        const idToken = authHeader.split('Bearer ')[1];
        const decoded = await admin.auth().verifyIdToken(idToken);
        const uid = decoded.uid;

        // Fetch bets for this user, sorted newest first
        const betsSnap = await db.collection('bets')
            .where('uid', '==', uid)
            .orderBy('createdAt', 'desc')
            .limit(50)
            .get();

        const bets = betsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        return res.json(bets);
    } catch (error) {
        console.error('History API error:', error);
        res.status(500).json({ error: error.message });
    }
};
