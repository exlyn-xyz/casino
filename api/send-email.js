// api/send-email.js – Vercel Serverless Function
export default async function handler(req, res) {
  // Enable CORS (optional, helpful for testing)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  // Only allow POST requests
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { to, subject, html } = req.body;

  // ─── YOUR RESEND API KEY (hardcoded) ────────────────────────────────
  // For better security, move this to environment variables:
  // process.env.RESEND_API_KEY
  const RESEND_API_KEY = 're_UZbw3jSZ_Lt7pfnhcgYRMiVQ1iYxZwA9w';
  // ─────────────────────────────────────────────────────────────────────

  if (!RESEND_API_KEY) {
    return res.status(500).json({ error: 'RESEND_API_KEY not configured' });
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${RESEND_API_KEY}`
      },
      body: JSON.stringify({
        from: 'no-reply@bdwin777.site',  // Must be verified in Resend
        to,
        subject,
        html
      })
    });

    const data = await response.json();
    res.status(response.status).json(data);
  } catch (error) {
    console.error('Proxy error:', error);
    res.status(500).json({ error: error.message });
  }
}
