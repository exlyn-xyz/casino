const express = require('express');
const router = express.Router();

// আপনার Resend API key ও ডোমেইন
const RESEND_API_KEY = 're_WihWVk46_BDDMu1XVwL5cjZgREhT6HVKb';
const FROM_EMAIL = 'BD win777 <noreply@bdwin777.site>';  // আপনার যাচাইকৃত ডোমেইন

router.post('/', async (req, res) => {
  try {
    const { action, to, code, purpose, name } = req.body;

    if (action === 'sendOtp') {
      // OTP ইমেইল
      const subject = `Your ${purpose} code for BD win777`;
      const html = `<p>Your 6‑digit code for <strong>${purpose}</strong> is:</p>
                    <h2 style="font-size:32px;letter-spacing:4px;background:#222;color:#ffb100;padding:12px 20px;display:inline-block;border-radius:8px;">${code}</h2>
                    <p>This code expires in 10 minutes. If you didn't request this, please ignore this email.</p>`;
      await sendResendEmail(to, subject, html);
      return res.json({ success: true });

    } else if (action === 'sendVerification') {
      // ভেরিফিকেশন রিমাইন্ডার (Firebase নিজে ইমেইল পাঠায়, তাই এটা শুধু একটি নোটিফিকেশন)
      const subject = 'Verify your email for BD win777';
      const html = `<p>Hi ${name || ''},</p>
                    <p>Please click the verification link we sent to your email. If you didn't receive it, you can request a new one from your profile.</p>
                    <p>Thank you,<br/>BD win777 Team</p>`;
      await sendResendEmail(to, subject, html);
      return res.json({ success: true });
    }

    return res.status(400).json({ error: 'Invalid action' });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: error.message });
  }
});

async function sendResendEmail(to, subject, html) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${RESEND_API_KEY}`
    },
    body: JSON.stringify({
      from: FROM_EMAIL,
      to: to,
      subject: subject,
      html: html
    })
  });
  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Resend error: ${errText}`);
  }
}

module.exports = router;
