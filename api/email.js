// api/email.js
const express = require('express');
const serverless = require('serverless-http');
const crypto = require('crypto');
const admin = require('firebase-admin');

// Firebase Admin initialization
if (!admin.apps.length) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: 'kmhiu-2693c'
    });
}
const db = admin.firestore();

const app = express();
app.use(express.json());

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const FROM_EMAIL = process.env.FROM_EMAIL || 'BD win777 <noreply@bdwin777.site>';

// ---- Email templates (same as before) ----
function generateOtpEmail(code, purpose) { /* ... unchanged ... */ }
function generateVerificationEmail(name, link) { /* ... unchanged ... */ }

// ---- Resend sender ----
async function sendResendEmail(to, subject, html) {
    const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${RESEND_API_KEY}`
        },
        body: JSON.stringify({ from: FROM_EMAIL, to, subject, html })
    });
    if (!response.ok) {
        const text = await response.text();
        throw new Error(`Resend error (${response.status}): ${text}`);
    }
    return true;
}

// ---- Routes ----
app.post('*', async (req, res) => {
    try {
        const { action, to, code, purpose, name, uid } = req.body;

        if (action === 'sendOtp') {
            if (!to || !code || !purpose) {
                return res.status(400).json({ error: 'Email, code, and purpose are required' });
            }
            const subject = `Your ${purpose} code for BD win777`;
            const html = generateOtpEmail(code, purpose);
            await sendResendEmail(to, subject, html);
            return res.json({ success: true, message: 'OTP email sent' });
        }

        else if (action === 'sendVerification') {
            if (!to || !uid) {
                return res.status(400).json({ error: 'Email and UID are required' });
            }
            const token = crypto.randomBytes(32).toString('hex');
            const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
            await db.collection('emailVerifications').doc(token).set({
                uid,
                email: to,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                expiresAt,
                verified: false
            });

            const verificationLink = `https://bdwin777.netlify.app/api/verify?token=${token}`;
            const subject = 'Verify your email for BD win777';
            const html = generateVerificationEmail(name || 'Player', verificationLink);
            await sendResendEmail(to, subject, html);
            return res.json({ success: true, message: 'Verification email sent' });
        }

        else {
            return res.status(400).json({ error: 'Invalid action' });
        }
    } catch (error) {
        console.error('Email API error:', error.message);
        return res.status(500).json({ error: error.message || 'Internal server error' });
    }
});

exports.handler = serverless(app);
