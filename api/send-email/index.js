// Example: /api/send-email endpoint
const express = require('express');
const router = express.Router();
const { Resend } = require('resend');
const resend = new Resend('re_KrasF8wn_LAVd6bp6guNkR4f9tLNU4GvH');

router.post('/send-email', async (req, res) => {
    const { to, subject, html, from } = req.body;
    try {
        const { data, error } = await resend.emails.send({
            from: from || 'promo@bdwin777.site',
            to: to,
            subject: subject,
            html: html,
        });
        if (error) {
            res.status(400).json({ success: false, error: error.message });
        } else {
            res.json({ success: true, data });
        }
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

module.exports = router;
