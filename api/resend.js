// api/resend.js – Vercel Serverless Function
const express = require('express');
const router = express.Router();

// ===== আপনার Resend API key ও ডোমেইন =====
const RESEND_API_KEY = 're_WihWVk46_BDDMu1XVwL5cjZgREhT6HVKb';
const FROM_EMAIL = 'BD win777 <noreply@bdwin777.site>';

// ===== POST /api/resend =====
router.post('/', async (req, res) => {
    try {
        const { action, to, code, purpose, name } = req.body;

        if (!to) {
            return res.status(400).json({ error: 'Recipient email (to) is required' });
        }

        if (action === 'sendOtp') {
            if (!code || !purpose) {
                return res.status(400).json({ error: 'code and purpose required' });
            }
            const subject = `Your ${purpose} code for BD win777`;
            const html = `
                <p>Your 6‑digit code for <strong>${purpose}</strong> is:</p>
                <h2 style="font-size:32px;letter-spacing:4px;background:#222;color:#ffb100;padding:12px 20px;display:inline-block;border-radius:8px;">${code}</h2>
                <p>This code expires in 10 minutes. If you didn't request this, ignore this email.</p>
                <p>Thank you,<br/>BD win777 Team</p>
            `;
            await sendResendEmail(to, subject, html);
            return res.json({ success: true });

        } else if (action === 'sendVerification') {
            const subject = 'Verify your email for BD win777';
            const html = `
                <p>Hi ${name || ''},</p>
                <p>Welcome to BD win777! Please click the verification link we sent to your email address.</p>
                <p>If you didn't receive the link, you can request a new one from your profile settings.</p>
                <p>Thank you,<br/>BD win777 Team</p>
            `;
            await sendResendEmail(to, subject, html);
            return res.json({ success: true });

        } else {
            return res.status(400).json({ error: 'Invalid action. Use "sendOtp" or "sendVerification"' });
        }

    } catch (error) {
        console.error('❌ API Error:', error.message);
        console.error('Stack:', error.stack);
        return res.status(500).json({
            error: error.message || 'Internal server error'
        });
    }
});

// ===== Resend API কল =====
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
        throw new Error(`Resend error (${response.status}): ${errText}`);
    }
    return true;
}

module.exports = router;
