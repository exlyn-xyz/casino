// api/verify.js
const admin = require('firebase-admin');

// Initialize Firebase Admin SDK
if (!admin.apps.length) {
    try {
        const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount),
            projectId: 'kmhiu-2693c'
        });
    } catch (err) {
        console.error('Firebase Admin init error:', err);
    }
}
const db = admin.firestore();

exports.handler = async (event, context) => {
    // Only allow GET requests
    if (event.httpMethod !== 'GET') {
        return {
            statusCode: 405,
            body: 'Method Not Allowed'
        };
    }

    try {
        const { token } = event.queryStringParameters || {};
        if (!token) {
            return {
                statusCode: 400,
                body: 'Missing verification token'
            };
        }

        // Check token in Firestore
        const tokenDoc = await db.collection('emailVerifications').doc(token).get();
        if (!tokenDoc.exists) {
            return {
                statusCode: 400,
                body: 'Invalid verification token'
            };
        }
        const data = tokenDoc.data();
        if (data.verified) {
            return {
                statusCode: 400,
                body: 'This email has already been verified'
            };
        }
        if (Date.now() > data.expiresAt) {
            return {
                statusCode: 400,
                body: 'Verification link has expired'
            };
        }

        // Mark token as used
        await tokenDoc.ref.update({ verified: true });

        // Update user's Firestore document – set emailVerified: true
        const userRef = db.collection('users').doc(data.uid);
        await userRef.update({ emailVerified: true });

        // Update Firebase Auth emailVerified flag
        await admin.auth().updateUser(data.uid, { emailVerified: true });

        // Return success HTML page
        return {
            statusCode: 200,
            headers: {
                'Content-Type': 'text/html'
            },
            body: `
                <!DOCTYPE html>
                <html lang="en">
                <head>
                    <meta charset="UTF-8">
                    <meta name="viewport" content="width=device-width, initial-scale=1.0">
                    <title>Email Verified - BD win777</title>
                    <style>
                        body { background: #0a0c10; color: #e8ecf1; font-family: 'Segoe UI', sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; }
                        .card { background: #161b22; border: 1px solid #2a3340; border-radius: 16px; padding: 40px; max-width: 500px; text-align: center; }
                        h1 { color: #f5a623; }
                        .btn { display: inline-block; padding: 12px 24px; background: #f5a623; color: #111; text-decoration: none; border-radius: 8px; font-weight: 700; }
                        .btn:hover { background: #e09900; }
                    </style>
                </head>
                <body>
                    <div class="card">
                        <h1>✅ Email Verified!</h1>
                        <p>Your email has been successfully verified. You can now deposit and withdraw.</p>
                        <a href="/" class="btn">Go to Home</a>
                    </div>
                </body>
                </html>
            `
        };
    } catch (error) {
        console.error('Verification error:', error);
        return {
            statusCode: 500,
            body: 'Verification failed. Please contact support.'
        };
    }
};
