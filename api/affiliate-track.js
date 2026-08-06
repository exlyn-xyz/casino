// api/affiliate/track/index.js
// This endpoint logs affiliate link clicks and redirects to the homepage.
// It receives query parameters like ?ref=CODE&tag=...&site=...&ad=...
// We'll store the click in Firestore for analytics.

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
        const { ref, tag, site, ad, r } = req.query;

        // Validate ref (should be affiliate code)
        if (!ref) {
            // If no ref, just redirect to home
            return res.redirect('/');
        }

        // Find affiliate by referralCode
        const affSnap = await db.collection('affiliates')
            .where('referralCode', '==', ref)
            .limit(1)
            .get();

        let affiliateUid = null;
        if (!affSnap.empty) {
            affiliateUid = affSnap.docs[0].id;
            // Log the click
            await db.collection('affiliateClicks').add({
                affiliateUid,
                ref,
                tag: tag || '',
                site: site || '',
                ad: ad || '',
                r: r || '',
                timestamp: Date.now(),
                ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress || '',
                userAgent: req.headers['user-agent'] || ''
            });
        }

        // Redirect to main site with ref parameter for registration tracking
        // We'll pass ?ref=CODE so the registration page can capture it
        const redirectUrl = `/?ref=${ref}`;
        res.redirect(redirectUrl);
    } catch (error) {
        console.error('Affiliate track error:', error);
        // Still redirect to home
        res.redirect('/');
    }
};
