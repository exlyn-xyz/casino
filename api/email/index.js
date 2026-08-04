const express = require('express');
const app = express();
app.use(express.json());

const RESEND_API_KEY = 're_KrasF8wn_LAVd6bp6guNkR4f9tLNU4GvH';
const FROM_EMAIL = 'BD win777 <noreply@bdwin777.site>';
const crypto = require('crypto');

// ===== Email Template Helpers =====
function generateOtpEmail(code, purpose) {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Your OTP Code</title>
    </head>
    <body style="margin:0; padding:0; background:#0a0c10; font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
      <table width="100%" cellpadding="0" cellspacing="0" style="background:#0a0c10; padding:20px;">
        <tr>
          <td align="center">
            <table width="100%" max-width="600" cellpadding="0" cellspacing="0" style="max-width:600px; background:#161b22; border-radius:16px; border:1px solid #2a3340; padding:40px 30px;">
              <tr>
                <td align="center">
                  <h1 style="color:#f5a623; font-size:28px; margin:0 0 10px;">BD win777</h1>
                  <p style="color:#7c8798; font-size:14px; margin:0 0 30px;">Your secure gaming platform</p>
                </td>
              </tr>
              <tr>
                <td style="color:#e8ecf1; font-size:16px; text-align:center; padding:0 0 20px;">
                  <p>You requested a 6‑digit code for <strong>${purpose}</strong>.</p>
                  <p style="margin:10px 0 20px;">Enter this code to complete your action:</p>
                </td>
              </tr>
              <tr>
                <td align="center" style="background:#0f1319; border-radius:12px; padding:20px; border:1px solid #2a3340; margin-bottom:20px;">
                  <span style="font-size:40px; font-weight:800; letter-spacing:8px; color:#f5a623; background:#0f1319; display:inline-block; padding:10px 20px;">${code}</span>
                </td>
              </tr>
              <tr>
                <td style="color:#7c8798; font-size:12px; text-align:center; padding-top:20px;">
                  <p>This code expires in 10 minutes.<br>If you didn't request this, please ignore this email.</p>
                  <p style="margin-top:20px; color:#4f5e70;">&copy; 2026 BD win777. All rights reserved.</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;
}

function generateVerificationEmail(name, link) {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Verify Your Email</title>
    </head>
    <body style="margin:0; padding:0; background:#0a0c10; font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
      <table width="100%" cellpadding="0" cellspacing="0" style="background:#0a0c10; padding:20px;">
        <tr>
          <td align="center">
            <table width="100%" max-width="600" cellpadding="0" cellspacing="0" style="max-width:600px; background:#161b22; border-radius:16px; border:1px solid #2a3340; padding:40px 30px;">
              <tr>
                <td align="center">
                  <h1 style="color:#f5a623; font-size:28px; margin:0 0 10px;">BD win777</h1>
                  <p style="color:#7c8798; font-size:14px; margin:0 0 30px;">Welcome to the winning side</p>
                </td>
              </tr>
              <tr>
                <td style="color:#e8ecf1; font-size:16px; text-align:center; padding:0 0 20px;">
                  <p>Hi <strong>${name || 'Player'}</strong>,</p>
                  <p style="margin:10px 0;">Please verify your email address to unlock deposits, withdrawals, and full access.</p>
                </td>
              </tr>
              <tr>
                <td align="center" style="padding:10px 0 20px;">
                  <a href="${link}" style="display:inline-block; background:#f5a623; color:#0a0c10; padding:14px 40px; border-radius:8px; font-weight:700; font-size:16px; text-decoration:none; box-shadow:0 4px 15px rgba(245,166,35,0.4);">Verify Email</a>
                </td>
              </tr>
              <tr>
                <td style="color:#7c8798; font-size:13px; text-align:center; padding:10px 0;">
                  <p>Or copy and paste this link into your browser:</p>
                  <p style="word-break:break-all; background:#0f1319; padding:10px; border-radius:8px; border:1px solid #2a3340; color:#7c8798; font-size:12px;">${link}</p>
                </td>
              </tr>
              <tr>
                <td style="color:#7c8798; font-size:12px; text-align:center; padding-top:20px;">
                  <p>This link expires in 24 hours.<br>If you didn't create an account, please ignore this email.</p>
                  <p style="margin-top:20px; color:#4f5e70;">&copy; 2026 BD win777. All rights reserved.</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;
}

// ===== API Handlers =====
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
      // Generate token and store in Firestore (Admin SDK used)
      const token = crypto.randomBytes(32).toString('hex');
      const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
      // This assumes you have Firebase Admin SDK initialized and `db` available
      // If you haven't set up Admin SDK, skip storing the token – but you need it for verification.
      // We'll store it; ensure you have firebase-admin installed and env variable set.
      await db.collection('emailVerifications').doc(token).set({
        uid,
        email: to,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        expiresAt,
        verified: false
      });

      const verificationLink = `https://bdwin777.site/api/verify?token=${token}`;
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

// ===== Resend Sender =====
async function sendResendEmail(to, subject, html) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${RESEND_API_KEY}`
    },
    body: JSON.stringify({
      from: FROM_EMAIL,
      to,
      subject,
      html
    })
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Resend error (${response.status}): ${text}`);
  }
  return true;
}

// ===== Firebase Admin SDK Init (if not already) =====
// Make sure you have FIREBASE_SERVICE_ACCOUNT env variable set.
const admin = require('firebase-admin');
if (!admin.apps.length) {
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: 'kmhiu-2693c' // your project ID
  });
}
const db = admin.firestore();

module.exports = app;
