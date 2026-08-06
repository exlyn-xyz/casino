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
        if (req.method !== 'POST') {
            return res.status(405).json({ error: 'Method not allowed' });
        }

        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        const idToken = authHeader.split('Bearer ')[1];
        const decoded = await admin.auth().verifyIdToken(idToken);
        const uid = decoded.uid;

        // Verify admin role
        const userSnap = await db.collection('users').doc(uid).get();
        if (!userSnap.exists || userSnap.data().role !== 'admin') {
            return res.status(403).json({ error: 'Forbidden: Admin only' });
        }

        const { firstDepositPercent, recurringDepositPercent } = req.body;
        if (firstDepositPercent === undefined || recurringDepositPercent === undefined) {
            return res.status(400).json({ error: 'Missing commission percentages' });
        }

        await db.collection('settings').doc('global').set({
            affiliateFirstDepositPercent: parseFloat(firstDepositPercent) || 50,
            affiliateRecurringDepositPercent: parseFloat(recurringDepositPercent) || 20
        }, { merge: true });

        res.json({ success: true });
    } catch (error) {
        console.error('Commission update error:', error);
        res.status(500).json({ error: error.message });
    }
};
