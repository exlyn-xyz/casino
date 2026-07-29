// api/resend.js – Vercel Serverless Function
const express = require('express');
const router = express.Router();

// Resend API key ও ডোমেইন (আপনার দেওয়া)
const RESEND_API_KEY = 're_WihWVk46_BDDMu1XVwL5cjZgREhT6HVKb';
const FROM_EMAIL = 'BD win777 <noreply@bdwin777.site>';

// Node 18+ এ fetch built-in, তবুও polyfill দিয়ে নিশ্চিত করছি
const fetch = require('node-fetch');

router.post('/', async (req, res) => {
  try {
    const { action, to, code, purpose, name } = req.body;

    // ভ্যালিডেশন
    if (!to) {
      return res.status(400).json({ error: 'Recipient email (to) is required' });
    }

    if (action === 'sendOtp') {
      if (!code || !purpose) {
        return res.status(400).json({ error: 'code and purpose are required for OTP' });
      }
      const subject = `Your ${purpose} code for BD win777`;
      const html = `
        <p>Your 6‑digit code for <strong>${purpose}</strong> is:</p>
        <h2 style="font-size:32px;letter-spacing:4px;background:#222;color:#ffb100;padding:12px 20px;display:inline-block;border-radius:8px;">${code}</h2>
        <p>This code expires in 10 minutes. If you didn't request this, please ignore this email.</p>
        <p>Thank you,<br/>BD win777 Team</p>
      `;
      await sendResendEmail(to, subject, html);
      return res.json({ success: true, message: 'OTP email sent' });

    } else if (action === 'sendVerification') {
      const subject = 'Verify your email for BD win777';
      const html = `
        <p>Hi ${name || ''},</p>
        <p>Welcome to BD win777! Please click the verification link we sent to your email address.</p>
        <p>If you didn't receive the link, you can request a new one from your profile settings.</p>
        <p>Thank you,<br/>BD win777 Team</p>
      `;
      await sendResendEmail(to, subject, html);
      return res.json({ success: true, message: 'Verification reminder sent' });

    } else {
      return res.status(400).json({ error: 'Invalid action. Use "sendOtp" or "sendVerification"' });
    }

  } catch (error) {
    console.error('❌ API Error:', error.message);
    console.error('Stack:', error.stack);
    // Vercel-এ লগ দেখতে
    return res.status(500).json({
      error: error.message || 'Internal server error',
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

// ----- Resend API কল করার ফাংশন -----
async function sendResendEmail(to, subject, html) {
  const payload = {
    from: FROM_EMAIL,
    to: to,
    subject: subject,
    html: html
  };

  console.log('📧 Sending email to:', to);
  console.log('📝 Subject:', subject);

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${RESEND_API_KEY}`
    },
    body: JSON.stringify(payload)
  });

  const responseText = await response.text();

  if (!response.ok) {
    console.error('❌ Resend response error:', response.status, responseText);
    let errorMsg = `Resend API error (${response.status})`;
    try {
      const errJson = JSON.parse(responseText);
      if (errJson.message) errorMsg = errJson.message;
    } catch (_) { /* ignore */ }
    throw new Error(errorMsg);
  }

  console.log('✅ Email sent successfully to:', to);
  return true;
}

module.exports = router;
