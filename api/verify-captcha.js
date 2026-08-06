// api/verify-captcha.js
const express = require('express');
const serverless = require('serverless-http');

const app = express();
app.use(express.json());

const SECRET_KEY = process.env.TURNSTILE_SECRET_KEY;

app.post('*', async (req, res) => {
    try {
        const { token } = req.body;
        if (!token) return res.status(400).json({ success: false, error: 'Missing token' });

        const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ secret: SECRET_KEY, response: token })
        });
        const data = await response.json();
        if (data.success) return res.json({ success: true });
        else return res.status(400).json({ success: false, error: 'Invalid CAPTCHA' });
    } catch (err) {
        console.error('CAPTCHA error:', err);
        return res.status(500).json({ success: false, error: 'Internal error' });
    }
});

exports.handler = serverless(app);
