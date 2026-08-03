// api/bet/history.js
const admin = require('firebase-admin');

if (!admin.apps.length) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: serviceAccount.project_id
    });
}
const db = admin.firestore();

module.exports = async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'GET') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const { uid, limit = 20, status, from, to } = req.query;

        if (!uid) {
            return res.status(400).json({ error: 'User ID is required' });
        }

        let query = db.collection('bets')
            .where('uid', '==', uid)
            .orderBy('placedAt', 'desc')
            .limit(parseInt(limit));

        if (status) {
            query = query.where('status', '==', status);
        }

        if (from) {
            query = query.where('placedAt', '>=', parseInt(from));
        }

        if (to) {
            query = query.where('placedAt', '<=', parseInt(to));
        }

        const snapshot = await query.get();
        
        const bets = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        res.status(200).json({
            success: true,
            bets,
            count: bets.length,
            total: bets.length
        });

    } catch (error) {
        console.error('Bet history error:', error);
        res.status(500).json({ error: 'Failed to fetch bet history', details: error.message });
    }
};
