// ============================================================
//  public/js/register.js — Dedicated player register page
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

const AVATARS = ['🦊', '🐱', '🐶', '🐺', '🦁', '🐯', '🐮', '🐷', '🐸', '🐵', '🦄', '🐲', '🐉', '🎃', '👾', '🤖', '👻', '💀'];
const RESEND_API_URL = '/api/email';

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

function getUrlParam(param) {
    return new URLSearchParams(window.location.search).get(param) || '';
}

function generateReferralCode(name) {
    const base = (name || 'player').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'PLYR';
    return `${base}${String(Date.now()).slice(-4)}`;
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

async function sendVerificationEmail(email, name, uid) {
    try {
        await fetch(RESEND_API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'sendVerification', to: email, name, uid })
        });
        return true;
    } catch (e) {
        return false;
    }
}

async function doRegister() {
    const username = document.getElementById('authUsername').value.trim();
    const email = document.getElementById('authEmail').value.trim();
    const password = document.getElementById('authPassword').value;
    const confirm = document.getElementById('authConfirm').value;
    const currency = document.getElementById('authCurrency').value;
    let referralCode = document.getElementById('authReferralCode').value.trim().toUpperCase();
    if (!referralCode) referralCode = getUrlParam('ref').toUpperCase();

    if (!username || !email || !password || password !== confirm) {
        showToast('Please complete the form correctly', 'error');
        return;
    }
    if (password.length < 6) {
        showToast('Password must be at least 6 characters', 'error');
        return;
    }

    const token = window.turnstileToken;
    const ok = await verifyTurnstile(token);
    if (!ok) { showToast('CAPTCHA verification failed', 'error'); return; }

    const btn = document.getElementById('registerBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Creating account…';

    try {
        // Block if this email is used as a partner account
        try {
            const partnerCheck = await db.collection('affiliates')
                .where('email', '==', email).limit(1).get();
            if (!partnerCheck.empty) {
                showToast('This email is registered as a partner account. Use a different email, or login at partners.example.com', 'error');
                btn.disabled = false;
                btn.innerHTML = '<i class="fa-solid fa-user-plus"></i> Create account';
                return;
            }
        } catch (e) { /* non-fatal: rules may block the query, ignore */ }

        // Load bonus settings from Firestore (respect admin config)
        let welcomeBonus = 200;
        try {
            const settingsDoc = await db.collection('settings').doc('global').get();
            if (settingsDoc.exists) {
                const s = settingsDoc.data();
                if (s.welcomeBonusEnabled === false) welcomeBonus = 0;
                else welcomeBonus = s.welcomeBonusAmount ?? 200;
            }
        } catch (e) { /* fall back to default */ }

        const cred = await firebase.auth().createUserWithEmailAndPassword(email, password);
        const uid = cred.user.uid;
        const av = AVATARS[Math.floor(Math.random() * AVATARS.length)];

        // Lookup referral code — only active affiliates
        let referredBy = null;
        if (referralCode) {
            try {
                const affSnap = await db.collection('affiliates')
                    .where('referralCode', '==', referralCode)
                    .where('status', '==', 'active')
                    .limit(1)
                    .get();
                if (!affSnap.empty) {
                    referredBy = affSnap.docs[0].id;
                }
            } catch (e) {
                console.warn('Referral lookup failed:', e);
            }
        }

        const profile = {
            id: uid, uid, name: username, username, email, currency, avatar: av,
            balance: 100,
            bonusBalance: welcomeBonus,
            hasClaimedWelcomeBonus: welcomeBonus > 0,
            bonusWagered: 0,
            stats: { wagered: 0, won: 0, biggestWin: 0, streak: 0, longestStreak: 0, gamesPlayed: 0 },
            betHistory: [],
            referralCode: generateReferralCode(username),
            referredBy,
            referralBonusAwarded: false,
            phone: '', role: 'user',
            status: { depositFrozen: false, withdrawFrozen: false, banned: false, frozen: false, banReason: '', freezeReason: '' },
            emailVerified: false,
            createdAt: Date.now()
        };
        await db.collection('users').doc(uid).set(profile);
        await sendVerificationEmail(email, username, uid);

        showToast(welcomeBonus > 0
            ? `Account created! You received ${welcomeBonus} ৳ welcome bonus!`
            : 'Account created! Check your email for verification.', 'success');

        setTimeout(() => { window.location.href = '/en'; }, 800);
    } catch (err) {
        showToast(err.message || 'Could not create account', 'error');
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-user-plus"></i> Create account';
    }
}

// If already logged in, redirect
firebase.auth().onAuthStateChanged(async (user) => {
    if (!user) { renderTurnstile(); return; }
    try {
        const userDoc = await db.collection('users').doc(user.uid).get();
        if (userDoc.exists) { window.location.href = '/en'; return; }
        const affDoc = await db.collection('affiliates').doc(user.uid).get();
        if (affDoc.exists) { window.location.href = 'https://partners.example.com/dashboard'; return; }
    } catch (e) { /* fall through */ }
    renderTurnstile();
});

// Prefill referral from URL
const refParam = getUrlParam('ref');
if (refParam) document.getElementById('authReferralCode').value = refParam;

console.log('📝 Register page loaded');
