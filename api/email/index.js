// api/email/index.js
const express = require('express');
const app = express();
app.use(express.json());

// === Firebase Admin SDK setup (required) ===
// You'll need to add your service account JSON to Vercel as a secret.
// For simplicity, we'll use environment variables.
// We'll initialise Admin SDK here.
const admin = require('firebase-admin');

if (!admin.apps.length) {
    // Use environment variable for service account key (JSON string)
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: 'kmhiu-2693c' // your Firebase project ID
    });
}
const db = admin.firestore();

// Resend configuration
const RESEND_API_KEY = 're_KrasF8wn_LAVd6bp6guNkR4f9tLNU4GvH';
const FROM_EMAIL = 'BD win777 <noreply@bdwin777.site>';
const crypto = require('crypto');

function generateToken() {
    return crypto.randomBytes(32).toString('hex');
}

// Main route (handles all POST requests to /api/email)
app.post('*', async (req, res) => {
    try {
        const { action, to, code, purpose, name, uid } = req.body;

        // --- Send OTP (existing) ---
        if (action === 'sendOtp') {
            // ... (keep your existing OTP code)
        }

        // --- Send Verification Link (new) ---
        else if (action === 'sendVerification') {
            if (!to || !uid) {
                return res.status(400).json({ error: 'Email and UID are required' });
            }

            // Generate a unique token
            const token = generateToken();
            const expiresAt = Date.now() + 24 * 60 * 60 * 1000; // 24 hours

            // Store token in Firestore
            await db.collection('emailVerifications').doc(token).set({
                uid,
                email: to,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                expiresAt,
                verified: false
            });

            // Build verification link (points to your verification endpoint)
            const verificationLink = `https://bdwin777.site/api/verify?token=${token}`;
            const subject = 'Verify your email for BD win777';
            const html = `
                <h1>Welcome to BD win777!</h1>
                <p>Please click the link below to verify your email address:</p>
                <p><a href="${verificationLink}" style="display:inline-block;padding:12px 24px;background:#f5a623;color:#111;text-decoration:none;border-radius:8px;">Verify Email</a></p>
                <p>Or copy this link: ${verificationLink}</p>
                <p>This link expires in 24 hours.</p>
                <p>Thank you,<br/>BD win777 Team</p>
            `;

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

module.exports = app;
