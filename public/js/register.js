// ============================================================
//  public/js/register.js — player signup (dedicated page)
//
//  RULES ENFORCED HERE:
//    • NO welcome/signup bonus — bonusBalance starts at 0
//    • NO player referral code is generated or stored
//    • Referral code accepted ONLY at signup, ONLY from an
//      active affiliate. Invalid code = silently ignored.
//    • A player email and a partner email CAN be the same.
//      If the Gmail is already a Firebase Auth user (e.g. as a
//      partner), we sign in with the same credentials and
//      activate the player profile on that UID.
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

// Resolve referral code → active affiliate UID, or null.
// Active affiliates ONLY. Anything else returns null and signup
// proceeds silently.
async function resolveAffiliate(rawCode) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) return null;

    try {
        const promo = await db.collection('promoCodes').doc(code).get();
        if (promo.exists && promo.data().active === true && promo.data().affiliateUid) {
            return { uid: promo.data().affiliateUid, code };
        }

        const snap = await db.collection('affiliates')
            .where('referralCode', '==', code)
            .where('status', '==', 'active')
            .limit(1)
            .get();

        if (!snap.empty) return { uid: snap.docs[0].id, code };
    } catch (e) {
        console.warn('Referral lookup skipped:', e.message);
    }

    return null;
}
// Write the player profile. Used for both:
//   - normal new signups (referralCode = whatever the user typed)
//   - partner-account → player activation (referralCode = null)
async function createPlayerProfile(uid, email, username, currency, referralCode) {
    const av = AVATARS[Math.floor(Math.random() * AVATARS.length)];
    const referral = referralCode ? await resolveAffiliate(referralCode) : null;

    const profile = {
        id: uid,
        uid,
        name: username,
        username,
        email,
        currency,
        avatar: av,

        // No signup bonus. Bonus funds arrive only server-side
        // when a qualifying deposit is approved.
        balance: 100,
        bonusBalance: 0,
        bonusWagered: 0,
        depositBonusClaimed: false,

        stats: { wagered: 0, won: 0, biggestWin: 0, streak: 0, longestStreak: 0, gamesPlayed: 0 },
        betHistory: [],

        // Referral attached once, at creation. Never editable after.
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
    const affiliateCode = (
    sessionStorage.getItem('affiliateReferralCode') || ''
).trim().toUpperCase();

if (affiliateCode) {
    try {
        const signedInUser = firebase.auth().currentUser;

        if (signedInUser) {
            const token = await signedInUser.getIdToken();

            const response = await fetch('/api/affiliate-portal', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + token
                },
                body: JSON.stringify({
                    action: 'attributeSignup',
                    code: affiliateCode
                })
            });

            const result = await response.json().catch(() => ({}));

            if (!response.ok || result.success === false) {
                console.warn(
                    'Referral attribution was not recorded:',
                    result.error || response.status
                );
            }
        }
    } catch (error) {
        // Referral tracking should not prevent the player from registering.
        console.error('Could not attribute affiliate signup:', error);
    }
}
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
        // ============================================================
        //  Attempt to create the Firebase Auth user.
        //  If the email is already used (e.g. a partner account),
        //  try signing in with the submitted password to verify
        //  ownership, then handle the existing account.
        // ============================================================
        let cred;
        try {
            cred = await firebase.auth().createUserWithEmailAndPassword(email, password);
        } catch (err) {
            if (err.code !== 'auth/email-already-in-use') throw err;

            // Email is already a Firebase Auth user — try to sign in
            let signed;
            try {
                signed = await firebase.auth().signInWithEmailAndPassword(email, password);
            } catch (signErr) {
                showToast('This email is already registered. Please log in instead, or use a different email.', 'error');
                btn.disabled = false;
                btn.innerHTML = '<i class="fa-solid fa-user-plus"></i> Create account';
                return;
            }

            const uid = signed.user.uid;
            const [userDoc, affDoc] = await Promise.all([
                db.collection('users').doc(uid).get(),
                db.collection('affiliates').doc(uid).get()
            ]);

            if (userDoc.exists) {
                // Already a player account
                showToast('You already have a player account. Redirecting…', 'success');
                setTimeout(() => { window.location.href = HOME_URL; }, 700);
                return;
            }

            if (affDoc.exists) {
                // Partner account exists with this Gmail → activate player
                // profile on the SAME uid. No referral attribution on this
                // path (a partner shouldn't be attributed to another affiliate).
                await createPlayerProfile(uid, email, username, currency, null);
                showToast('Player access activated on your partner account! Redirecting…', 'success');
                setTimeout(() => { window.location.href = HOME_URL; }, 800);
                return;
            }

            // Firebase Auth user exists but neither users nor affiliates doc —
            // orphan auth account. Ask them to log in or use another email.
            showToast('This email is already in use. Please log in instead.', 'error');
            await firebase.auth().signOut();
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-user-plus"></i> Create account';
            return;
        }

        // ============================================================
        //  Brand-new signup path
        // ============================================================
        const uid = cred.user.uid;
        await createPlayerProfile(uid, email, username, currency, enteredCode);

        showToast('Account created! Check your email for the verification link.', 'success');
        setTimeout(() => { window.location.href = HOME_URL; }, 800);

    } catch (err) {
        showToast(err.message || 'Could not create account', 'error');
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-user-plus"></i> Create account';
    }
}

// Already signed in → bounce to home (partner-only accounts get
// auto-activated from login.js, not from here — signup only handles
// the explicit "create player profile" moment).
firebase.auth().onAuthStateChanged(async (user) => {
    if (!user) { renderTurnstile(); return; }
    try {
        const userDoc = await db.collection('users').doc(user.uid).get();
        if (userDoc.exists) { window.location.href = HOME_URL; return; }
        // Partner-only signed in → let them stay on the register form
        // so they can complete the "activate as player" flow above.
    } catch (e) { /* fall through to form */ }
    renderTurnstile();
});

async function trackAffiliateLanding() {
    const code = getUrlParam('ref').trim().toUpperCase();
    if (!code) return;

    let visitorId = localStorage.getItem('affiliateVisitorId');
    if (!visitorId) {
        visitorId = crypto.randomUUID
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        localStorage.setItem('affiliateVisitorId', visitorId);
    }

    fetch('/api/affiliate-portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            action: 'trackClick',
            code,
            visitorId,
            campaignId: getUrlParam('campaign')
        })
    }).catch(() => {});
}


// Prefill referral from URL (?ref=CODE)
const refParam = getUrlParam('ref');
if (refParam) {
    const field = document.getElementById('authReferralCode');
    if (field) field.value = refParam.toUpperCase();
}

console.log('📝 Register page loaded (no welcome bonus, affiliate-only referral, dual-role allowed)');

trackAffiliateLanding();
