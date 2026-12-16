// ============================================================
//  public/js/login.js — Dedicated player login page
// ============================================================

const firebaseConfig = {
    apiKey: 'AIzaSyBYgC9_4_Sv2Ikqw5I2gKUWYJ-lhAybNRE',
    authDomain: 'kmhiu-2693c.firebaseapp.com',
    projectId: 'kmhiu-2693c',
    storageBucket: 'kmhiu-2693c.firebasestorage.app',
    messagingSenderId: '642375941060',
    appId: '1:642375941060:web:214540d0a9c1e25bbcc291'
};

if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();

const TURNSTILE_SITE_KEY = '0x4AAAAAAEGxx7pqOn165klQ';
let turnstileWidgetId = null;

function showToast(msg, type = 'info') {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast show ' + type;
    clearTimeout(el._hide);
    el._hide = setTimeout(() => el.classList.remove('show'), 3500);
}

function togglePw(id, btn) {
    const input = document.getElementById(id);
    if (!input) return;
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    btn.innerHTML = showing ? '<i class="fa-solid fa-eye"></i>' : '<i class="fa-solid fa-eye-slash"></i>';
}

function renderTurnstile() {
    const container = document.getElementById('turnstile-container');
    if (!container) return;
    if (turnstileWidgetId) { try { turnstile.remove(turnstileWidgetId); } catch (e) {} }
    turnstileWidgetId = turnstile.render(container, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: (token) => { window.turnstileToken = token; },
        'expired-callback': () => { window.turnstileToken = null; },
        'error-callback': () => { window.turnstileToken = null; }
    });
}

async function verifyTurnstile(token) {
    if (!token) { showToast('Please complete the CAPTCHA.', 'error'); return false; }
    try {
        const res = await fetch('/api/verify-captcha', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token })
        });
        const data = await res.json();
        return data.success === true;
    } catch (e) {
        return false;
    }
}

async function doLogin() {
    const email = document.getElementById('authEmail').value.trim();
    const password = document.getElementById('authPassword').value;

    if (!email || !password) {
        showToast('Enter email and password', 'error');
        return;
    }

    const token = window.turnstileToken;
    const ok = await verifyTurnstile(token);
    if (!ok) { showToast('CAPTCHA verification failed', 'error'); return; }

    const btn = document.getElementById('loginBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Signing in…';

    try {
        const cred = await firebase.auth().signInWithEmailAndPassword(email, password);
        const uid = cred.user.uid;

        // Must be a player account (users/{uid} exists)
        const userDoc = await db.collection('users').doc(uid).get();
        if (!userDoc.exists) {
            // Not a player — check if they're a partner
            const affDoc = await db.collection('affiliates').doc(uid).get();
            if (affDoc.exists) {
                showToast('This is a partner account. Please use partners.example.com/login', 'error');
            } else {
                showToast('Account not found. Please register first.', 'error');
            }
            await firebase.auth().signOut();
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i> Login';
            return;
        }

        showToast('Welcome back!', 'success');
        // Redirect to canonical homepage
        window.location.href = '/en';
    } catch (err) {
        showToast(err.message || 'Invalid email or password', 'error');
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i> Login';
    }
}

// If already logged in, redirect
firebase.auth().onAuthStateChanged(async (user) => {
    if (!user) {
        renderTurnstile();
        return;
    }
    // Logged in — check what kind of account
    try {
        const userDoc = await db.collection('users').doc(user.uid).get();
        if (userDoc.exists) {
            window.location.href = '/en';
            return;
        }
        const affDoc = await db.collection('affiliates').doc(user.uid).get();
        if (affDoc.exists) {
            window.location.href = 'https://partners.example.com/dashboard';
            return;
        }
    } catch (e) { /* fall through to form */ }
    renderTurnstile();
});

document.getElementById('authPassword').addEventListener('keydown', e => {
    if (e.key === 'Enter') doLogin();
});

console.log('🔐 Login page loaded');
