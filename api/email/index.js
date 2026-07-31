const express = require('express');
const router = express.Router();
const fetch = require('node-fetch');   // ✅ import fetch

const RESEND_API_KEY = 're_KrasF8wn_LAVd6bp6guNkR4f9tLNU4GvH';
const FROM_EMAIL = 'BD win777 <noreply@bdwin777.site>';

router.post('/', async (req, res) => {
    try {
        console.log('📩 Email API hit with body:', req.body);  // for Vercel logs
        const { action, to, code, purpose, name } = req.body;
        if (!to) return res.status(400).json({ error: 'Recipient email is required' });

        if (action === 'sendOtp') {
            if (!code || !purpose) return res.status(400).json({ error: 'code and purpose required' });
            const subject = `Your ${purpose} code for BD win777`;
            const html = `
                <p>Your 6-digit code for <strong>${purpose}</strong> is:</p>
                <h2 style="font-size:32px;letter-spacing:4px;background:#222;color:#ffb100;padding:12px 20px;display:inline-block;border-radius:8px;">${code}</h2>
                <p>This code expires in 10 minutes.</p>
                <p>Thank you,<br/>BD win777 Team</p>
            `;
            await sendResendEmail(to, subject, html);
            return res.json({ success: true, message: 'OTP email sent' });
        } else if (action === 'sendVerification') {
            const subject = 'Verify your email for BD win777';
            const html = `
                <p>Hi ${name || ''},</p>
                <p>Please click the verification link we sent to your email.</p>
                <p>If you didn't receive it, request a new one from your profile.</p>
                <p>Thank you,<br/>BD win777 Team</p>
            `;
            await sendResendEmail(to, subject, html);
            return res.json({ success: true, message: 'Verification email sent' });
        } else {
            return res.status(400).json({ error: 'Invalid action. Use "sendOtp" or "sendVerification"' });
        }
    } catch (error) {
        console.error('❌ Email API Error:', error.message, error.stack);
        return res.status(500).json({ error: error.message || 'Internal server error' });
    }
});

async function sendResendEmail(to, subject, html) {
    console.log('📧 Sending email to:', to);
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

module.exports = router;
