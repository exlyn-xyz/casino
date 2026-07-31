/**
 * /api/chat.js
 * -------------------------------------------------------------------------
 * Serverless proxy to Google's Gemini API for the site's support chat
 * widget. The frontend calls this same-origin endpoint ("/api/chat")
 * instead of calling generativelanguage.googleapis.com directly, so your
 * Gemini API key never has to be embedded in browser JavaScript.
 *
 * WHY THE CHAT WAS BROKEN BEFORE
 * The old frontend code called Gemini directly with:
 *   - model "gemini-pro" — this model name is retired; current models are
 *     "gemini-1.5-flash", "gemini-1.5-pro", or "gemini-2.0-flash".
 *   - a key string starting with "AQ." — real Gemini API keys from
 *     Google AI Studio start with "AIza..."; an "AQ."-prefixed value is a
 *     different kind of token (OAuth) and will not work as an API key.
 * Both of those are fixed here, and the request now happens server-side.
 *
 * SETUP (Vercel)
 * 1. Put this file at /api/chat.js in your project root.
 * 2. Get a real Gemini API key from https://aistudio.google.com/app/apikey
 *    (it will look like "AIzaSy...").
 * 3. In Vercel project settings → Environment Variables, add:
 *      GEMINI_API_KEY = AIzaSy...your real key...
 * 4. Redeploy. The frontend already calls "/api/chat" — nothing else to
 *    configure.
 */

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  const GEMINI_API_KEY = AIzaSyA08UIa8C4v-iWKhXkZDfD5zCbON0_9RNs;
  if (!GEMINI_API_KEY) {
    return res.status(500).json({
      error: 'GEMINI_API_KEY is not configured on the server. Add a real key (starts with "AIza") in your hosting provider\'s environment variables and redeploy.'
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }
  const { message, history } = body || {};
  if (!message || typeof message !== 'string') {
    return res.status(400).json({ error: 'Missing "message" string in request body.' });
  }

  // Keep a short rolling history for context if the frontend sends one;
  // otherwise just answer the single message. Trimmed to last 6 turns to
  // keep the request small.
  const contents = [];
  if (Array.isArray(history)) {
    history.slice(-6).forEach(turn => {
      if (turn && turn.role && turn.text) {
        contents.push({ role: turn.role === 'user' ? 'user' : 'model', parts: [{ text: String(turn.text) }] });
      }
    });
  }
  contents.push({
    role: 'user',
    parts: [{
      text: `You are the friendly support assistant for an online casino site called "BD win777". ` +
            `Answer clearly and concisely (2-4 sentences unless more detail is truly needed). ` +
            `You can explain how deposits/withdrawals, the provably-fair system, referral bonuses, and the available games work. ` +
            `You do not have access to any specific user's account, balance, or transaction data — for account-specific issues, tell the person to use the in-app support contact instead. ` +
            `Message: ${message}`
    }]
  });

  const MODEL = 'gemini-1.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_API_KEY}`;

  try {
    const geminiRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents })
    });
    const data = await geminiRes.json().catch(() => ({}));

    if (!geminiRes.ok) {
      console.error('Gemini API error:', geminiRes.status, data);
      return res.status(geminiRes.status).json({
        error: data?.error?.message || `Gemini API returned HTTP ${geminiRes.status}. Check that GEMINI_API_KEY is a valid Google AI Studio key.`
      });
    }

    const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text
      || "Sorry, I couldn't come up with a response just now — please try rephrasing, or contact support directly.";

    return res.status(200).json({ reply });
  } catch (err) {
    console.error('chat.js handler error:', err);
    return res.status(500).json({ error: 'Could not reach Gemini. ' + (err.message || '') });
  }
}
