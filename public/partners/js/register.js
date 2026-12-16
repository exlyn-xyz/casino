// ============================================================
//  public/partners/js/register.js — Partner registration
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
    } catch (e) { return false; }
}

function generatePartnerCode(name) {
    const base = (name || 'AFF').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'AFF';
    return `${base}${String(Date.now()).slice(-4)}`;
}

async function doRegister() {
    const name = document.getElementById('authName').value.trim();
    const email = document.getElementById('authEmail').value.trim();
    const password = document.getElementById('authPassword').value;
    const confirm = document.getElementById('authConfirm').value;
    const phone = document.getElementById('authPhone').value.trim();
    const social = document.getElementById('authSocial').value.trim();
    const promo = document.getElementById('authPromo').value.trim();

    if (!name || !email || !password || password !== confirm) {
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
        // Block if email is already used as a player account
        try {
            const playerCheck = await db.collection('users')
                .where('email', '==', email).limit(1).get();
            if (!playerCheck.empty) {
                showToast('This email is registered as a player account. Please use a different email for your partner account.', 'error');
                btn.disabled = false;
                btn.innerHTML = '<i class="fa-solid fa-handshake"></i> Submit application';
                return;
            }
        } catch (e) { /* rules may block query — ignore */ }

        const cred = await firebase.auth().createUserWithEmailAndPassword(email, password);
        const uid = cred.user.uid;

        // Generate unique referral code with collision check
        let referralCode = null;
        for (let i = 0; i < 5; i++) {
            const candidate = generatePartnerCode(name);
            const existing = await db.collection('affiliates')
                .where('referralCode', '==', candidate).limit(1).get();
            if (existing.empty) { referralCode = candidate; break; }
        }
        if (!referralCode) referralCode = 'AFF' + Date.now().toString(36).toUpperCase();

        await db.collection('affiliates').doc(uid).set({
            uid,
            name,
            email,
            phone,
            social,
            promotionPlan: promo,
            referralCode,
            status: 'pending',
            totalEarnings: 0,
            availableBalance: 0,
            paidOut: 0,
            referredUsers: [],
            commissions: [],
            withdrawals: [],
            createdAt: Date.now(),
            updatedAt: Date.now()
        });

        // Notify admin via audit log
        await db.collection('auditLog').add({
            message: `New partner application: ${name} (${email})`,
            by: email,
            timestamp: Date.now()
        }).catch(() => {});

        showToast('Partner application submitted — pending admin review', 'success');
        setTimeout(() => { window.location.href = '/dashboard'; }, 800);
    } catch (err) {
        let msg = err.message || 'Registration failed';
        if (err.code === 'auth/email-already-in-use') {
            msg = 'This email is already registered. Try logging in at /login or use a different email.';
        }
        showToast(msg, 'error');
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-handshake"></i> Submit application';
    }
}

firebase.auth().onAuthStateChanged(async (user) => {
    if (!user) { renderTurnstile(); return; }
    try {
        const affDoc = await db.collection('affiliates').doc(user.uid).get();
        if (affDoc.exists) { window.location.href = '/dashboard'; return; }
        const userDoc = await db.collection('users').doc(user.uid).get();
        if (userDoc.exists) { window.location.href = 'https://example.com/en'; return; }
    } catch (e) { /* fall through */ }
    renderTurnstile();
});

console.log('🤝 Partner register page loaded');
