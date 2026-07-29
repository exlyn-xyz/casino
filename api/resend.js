// api/resend.js
const express = require('express');
const router = express.Router();
const fetch = require('node-fetch');

const RESEND_API_KEY = 're_WihWVk46_BDDMu1XVwL5cjZgREhT6HVKb';
const FROM_EMAIL = 'BD win777 <noreply@bdwin777.site>';

router.post('/', async (req, res) => {
  console.log('📨 Request received:', req.body);
  try {
    const { action, to, code, purpose, name } = req.body;

    if (!to) {
      return res.status(400).json({ error: 'Email recipient is required' });
    }

    if (action === 'sendOtp') {
      const subject = `Your ${purpose} code for BD win777`;
      const html = `<p>Your 6-digit code for <strong>${purpose}</strong> is:</p>
                    <h2 style="font-size:32px;letter-spacing:4px;background:#222;color:#ffb100;padding:12px 20px;display:inline-block;border-radius:8px;">${code}</h2>
                    <p>This code expires in 10 minutes. If you didn't request this, please ignore this email.</p>`;
      await sendResendEmail(to, subject, html);
      return res.json({ success: true });

    } else if (action === 'sendVerification') {
      const subject = 'Verify your email for BD win777';
      const html = `<p>Hi ${name || ''},</p>
                    <p>Please check your email for the verification link we sent. If you didn't receive it, you can request a new one from your profile.</p>
                    <p>Thank you,<br/>BD win777 Team</p>`;
      await sendResendEmail(to, subject, html);
      return res.json({ success: true });

    } else {
      return res.status(400).json({ error: 'Invalid action. Use "sendOtp" or "sendVerification"' });
    }

  } catch (error) {
    console.error('❌ Error:', error.message);
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

async function sendResendEmail(to, subject, html) {
  console.log('📧 Sending to:', to);
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${RESEND_API_KEY}`
    },
    body: JSON.stringify({ from: FROM_EMAIL, to, subject, html })
  });

  const text = await response.text();
  if (!response.ok) {
    console.error('❌ Resend error:', response.status, text);
    throw new Error(`Resend API error: ${response.status} - ${text}`);
  }
  console.log('✅ Email sent');
  return true;
}

module.exports = router;
