const admin = require('firebase-admin');

if (!admin.apps.length) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: 'kmhiu-2693c'
    });
}
const db = admin.firestore();

const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function generateBetCode() {
    let code = '';
    for (let i = 0; i < 5; i++) {
        code += CHARS[Math.floor(Math.random() * CHARS.length)];
    }
    return code;
}

async function getUniqueBetCode() {
    let code, existing;
    let attempts = 0;
    do {
        code = generateBetCode();
        const snap = await db.collection('bets').where('code', '==', code).get();
        existing = !snap.empty;
        attempts++;
    } while (existing && attempts < 20);
    return code;
}

module.exports = async (req, res) => {
    try {
        if (req.method !== 'POST') {
            return res.status(405).json({ error: 'Method not allowed' });
        }

        const { selections, stake, betType, totalOdds } = req.body;

        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        const idToken = authHeader.split('Bearer ')[1];
        const decoded = await admin.auth().verifyIdToken(idToken);
        const uid = decoded.uid;

        if (!selections || selections.length === 0) {
            return res.status(400).json({ error: 'No selections' });
        }
        if (!stake || stake < 20) {
            return res.status(400).json({ error: 'Minimum stake 20 ৳' });
        }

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

        // Generate unique bet code
        const code = await getUniqueBetCode();

        const betRecord = {
            uid,
            selections,
            stake,
            betType,
            totalOdds,
            potentialPayout: stake * totalOdds,
            status: 'pending',
            createdAt: Date.now(),
            settled: false,
            code: code,
            // Store original selections for sharing
            originalSelections: selections.map(s => ({
                eventId: s.eventId,
                label: s.label,
                marketKey: s.marketKey,
                odd: s.odd,
                team: s.team
            }))
        };
        const betRef = await db.collection('bets').add(betRecord);

        await db.collection('transactions').add({
            uid,
            type: 'bet',
            amount: -stake,
            description: `Bet placed (${betType}) - ${code}`,
            timestamp: Date.now()
        });

        res.json({
            success: true,
            betId: betRef.id,
            code: code,
            newBalance: balance - stake
        });
    } catch (error) {
        console.error('Place bet error:', error);
        res.status(500).json({ error: error.message });
    }
};
