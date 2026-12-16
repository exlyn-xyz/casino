// api/otp.js — server-side withdrawal OTP
// POST /api/otp   Authorization: Bearer <firebase id token>
//   { action: 'request', purpose: 'withdraw' }              → emails a 6-digit code
//   { action: 'verify',  purpose: 'withdraw', code: '...' }  → validates + consumes
//
// Codes live in /otps (Admin SDK only). Client can never read or write them.

const express = require('express');
const serverless = require('serverless-http');
const admin = require('firebase-admin');

if (!admin.apps.length) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: 'kmhiu-2693c'
    });
}
const db = admin.firestore();

const app = express();
app.use(express.json({ limit: '1mb' }));

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const FROM_EMAIL = process.env.FROM_EMAIL || 'BD win777 <noreply@bdwin777.site>';

const OTP_TTL_MS        = 10 * 60 * 1000;   // 10 min
const RESEND_COOLDOWN   = 60 * 1000;        // 1 request / min / uid / purpose
const MAX_ATTEMPTS      = 5;

function otpEmail(code, purpose) {
    return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>OTP Code</title></head>
<body style="margin:0;padding:0;background:#0a0c10;font-family:Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#0a0c10;padding:20px;">
<tr><td align="center">
<table cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#161b22;border-radius:16px;border:1px solid #2a3340;padding:40px 30px;">
<tr><td align="center"><h1 style="color:#f5a623;font-size:28px;margin:0 0 10px;">BD win777</h1>
<p style="color:#7c8798;font-size:14px;">${purpose} verification</p></td></tr>
<tr><td style="color:#e8ecf1;text-align:center;padding:20px 0;">
<p>Enter this 6-digit code to confirm your <strong>${purpose}</strong>.</p>
</td></tr>
<tr><td align="center" style="background:#0f1319;border-radius:12px;padding:20px;border:1px solid #2a3340;">
<span style="font-size:40px;font-weight:800;letter-spacing:8px;color:#f5a623;display:inline-block;padding:10px 20px;">${code}</span>
</td></tr>
<tr><td style="color:#7c8798;text-align:center;padding-top:20px;font-size:12px;">
<p>This code expires in 10 minutes.<br>If you didn't request this, ignore this email and contact support.</p>
<p>&copy; 2026 BD win777. All rights reserved.</p>
</td></tr>
</table></td></tr></table>
</body></html>`;
}

async function sendEmail(to, subject, html) {
    const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${RESEND_API_KEY}`
        },
        body: JSON.stringify({ from: FROM_EMAIL, to, subject, html })
    });
    if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Resend ${res.status}: ${errText}`);
    }
}

app.post('*', async (req, res) => {
    try {
        // ---- auth ----
        const authz = req.headers.authorization || '';
        const idToken = authz.startsWith('Bearer ') ? authz.slice(7).trim() : '';
        if (!idToken) return res.status(401).json({ success: false, error: 'Missing authorization' });

        let decoded;
        try { decoded = await admin.auth().verifyIdToken(idToken); }
        catch (e) { return res.status(401).json({ success: false, error: 'Invalid or expired session' }); }

        const uid = decoded.uid;
        const { action, code } = req.body || {};
        const purpose = String((req.body && req.body.purpose) || 'withdraw').slice(0, 24);
        const otpRef = db.collection('otps').doc(`${uid}_${purpose}`);

        // ---- REQUEST ----
        if (action === 'request') {
            const userSnap = await db.collection('users').doc(uid).get();
            if (!userSnap.exists) return res.status(404).json({ success: false, error: 'Profile not found' });

            const profile = userSnap.data();
            if (!profile.emailVerified) {
                return res.status(400).json({ success: false, error: 'Verify your email first.' });
            }
            const email = profile.email || decoded.email;
            if (!email) return res.status(400).json({ success: false, error: 'No email on account' });

            const prev = await otpRef.get();
            if (prev.exists && Date.now() - (prev.data().createdAt || 0) < RESEND_COOLDOWN) {
                return res.status(429).json({ success: false, error: 'Please wait a minute before requesting another code.' });
            }

            const otp = String(Math.floor(100000 + Math.random() * 900000));
            await otpRef.set({
                code: otp,
                uid,
                purpose,
                email,
                attempts: 0,
                createdAt: Date.now(),
                expiresAt: Date.now() + OTP_TTL_MS
            });

            try {
                await sendEmail(email, `Your ${purpose} code for BD win777`, otpEmail(otp, purpose));
            } catch (e) {
                await otpRef.delete().catch(() => {});
                console.error('OTP email failed:', e.message);
                return res.status(502).json({ success: false, error: 'Could not send email. Try again shortly.' });
            }

            return res.json({ success: true });
        }

        // ---- VERIFY ----
        if (action === 'verify') {
            const entered = String(code || '').trim();
            if (!/^\d{6}$/.test(entered)) {
                return res.status(400).json({ success: false, error: 'Enter the 6-digit code.' });
            }

            const snap = await otpRef.get();
            if (!snap.exists) {
                return res.status(400).json({ success: false, error: 'No code requested. Tap "Send code" first.' });
            }

            const d = snap.data();
            if (Date.now() > d.expiresAt) {
                await otpRef.delete().catch(() => {});
                return res.status(400).json({ success: false, error: 'Code expired. Request a new one.' });
            }
            if ((d.attempts || 0) >= MAX_ATTEMPTS) {
                await otpRef.delete().catch(() => {});
                return res.status(400).json({ success: false, error: 'Too many attempts. Request a new code.' });
            }
            if (String(d.code) !== entered) {
                await otpRef.update({ attempts: admin.firestore.FieldValue.increment(1) });
                return res.status(400).json({ success: false, error: 'Incorrect code.' });
            }

            await otpRef.delete().catch(() => {});
            return res.json({ success: true });
        }

        return res.status(400).json({ success: false, error: 'Unknown action' });
    } catch (e) {
        console.error('OTP API error:', e);
        return res.status(500).json({ success: false, error: e.message || 'Internal error' });
    }
});

exports.handler = serverless(app);
