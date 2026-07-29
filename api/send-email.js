// api/send-email.js
export default async function handler(req, res) {
  // Enable CORS for testing (remove '*' in production)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const { to, subject, html } = req.body;

  // ─── HARDCODED API KEY (your key) ────────────────────────────────────
  const API_KEY = 're_UZbw3jSZ_Lt7pfnhcgYRMiVQ1iYxZwA9w';
  // ─────────────────────────────────────────────────────────────────────

  // Ensure sender is verified in Resend
  const FROM = 'no-reply@bdwin777.site';

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${API_KEY}`
      },
      body: JSON.stringify({
        from: FROM,
        to,
        subject,
        html
      })
    });

    const data = await response.json();
    res.status(response.status).json(data);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
