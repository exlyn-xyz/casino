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
app.use(express.json({ limit: '2mb' }));

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const FROM_EMAIL = process.env.FROM_EMAIL || 'BD win777 <noreply@bdwin777.site>';

// Small gap between sends keeps us under Resend's rate limit (10/sec)
const SEND_GAP_MS = 200;
const MAX_BULK = 500;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ===== Templates =====
function otpTemplate(code, purpose) {
    return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>OTP Code</title></head>
<body style="margin:0;padding:0;background:#0a0c10;font-family:Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#0a0c10;padding:20px;">
<tr><td align="center">
<table cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#161b22;border-radius:16px;border:1px solid #2a3340;padding:40px 30px;">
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

function verifyTemplate(name, link) {
    return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>Verify Email</title></head>
<body style="margin:0;padding:0;background:#0a0c10;font-family:Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#0a0c10;padding:20px;">
<tr><td align="center">
<table cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#161b22;border-radius:16px;border:1px solid #2a3340;padding:40px 30px;">
<tr><td align="center"><h1 style="color:#f5a623;font-size:28px;margin:0 0 10px;">BD win777</h1>
<p style="color:#7c8798;font-size:14px;">Welcome to the winning side</p></td></tr>
<tr><td style="color:#e8ecf1;text-align:center;padding:20px 0;">
<p>Hi <strong>${name || 'Player'}</strong>,</p>
<p>Please verify your email address to unlock deposits, withdrawals, and full access.</p>
</td></tr>
<tr><td align="center" style="padding:10px 0 20px;">
<a href="${link}" style="display:inline-block;background:#f5a623;color:#0a0c10;padding:14px 40px;border-radius:8px;font-weight:700;font-size:16px;text-decoration:none;">Verify Email</a>
</td></tr>
<tr><td style="color:#7c8798;font-size:13px;text-align:center;padding:10px 0;">
<p>Or paste this link into your browser:</p>
<p style="word-break:break-all;background:#0f1319;padding:10px;border-radius:8px;border:1px solid #2a3340;color:#7c8798;font-size:12px;">${link}</p>
</td></tr>
<tr><td style="color:#7c8798;text-align:center;padding-top:20px;font-size:12px;">
<p>This link expires in 24 hours.<br>If you didn't create an account, ignore this email.</p>
<p>&copy; 2026 BD win777. All rights reserved.</p>
</td></tr>
</table></td></tr></table>
</body></html>`;
}

// ===== Send helpers =====
async function sendEmail(to, subject, html) {
    if (!html || !html.trim()) throw new Error('Email body is empty');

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

// Sends one email per recipient so addresses stay private.
async function sendBulk(recipients, subject, html) {
    let sent = 0;
    const failed = [];
    for (const email of recipients) {
        try {
            await sendEmail(email, subject, html);
            sent++;
            if (SEND_GAP_MS) await new Promise(r => setTimeout(r, SEND_GAP_MS));
        } catch (e) {
            failed.push({ email, error: e.message });
        }
    }
    return { sent, failed };
}

// ===== Routes =====
app.post('*', async (req, res) => {
    try {
        const { action, to, code, purpose, name, uid, subject, html } = req.body;

        if (action === 'sendOtp') {
            if (!to || !code || !purpose) {
                return res.status(400).json({ error: 'Missing to, code, or purpose' });
            }
            await sendEmail(to, `Your ${purpose} code for BD win777`, otpTemplate(code, purpose));
            return res.json({ success: true });
        }

        if (action === 'sendVerification') {
            if (!to || !uid) {
                return res.status(400).json({ error: 'Missing to or uid' });
            }

            const token = crypto.randomBytes(32).toString('hex');
            await db.collection('emailVerifications').doc(token).set({
                uid,
                email: to,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                expiresAt: Date.now() + 24 * 60 * 60 * 1000,
                verified: false
            });

            const link = `https://bdwin777.site/api/verify?token=${token}`;
            await sendEmail(to, 'Verify your email for BD win777', verifyTemplate(name || 'Player', link));
            return res.json({ success: true });
        }

        if (action === 'sendBulk') {
            const list = Array.isArray(to) ? to : (to ? [to] : []);
            const recipients = [...new Set(
                list
                    .filter(e => typeof e === 'string' && EMAIL_RE.test(e.trim()))
                    .map(e => e.trim())
            )];

            if (!recipients.length) return res.status(400).json({ error: 'No valid email addresses' });
            if (!subject || !html) return res.status(400).json({ error: 'subject and html are required' });
            if (recipients.length > MAX_BULK) {
                return res.status(400).json({ error: `Max ${MAX_BULK} recipients per request` });
            }

            const { sent, failed } = await sendBulk(recipients, subject, html);
            return res.json({ success: true, sent, failed, total: recipients.length });
        }

        return res.status(400).json({ error: 'Unknown action' });
    } catch (e) {
        console.error('Email API error:', e.message);
        return res.status(500).json({ error: e.message || 'Internal error' });
    }
});

exports.handler = serverless(app);
