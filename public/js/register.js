// ============================================================
//  public/js/register.js — player signup (dedicated page)
//
//  RULES ENFORCED HERE:
//    • NO welcome/signup bonus — bonusBalance starts at 0
//    • NO player referral code is generated or stored
//    • Referral code accepted ONLY at signup, ONLY from an
//      active affiliate. Invalid code = silently ignored.
//    • Anyone is free to register with a bad/empty code.
//
//  DO NOT load user.js or main.js on this page — duplicate
//  top-level `const db` / `const AVATARS` will crash both scripts.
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

const AVATARS = ['🦊','🐱','🐶','🐺','🦁','🐯','🐮','🐷','🐸','🐵','🦄','🐲','🐉','🎃','👾','🤖','👻','💀'];
const RESEND_API_URL = '/api/email';
const HOME_URL = '/en';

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

// Resolve a referral code → active affiliate UID, or null.
// ONLY affiliates are accepted. Anything else (unknown code,
// inactive affiliate, garbage) returns null and signup proceeds
// without any error message — per requirement #3.
async function resolveAffiliate(rawCode) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) return null;

    try {
        const snap = await db.collection('affiliates')
            .where('referralCode', '==', code)
            .where('status', '==', 'active')
            .limit(1)
            .get();

        if (!snap.empty) return { uid: snap.docs[0].id, code };
    } catch (e) {
        // Rules may deny the query — treat as "no referral", never block signup
        console.warn('Referral lookup skipped:', e.message);
    }
    return null;
}

async function doRegister() {
    const username = document.getElementById('authUsername').value.trim();
    const email    = document.getElementById('authEmail').value.trim();
    const password = document.getElementById('authPassword').value;
    const confirm  = document.getElementById('authConfirm').value;
    const currency = document.getElementById('authCurrency').value;

    let enteredCode = document.getElementById('authReferralCode')?.value.trim().toUpperCase() || '';
    if (!enteredCode) enteredCode = getUrlParam('ref').toUpperCase();

    if (!username || !email || !password || password !== confirm) {
        showToast('Please complete the form correctly', 'error'); return;
    }
    if (password.length < 6) {
        showToast('Password must be at least 6 characters', 'error'); return;
    }

    const ok = await verifyTurnstile(window.turnstileToken);
    if (!ok) { showToast('CAPTCHA verification failed', 'error'); return; }

    const btn = document.getElementById('registerBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Creating account...';

    try {
        // Partner emails can't be used as player accounts
        try {
            const partnerCheck = await db.collection('affiliates')
                .where('email', '==', email).limit(1).get();
            if (!partnerCheck.empty) {
                showToast('This email is registered as a partner account. Use a different email.', 'error');
                btn.disabled = false;
                btn.innerHTML = '<i class="fa-solid fa-user-plus"></i> Create account';
                return;
            }
        } catch (e) { /* rules may block the query — non-fatal */ }

        const cred = await firebase.auth().createUserWithEmailAndPassword(email, password);
        const uid  = cred.user.uid;
        const av   = AVATARS[Math.floor(Math.random() * AVATARS.length)];

        // Silent lookup — bad code simply returns null
        const referral = enteredCode ? await resolveAffiliate(enteredCode) : null;

        const profile = {
            id: uid,
            uid,
            name: username,
            username,
            email,
            currency,
            avatar: av,

            // No signup bonus of any kind. Bonus funds only arrive
            // server-side when a qualifying deposit is approved.
            balance: 0,
            bonusBalance: 0,
            bonusWagered: 0,
            depositBonusClaimed: false,

            stats: { wagered: 0, won: 0, biggestWin: 0, streak: 0, longestStreak: 0, gamesPlayed: 0 },
            betHistory: [],

            // Referral — set once, at creation. Not editable afterwards.
            referredBy: referral ? referral.uid : null,
            referredByCode: referral ? referral.code : null,
            referralBonusAwarded: false,

            phone: '',
            role: 'user',
            status: {
                depositFrozen: false, withdrawFrozen: false,
                banned: false, frozen: false,
                banReason: '', freezeReason: ''
            },
            emailVerified: false,
            createdAt: Date.now()
        };

        await db.collection('users').doc(uid).set(profile);
        await sendVerificationEmail(email, username, uid);

        showToast('Account created! Check your email for the verification link.', 'success');
        setTimeout(() => { window.location.href = HOME_URL; }, 800);

    } catch (err) {
        showToast(err.message || 'Could not create account', 'error');
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-user-plus"></i> Create account';
    }
}

// Already signed in → bounce to home
firebase.auth().onAuthStateChanged(async (user) => {
    if (!user) { renderTurnstile(); return; }
    try {
        const userDoc = await db.collection('users').doc(user.uid).get();
        if (userDoc.exists) { window.location.href = HOME_URL; return; }
    } catch (e) { /* fall through to form */ }
    renderTurnstile();
});

// Prefill referral from URL (?ref=CODE) — still optional, still editable
const refParam = getUrlParam('ref');
if (refParam) {
    const field = document.getElementById('authReferralCode');
    if (field) field.value = refParam.toUpperCase();
}

console.log('📝 Register page loaded (no welcome bonus, affiliate-only referral)');
