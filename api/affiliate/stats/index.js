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

        // Fetch affiliate document
        const affiliateRef = db.collection('affiliates').doc(uid);
        const affiliateSnap = await affiliateRef.get();
        if (!affiliateSnap.exists) {
            // Return empty stats
            return res.json({
                totalEarnings: 0,
                availableBalance: 0,
                referredUsers: [],
                commissions: []
            });
        }
        const data = affiliateSnap.data();

        // Fetch user details for each referred user
        const referredUserIds = data.referredUsers || [];
        const userPromises = referredUserIds.map(async (uid) => {
            const userSnap = await db.collection('users').doc(uid).get();
            if (userSnap.exists) {
                const user = userSnap.data();
                const userCommissions = (data.commissions || []).filter(c => c.userId === uid);
                const depositCount = userCommissions.length;
                const totalDeposit = userCommissions.reduce((sum, c) => sum + c.depositAmount, 0);
                const commissionEarned = userCommissions.reduce((sum, c) => sum + c.commission, 0);
                return {
                    uid,
                    name: user.name || 'User',
                    email: user.email || '',
                    depositCount,
                    totalDeposit,
                    commissionEarned
                };
            }
            return null;
        });
        const referredUsers = (await Promise.all(userPromises)).filter(Boolean);

        // Build commissions with user names
        const commissions = (data.commissions || []).map(c => {
            const refUser = referredUsers.find(u => u.uid === c.userId);
            return {
                ...c,
                userName: refUser ? refUser.name : 'User'
            };
        });
        commissions.sort((a, b) => b.timestamp - a.timestamp);

        res.json({
            totalEarnings: data.totalEarnings || 0,
            availableBalance: data.availableBalance || 0,
            referredUsers,
            commissions
        });
    } catch (error) {
        console.error('Affiliate stats error:', error);
        res.status(500).json({ error: error.message });
    }
};
