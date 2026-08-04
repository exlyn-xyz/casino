// public/js/auth.js
// Shared authentication logic – identical to main.js

const firebaseConfig = {
    apiKey: 'AIzaSyBYgC9_4_Sv2Ikqw5I2gKUWYJ-lhAybNRE',
    authDomain: 'kmhiu-2693c.firebaseapp.com',
    projectId: 'kmhiu-2693c',
    storageBucket: 'kmhiu-2693c.firebasestorage.app',
    messagingSenderId: '642375941060',
    appId: '1:642375941060:web:214540d0a9c1e25bbcc291'
};

// Firebase init (idempotent)
if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}
const db = firebase.firestore();

// Helper: show toast messages (copied from main.js)
function showToast(msg, type = 'info') {
    const t = document.getElementById('toast');
    if (!t) {
        // fallback: alert
        alert(msg);
        return;
    }
    t.textContent = msg;
    t.className = `toast show ${type}`;
    clearTimeout(window.toastTimer);
    window.toastTimer = setTimeout(() => { t.className = 'toast'; }, 3000);
}

// Helper: create user document after registration
async function createUserDoc(uid, email, displayName, avatar = '🦄') {
    const userData = {
        uid,
        email,
        name: displayName || email.split('@')[0],
        avatar,
        balance: 0,
        bonusBalance: 0,
        role: 'user',
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        status: { banned: false, frozen: false },
        emailVerified: false,
        referralCode: Math.random().toString(36).substring(2, 8).toUpperCase(),
        referredBy: null
    };
    await db.collection('users').doc(uid).set(userData);
    return userData;
}

// Sign in with email/password
async function signIn(email, password) {
    try {
        const cred = await firebase.auth().signInWithEmailAndPassword(email, password);
        return cred.user;
    } catch (err) {
        throw err;
    }
}

// Register with email/password
async function register(email, password, displayName) {
    try {
        const cred = await firebase.auth().createUserWithEmailAndPassword(email, password);
        const user = cred.user;
        // Optionally update profile
        if (displayName) {
            await user.updateProfile({ displayName });
        }
        // Create Firestore user doc
        await createUserDoc(user.uid, email, displayName);
        return user;
    } catch (err) {
        throw err;
    }
}

// Send email verification
async function sendVerificationEmail() {
    const user = firebase.auth().currentUser;
    if (!user) throw new Error('No user logged in');
    await user.sendEmailVerification();
}

// Sign out
async function signOutUser() {
    await firebase.auth().signOut();
}
