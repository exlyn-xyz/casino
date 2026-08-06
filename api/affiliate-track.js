// api/affiliate-track.js
const express = require('express');
const serverless = require('serverless-http');
const admin = require('firebase-admin');

if (!admin.apps.length) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount), projectId: 'kmhiu-2693c' });
}
const db = admin.firestore();

const app = express();

app.get('*', async (req, res) => {
    try {
        const { ref, tag, site, ad, r } = req.query;
        if (!ref) return res.redirect('/');

        const affSnap = await db.collection('affiliates')
            .where('referralCode', '==', ref)
            .limit(1)
            .get();

        if (!affSnap.empty) {
            const affiliateUid = affSnap.docs[0].id;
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

        res.redirect(`/?ref=${ref}`);
    } catch (error) {
        console.error('Affiliate track error:', error);
        res.redirect('/');
    }
});

exports.handler = serverless(app);
