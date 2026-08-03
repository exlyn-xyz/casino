// api/bet/copy.js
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
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const { uid, betId, stake, shareWith } = req.body;

        if (!uid || !betId || !stake) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        // Get the original bet
        const originalBetDoc = await db.collection('bets').doc(betId).get();
        if (!originalBetDoc.exists) {
            return res.status(404).json({ error: 'Original bet not found' });
        }

        const originalBet = originalBetDoc.data();

        // Create a copy of the bet
        const copiedBet = {
            uid,
            originalBetId: betId,
            selections: originalBet.selections,
            stake,
            totalOdds: originalBet.totalOdds,
            potentialWin: stake * originalBet.totalOdds,
            betType: originalBet.betType,
            eventId: originalBet.eventId,
            status: 'pending',
            placedAt: Date.now(),
            confirmedAt: null,
            settledAt: null,
            result: null,
            payout: 0,
            isSellable: false,
            sellPrice: 0,
            isSold: false,
            copiedFrom: betId,
            isCopy: true,
            originalUid: originalBet.uid
        };

        // Check user balance
        const userDoc = await db.collection('users').doc(uid).get();
        if (!userDoc.exists) {
            return res.status(404).json({ error: 'User not found' });
        }

        const user = userDoc.data();
        if ((user.balance || 0) < stake) {
            return res.status(400).json({ error: 'Insufficient balance' });
        }

        // Save the copied bet
        const newBetRef = await db.collection('bets').add(copiedBet);
        copiedBet.id = newBetRef.id;

        // Deduct balance
        await db.collection('users').doc(uid).update({
            balance: admin.firestore.FieldValue.increment(-stake)
        });

        // Increment copy count on original bet
        await db.collection('bets').doc(betId).update({
            copyCount: admin.firestore.FieldValue.increment(1)
        });

        // If shareWith is provided, send notification
        if (shareWith) {
            await db.collection('notifications').add({
                uid: originalBet.uid,
                message: `${user.name || 'Someone'} copied your bet slip #${betId}`,
                type: 'bet_copy',
                timestamp: Date.now(),
                read: false,
                data: { copiedBetId: newBetRef.id }
            });
        }

        res.status(200).json({
            success: true,
            betId: newBetRef.id,
            copiedBet,
            message: 'Bet copied successfully',
            shareWith
        });

    } catch (error) {
        console.error('Copy bet error:', error);
        res.status(500).json({ error: 'Failed to copy bet', details: error.message });
    }
};
