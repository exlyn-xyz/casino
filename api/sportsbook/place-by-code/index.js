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

        const { code, stake } = req.body;

        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        const idToken = authHeader.split('Bearer ')[1];
        const decoded = await admin.auth().verifyIdToken(idToken);
        const uid = decoded.uid;

        if (!code) {
            return res.status(400).json({ error: 'Bet code required' });
        }
        if (!stake || stake < 20) {
            return res.status(400).json({ error: 'Minimum stake 20 ৳' });
        }

        // Find the original bet
        const snapshot = await db.collection('bets')
            .where('code', '==', code.toUpperCase())
            .limit(1)
            .get();

        if (snapshot.empty) {
            return res.status(404).json({ error: 'Bet code not found' });
        }

        const originalDoc = snapshot.docs[0];
        const originalData = originalDoc.data();

        // Check user balance
        const userRef = db.collection('users').doc(uid);
        const userSnap = await userRef.get();
        if (!userSnap.exists) return res.status(404).json({ error: 'User not found' });
        const userData = userSnap.data();
        const balance = userData.balance || 0;
        if (balance < stake) {
            return res.status(400).json({ error: 'Insufficient balance' });
        }

        // Deduct balance
        await userRef.update({ balance: balance - stake });

        // Create new bet with same selections
        const newCode = await generateUniqueCode();
        const newBet = {
            uid,
            selections: originalData.originalSelections || originalData.selections,
            stake: stake,
            betType: originalData.betType,
            totalOdds: originalData.totalOdds,
            potentialPayout: stake * originalData.totalOdds,
            status: 'pending',
            createdAt: Date.now(),
            settled: false,
            code: newCode,
            originalBetCode: code, // Reference to the original
            originalSelections: originalData.originalSelections || originalData.selections
        };
        await db.collection('bets').add(newBet);

        await db.collection('transactions').add({
            uid,
            type: 'bet',
            amount: -stake,
            description: `Bet placed via code ${code} - ${newCode}`,
            timestamp: Date.now()
        });

        res.json({
            success: true,
            code: newCode,
            newBalance: balance - stake
        });
    } catch (error) {
        console.error('Place by code error:', error);
        res.status(500).json({ error: error.message });
    }
};

async function generateUniqueCode() {
    const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code, existing;
    let attempts = 0;
    do {
        code = '';
        for (let i = 0; i < 5; i++) {
            code += CHARS[Math.floor(Math.random() * CHARS.length)];
        }
        const snap = await db.collection('bets').where('code', '==', code).get();
        existing = !snap.empty;
        attempts++;
    } while (existing && attempts < 20);
    return code;
}
