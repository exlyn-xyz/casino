const express = require('express');
const serverless = require('serverless-http');

const app = express();
app.use(express.json());

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'AIzaSyA08UIa8C4v-iWKhXkZDfD5zCbON0_9RNs';
const GEMINI_API_URL = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${GEMINI_API_KEY}`;

app.post('*', async (req, res) => {
    try {
        const { message } = req.body;
        if (!message) {
            return res.status(400).json({ error: 'Message is required' });
        }

        const response = await fetch(GEMINI_API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ parts: [{ text: `You are BD win777 support assistant. Keep responses helpful, concise, and friendly. Answer: ${message}` }] }]
            })
        });

        if (!response.ok) {
            const text = await response.text();
            throw new Error(`Gemini error (${response.status}): ${text}`);
        }

        const data = await response.json();
        const reply = data.candidates?.[0]?.content?.parts?.[0]?.text || "I'm sorry, I couldn't process that.";
        return res.json({ reply });
    } catch (error) {
        console.error('Chat API error:', error.message);
        return res.status(500).json({ error: error.message || 'Internal server error' });
    }
});

// ✅ This is the critical export for Netlify
exports.handler = serverless(app);
