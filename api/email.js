// api/email.js
const express = require('express');
const serverless = require('serverless-http');
const crypto = require('crypto');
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
app.use(express.json());

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const FROM_EMAIL = process.env.FROM_EMAIL || 'BD win777 <noreply@bdwin777.site>';

// ===============================
//  EMAIL TEMPLATES (MUST RETURN A STRING)
// ===============================
function generateOtpEmail(code, purpose) {
    return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>OTP Code</title></head>
<body style="margin:0;padding:0;background:#0a0c10;font-family:Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#0a0c10;padding:20px;">
<tr><td align="center">
<table width="100%" max-width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#161b22;border-radius:16px;border:1px solid #2a3340;padding:40px 30px;">
<tr><td align="center"><h1 style="color:#f5a623;font-size:28px;margin:0 0 10px;">BD win777</h1>
<p style="color:#7c8798;font-size:14px;">Your secure gaming platform</p></td></tr>
<tr><td style="color:#e8ecf1;text-align:center;padding:20px 0;">
<p>You requested a 6‑digit code for <strong>${purpose}</strong>.</p>
<p>Enter this code to complete your action:</p>
</td></tr>
<tr><td align="center" style="background:#0f1319;border-radius:12px;padding:20px;border:1px solid #2a3340;">
<span style="font-size:40px;font-weight:800;letter-spacing:8px;color:#f5a623;display:inline-block;padding:10px 20px;">${code}</span>
</td></tr>
<tr><td style="color:#7c8798;text-align:center;padding-top:20px;font-size:12px;">
<p>This code expires in 10 minutes.<br>If you didn't request this, ignore this email.</p>
<p>&copy; 2026 BD win777. All rights reserved.</p>
</td></tr>
</table></td></tr></table>
</body></html>`;
}

function generateVerificationEmail(name, link) {
    return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>Verify Email</title></head>
<body style="margin:0;padding:0;background:#0a0c10;font-family:Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#0a0c10;padding:20px;">
<tr><td align="center">
<table width="100%" max-width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#161b22;border-radius:16px;border:1px solid #2a3340;padding:40px 30px;">
<tr><td align="center"><h1 style="color:#f5a623;font-size:28px;margin:0 0 10px;">BD win777</h1>
<p style="color:#7c8798;font-size:14px;">Welcome to the winning side</p></td></tr>
<tr><td style="color:#e8ecf1;text-align:center;padding:20px 0;">
<p>Hi <strong>${name || 'Player'}</strong>,</p>
<p>Please verify your email address to unlock deposits, withdrawals, and full access.</p>
</td></tr>
<tr><td align="center" style="padding:10px 0 20px;">
<a href="${link}" style="display:inline-block;background:#f5a623;color:#0a0c10;padding:14px 40px;border-radius:8px;font-weight:700;font-size:16px;text-decoration:none;box-shadow:0 4px 15px rgba(245,166,35,0.4);">Verify Email</a>
</td></tr>
<tr><td style="color:#7c8798;font-size:13px;text-align:center;padding:10px 0;">
<p>Or copy and paste this link into your browser:</p>
<p style="word-break:break-all;background:#0f1319;padding:10px;border-radius:8px;border:1px solid #2a3340;color:#7c8798;font-size:12px;">${link}</p>
</td></tr>
<tr><td style="color:#7c8798;text-align:center;padding-top:20px;font-size:12px;">
<p>This link expires in 24 hours.<br>If you didn't create an account, ignore this email.</p>
<p>&copy; 2026 BD win777. All rights reserved.</p>
</td></tr>
</table></td></tr></table>
</body></html>`;
}

// ===============================
//  SEND EMAIL VIA RESEND
// ===============================
async function sendResendEmail(to, subject, html) {
    // Log the payload to debug (will appear in Netlify function logs)
    console.log('Sending email to:', to);
    console.log('Subject:', subject);
    console.log('HTML length:', html ? html.length : 0);

    if (!html || html.trim().length === 0) {
        throw new Error('HTML content is empty or missing');
    }

    const payload = {
        from: FROM_EMAIL,
        to: to,
        subject: subject,
        html: html
    };

    const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${RESEND_API_KEY}`
        },
        body: JSON.stringify(payload)
    });

    if (!response.ok) {
        const text = await response.text();
        console.error('Resend error response:', text);
        throw new Error(`Resend error (${response.status}): ${text}`);
    }
    return true;
}

// ===============================
//  ROUTES
// ===============================
app.post('*', async (req, res) => {
    try {
        const { action, to, code, purpose, name, uid } = req.body;

        if (action === 'sendOtp') {
            if (!to || !code || !purpose) {
                return res.status(400).json({ error: 'Missing fields: to, code, purpose' });
            }
            const html = generateOtpEmail(code, purpose);
            if (!html) throw new Error('Failed to generate OTP HTML');
            await sendResendEmail(to, `Your ${purpose} code for BD win777`, html);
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
            const html = generateVerificationEmail(name || 'Player', verificationLink);
            if (!html) throw new Error('Failed to generate verification HTML');
            await sendResendEmail(to, 'Verify your email for BD win777', html);
            return res.json({ success: true, message: 'Verification email sent' });
        }

        else {
            return res.status(400).json({ error: 'Invalid action. Use "sendOtp" or "sendVerification"' });
        }
    } catch (error) {
        console.error('Email API error:', error.message);
        return res.status(500).json({ error: error.message || 'Internal server error' });
    }
});

exports.handler = serverless(app);
