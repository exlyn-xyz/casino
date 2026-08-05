const express = require('express');
const app = express();
app.use(express.json());

// The secret key from Cloudflare (store in environment variable)
const SECRET_KEY = process.env.TURNSTILE_SECRET_KEY;

app.post('*', async (req, res) => {
  try {
    const { token } = req.body;
    if (!token) {
      return res.status(400).json({ success: false, error: 'Missing token' });
    }

    // Verify with Cloudflare
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: SECRET_KEY,
        response: token,
      }),
    });

    const data = await response.json();
    // data.success is boolean; also check data['error-codes'] if needed
    if (data.success) {
      return res.json({ success: true });
    } else {
      console.warn('Turnstile verification failed:', data['error-codes']);
      return res.status(400).json({ success: false, error: 'Invalid CAPTCHA' });
    }
  } catch (err) {
    console.error('CAPTCHA verification error:', err.message);
    return res.status(500).json({ success: false, error: 'Internal error' });
  }
});

module.exports = app;
