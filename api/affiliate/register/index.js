// api/affiliate/register/index.js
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
    // Set CORS headers (if needed)
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        const idToken = authHeader.split('Bearer ')[1];
        const decoded = await admin.auth().verifyIdToken(idToken);
        const uid = decoded.uid;

        // Check user exists
        const userSnap = await db.collection('users').doc(uid).get();
        if (!userSnap.exists) {
            return res.status(404).json({ error: 'User not found' });
        }

        // Check if already affiliate
        const affSnap = await db.collection('affiliates').doc(uid).get();
        if (affSnap.exists) {
            const status = affSnap.data().status;
            if (status === 'active') {
                return res.status(400).json({ error: 'You are already an active affiliate.' });
            } else if (status === 'pending') {
                return res.status(400).json({ error: 'Your application is pending admin approval.' });
            } else {
                return res.status(400).json({ error: 'Your application was rejected. Contact support.' });
            }
        }

        // Create pending affiliate request
        const userData = userSnap.data();
        const affiliateData = {
            uid,
            status: 'pending',
            totalEarnings: 0,
            availableBalance: 0,
            referredUsers: [],
            commissions: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
            name: userData.name || 'User',
            email: userData.email || ''
        };
        await db.collection('affiliates').doc(uid).set(affiliateData);

        // Notify admin (optional) – you can add a notification

        res.json({ success: true, message: 'Affiliate application submitted. Awaiting admin approval.' });
    } catch (error) {
        console.error('Affiliate register error:', error);
        res.status(500).json({ error: error.message || 'Internal server error' });
    }
};
