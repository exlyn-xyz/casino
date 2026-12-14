// ============================================================
//                     public/js/user.js 
// ============================================================

// ===== GLOBALS =====
const MIN_BET = 20;
const STORE_KEY = 'bdwin777_state';
const CHAT_API_URL = '/api/chat';
const RESEND_API_URL = '/api/email';

// ===== TURNSTILE =====
const TURNSTILE_SITE_KEY = '0x4AAAAAAEGxx7pqOn165klQ'; 
let turnstileWidgetId = null;

let currentUser = null;
let currentProfile = () => null;
let firebaseReady = false;
let db = null;
let state = { games: [], myRequests: [], adminSettings: { minBet: MIN_BET, allowDeposits: true, allowWithdraws: true } };
let activeBalance = 'main';
let bonusSettings = { welcomeBonusEnabled: true, welcomeBonusAmount: 200, wageringRequirement: 3 };
let rateLimit = { lastAction: 0, minInterval: 300 };

// Active Firestore listeners — cleared on every auth change
let profileUnsubscribe = null;
let notificationsUnsubscribe = null;

// Payment methods — editable from admin (settings/paymentMethods)
// Defaults act as fallback if Firestore hasn't loaded yet
const DEFAULT_PAYMENT_METHODS = {
    bkash:  { name: 'Bkash',  number: '01611684309', enabled: true },
    nagad:  { name: 'Nagad',  number: '01859421049', enabled: true },
    rocket: { name: 'Rocket', number: '01726533579', enabled: true }
};
let paymentMethods = { ...DEFAULT_PAYMENT_METHODS };

// Maintenance mode state
let maintenanceState = { enabled: false, message: '' };

const AVATARS = ['🦊', '🐱', '🐶', '🐺', '🦁', '🐯', '🐮', '🐷', '🐸', '🐵', '🦄', '🐲', '🐉', '🎃', '👾', '🤖', '👻', '💀'];

function fmt(n) { return Number(n).toFixed(2); }

function checkRateLimit() { const now = Date.now(); if (now - rateLimit.lastAction < rateLimit.minInterval) { showToast('Please wait a moment.', 'error'); return false; } rateLimit.lastAction = now; return true; }

function showToast(msg, type = 'info') { const el = document.getElementById('toast'); if (!el) return; el.textContent = msg; el.className = 'toast show ' + type; clearTimeout(el._hide); el._hide = setTimeout(() => el.classList.remove('show'), 3500); }

// ===== FIREBASE INIT =====
function initFirebase() {
    try {
        const firebaseConfig = {
            apiKey: 'AIzaSyBYgC9_4_Sv2Ikqw5I2gKUWYJ-lhAybNRE',
            authDomain: 'kmhiu-2693c.firebaseapp.com',
            projectId: 'kmhiu-2693c',
            storageBucket: 'kmhiu-2693c.firebasestorage.app',
            messagingSenderId: '642375941060',
            appId: '1:642375941060:web:214540d0a9c1e25bbcc291'
        };
        if (!firebase.apps.length) {
            firebase.initializeApp(firebaseConfig);
        }
        db = firebase.firestore();
        firebaseReady = true;
        console.log('🔥 Firebase ready');

        firebase.auth().onAuthStateChanged(user => {
            currentUser = user;

            // Tear down previous listeners so old user's data can't leak through
            if (profileUnsubscribe) { try { profileUnsubscribe(); } catch (e) {} profileUnsubscribe = null; }
            if (notificationsUnsubscribe) { try { notificationsUnsubscribe(); } catch (e) {} notificationsUnsubscribe = null; }

            if (user) {
                destroyTurnstile();

                // Profile — live updates
                profileUnsubscribe = db.collection('users').doc(user.uid).onSnapshot(snap => {
                    if (snap.exists) {
                        const data = snap.data();
                        currentProfile = () => data;
                        refreshHeader();
                        renderLobby();
                        renderSettingsModal();
                        updateBonusUI();
                        loadMyRequests();
                        applyMaintenance();
                    }
                });

                // Notifications — live updates so broadcasts land instantly
                notificationsUnsubscribe = db.collection('notifications')
                    .where('uid', '==', user.uid)
                    .onSnapshot(snap => {
                        userNotifications = snap.docs
                            .map(d => ({ id: d.id, ...d.data() }))
                            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
                        renderNotifications();
                        updateNotifBadge();
                    }, err => console.warn('Notifications listener:', err));
            } else {
                userNotifications = [];
                renderNotifications();
                updateNotifBadge();
                currentProfile = () => null;
                refreshHeader();
                renderLobby();
                applyMaintenance();
            }
        });
    } catch (e) {
        console.warn('Firebase init error:', e);
        showToast('Could not connect to Firebase. Please refresh.', 'error');
    }
}

// ===== TURNSTILE HELPERS =====
function destroyTurnstile() {
    if (turnstileWidgetId) {
        try { turnstile.remove(turnstileWidgetId); } catch(e) {}
        turnstileWidgetId = null;
    }
    const container = document.getElementById('turnstile-container');
    if (container) container.innerHTML = '';
    window.turnstileToken = null;
}

function renderTurnstile() {
    const container = document.getElementById('turnstile-container');
    if (!container) return;
    destroyTurnstile();
    turnstileWidgetId = turnstile.render(container, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: function(token) { window.turnstileToken = token; },
        'expired-callback': function() { window.turnstileToken = null; },
        'error-callback': function() { window.turnstileToken = null; }
    });
}

async function verifyTurnstile(token) {
    if (!token) {
        showToast('Please complete the CAPTCHA.', 'error');
        return false;
    }
    try {
        const res = await fetch('/api/verify-captcha', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token })
        });
        const data = await res.json();
        if (!data.success) {
            showToast('CAPTCHA verification failed. Please try again.', 'error');
            return false;
        }
        return true;
    } catch (e) {
        showToast('Could not verify CAPTCHA. Please try again.', 'error');
        return false;
    }
}

// ===== AUTH =====
function setAuthMode(mode) {
    state.authMode = mode;
    renderAuthForm();
    document.getElementById('authHeadTitle').textContent = mode === 'register' ? 'Create your account' : 'Welcome back';
    document.getElementById('authHeadSub').textContent = mode === 'register' ?
        'Takes less than a minute — you can start playing right away.' :
        'Log in to keep playing, or create a new account below.';
}

function generateReferralCode(name) {
    const base = (name || 'player').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'PLYR';
    return `${base}${String(Date.now()).slice(-4)}`;
}

function togglePwVisibility(id, btn) {
    const input = document.getElementById(id);
    if (!input) return;
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    btn.innerHTML = showing ? '<i class="fa-solid fa-eye"></i>' : '<i class="fa-solid fa-eye-slash"></i>';
}

function getUrlParam(param) {
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get(param) || '';
}

function renderAuthForm() {
    const el = document.getElementById('authForm');
    if (!el) return;
    const isRegister = state.authMode === 'register';
    const loginBtn = document.getElementById('authModeLoginBtn');
    const registerBtn = document.getElementById('authModeRegisterBtn');
    if (loginBtn) loginBtn.classList.toggle('active', !isRegister);
    if (registerBtn) registerBtn.classList.toggle('active', isRegister);

    destroyTurnstile();

    const refFromUrl = getUrlParam('ref');

    el.innerHTML = `
        <div class="authGrid">
            ${isRegister ? `<div class="authField"><label>Username</label><div class="inputWrap"><i class="fld-icon fa-solid fa-user"></i><input id="authUsername" placeholder="Choose a username"></div></div>` : ''}
            <div class="authField"><label>Email</label><div class="inputWrap"><i class="fld-icon fa-solid fa-envelope"></i><input id="authEmail" type="email" placeholder="Email address"></div></div>
            <div class="authField"><label>Password</label><div class="inputWrap"><i class="fld-icon fa-solid fa-lock"></i><input id="authPassword" type="password" placeholder="Password (6+ characters)"><button type="button" class="togglePw" onclick="togglePwVisibility('authPassword', this)"><i class="fa-solid fa-eye"></i></button></div></div>
            ${isRegister ? `<div class="authField"><label>Currency</label><div class="inputWrap"><select id="authCurrency"><option value="BDT">BDT</option><option value="USD">USD</option><option value="EUR">EUR</option></select></div></div>` : ''}
            ${isRegister ? `<div class="authField"><label>Referral code (optional)</label><div class="inputWrap"><i class="fld-icon fa-solid fa-gift"></i><input id="authReferralCode" placeholder="Friend's referral code" value="${refFromUrl}"></div></div>` : ''}
            ${isRegister ? `<div class="authField"><label>Confirm password</label><div class="inputWrap"><i class="fld-icon fa-solid fa-lock"></i><input id="authConfirm" type="password" placeholder="Confirm password"><button type="button" class="togglePw" onclick="togglePwVisibility('authConfirm', this)"><i class="fa-solid fa-eye"></i></button></div></div>` : ''}
        </div>
        <button class="authSubmitBtn" onclick="${isRegister ? 'registerAccount()' : 'loginAccount()'}">${isRegister ? '<i class="fa-solid fa-user-plus"></i> Create account' : '<i class="fa-solid fa-right-to-bracket"></i> Login'}</button>
        <div class="authFootNote">${isRegister ? 'By creating an account you agree to play responsibly. We\'ll email you a verification link right after signup.' : 'Forgot your password? Contact support from the Deposit/Withdraw screen note.'}</div>
    `;

    renderTurnstile();
}

// ---- REGISTER ----
async function registerAccount() {
    if (!checkRateLimit()) return;
    const username = document.getElementById('authUsername')?.value.trim() || '';
    const email = document.getElementById('authEmail')?.value.trim() || '';
    const currency = document.getElementById('authCurrency')?.value || 'BDT';
    const password = document.getElementById('authPassword').value;
    const confirm = document.getElementById('authConfirm')?.value || '';
    
    let referralCode = document.getElementById('authReferralCode')?.value.trim().toUpperCase() || '';
    if (!referralCode) {
        referralCode = getUrlParam('ref').toUpperCase();
    }

    if (!username || !email || !password || password !== confirm) { showToast('Please complete the form correctly.', 'error'); return; }
    if (password.length < 6) { showToast('Password must be at least 6 characters.', 'error'); return; }
    if (!firebaseReady) { showToast('Still initialising... Please wait a moment.', 'error'); return; }

    const token = window.turnstileToken;
    const ok = await verifyTurnstile(token);
    if (!ok) return;

    try {
        const cred = await firebase.auth().createUserWithEmailAndPassword(email, password);
        const uid = cred.user.uid;
        const av = AVATARS[Math.floor(Math.random() * AVATARS.length)];
        let referredBy = null;
        let referredByCode = null;
        let promoDocRef = null;

        if (referralCode) {
            console.log('🔍 Looking up promo code:', referralCode);
            try {
                // Try new promo codes collection first
                const promoSnap = await db.collection('promoCodes').doc(referralCode).get();
                if (promoSnap.exists && promoSnap.data().active !== false) {
                    // Verify the affiliate is actually active
                    const affUid = promoSnap.data().affiliateUid;
                    const affSnap = await db.collection('affiliates').doc(affUid).get();
                    if (affSnap.exists && affSnap.data().status === 'active') {
                        referredBy = affUid;
                        referredByCode = referralCode;
                        promoDocRef = promoSnap.ref;
                        console.log('✅ Promo code valid → affiliate', affUid);
                    } else {
                        console.warn('⚠️ Promo code belongs to inactive affiliate');
                    }
                } else {
                    // Fallback to legacy lookup on affiliates collection
                    const affSnap = await db.collection('affiliates')
                        .where('referralCode', '==', referralCode)
                        .where('status', '==', 'active')
                        .limit(1)
                        .get();
                    if (!affSnap.empty) {
                        referredBy = affSnap.docs[0].id;
                        referredByCode = referralCode;
                        promoDocRef = db.collection('promoCodes').doc(referralCode);
                        console.log('✅ Legacy lookup → affiliate', referredBy);
                    } else {
                        console.warn('❌ No active affiliate found for code:', referralCode);
                    }
                }

                // Prevent self-referral (user signing up with their own affiliate code)
                if (referredBy === uid) {
                    console.warn('⚠️ Self-referral blocked');
                    referredBy = null;
                    referredByCode = null;
                    promoDocRef = null;
                }
            } catch (e) {
                console.warn('Error checking referral:', e);
            }
        }

        let welcomeBonus = 0;
        if (bonusSettings.welcomeBonusEnabled) {
            welcomeBonus = bonusSettings.welcomeBonusAmount;
        }
        const profile = {
            id: uid, uid, name: username, username, email, currency, avatar: av,
            balance: 100, bonusBalance: welcomeBonus, hasClaimedWelcomeBonus: true, bonusWagered: 0,
            stats: { wagered: 0, won: 0, biggestWin: 0, streak: 0, longestStreak: 0, gamesPlayed: 0 },
            betHistory: [],
            referralCode: generateReferralCode(username),
            referredBy: referredBy,
            referredByCode: referredByCode,
            referralBonusAwarded: false, phone: '', role: 'user',
            status: { depositFrozen: false, withdrawFrozen: false, banned: false, frozen: false, banReason: '', freezeReason: '' },
            emailVerified: false, createdAt: Date.now()
        };
        await db.collection('users').doc(uid).set(profile);

        // Track signup on the promo code
        if (promoDocRef) {
            try {
                await promoDocRef.update({
                    signups: firebase.firestore.FieldValue.increment(1)
                });
            } catch (e) {
                console.warn('Could not increment signup count:', e.message);
            }
        }

        await sendVerificationEmail(email, username, uid);
        if (welcomeBonus > 0) {
            showToast(`Account created! You received ${welcomeBonus} ৳ welcome bonus!`, 'success');
        } else {
            showToast('Account created! Check your email for verification link.', 'success');
        }
        destroyTurnstile();
    } catch (err) {
        showToast(err.message || 'Could not create account', 'error');
    }
}
// ---- LOGIN ----
function loginAccount() {
    if (!checkRateLimit()) return;
    const email = document.getElementById('authEmail')?.value.trim() || '';
    const password = document.getElementById('authPassword').value;
    if (!firebaseReady) { showToast('Still initialising... Please wait a moment.', 'error'); return; }

    const token = window.turnstileToken;
    verifyTurnstile(token).then(ok => {
        if (!ok) return;
        firebase.auth().signInWithEmailAndPassword(email, password)
            .then(() => {
                showToast('Welcome back!', 'success');
                destroyTurnstile();
            })
            .catch(err => { showToast(err.message || 'Invalid email or password', 'error'); });
    });
}

function logoutAccount() {
    destroyTurnstile();
    firebase.auth().signOut().then(() => {
        clearAuthForm();
        state.currentProfileId = null;
        state.profiles = [];
        currentProfile = () => null;
        closeModal('switchModal');
        closeModal('settingsModal');
        showToast('Logged out successfully', 'success');
        renderLobby();
        refreshHeader();
    }).catch(err => {
        showToast('Error logging out: ' + err.message, 'error');
    });
}

function clearAuthForm() {
    const fields = ['authEmail', 'authPassword', 'authConfirm', 'authUsername', 'authReferralCode'];
    fields.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    const container = document.getElementById('turnstile-container');
    if (container) container.innerHTML = '';
}

// ===== PROFILE HELPERS =====
// Users can only modify a whitelist of fields — balance, status, role, stats etc.
// are locked down by Firestore rules. Only send what's allowed so rules pass.
function saveState() {
    if (!firebaseReady || !db || !currentUser) return;
    const p = currentProfile();
    if (!p) return;
    const safe = {};
    ['name', 'avatar', 'currency', 'phone', 'referredBy'].forEach(k => {
        if (p[k] !== undefined) safe[k] = p[k];
    });
    db.collection('users').doc(currentUser.uid).set(safe, { merge: true })
        .catch(err => { console.error('saveState', err); showToast('Could not save.', 'error'); });
}

function checkFrozen() {
    const p = currentProfile();
    if (p?.status?.frozen) { showToast('Account frozen.', 'error'); return true; }
    return false;
}

function updateBonusUI() {
    const p = currentProfile();
    if (!p) return;
    const hasBonus = p.bonusBalance && p.bonusBalance > 0;
    const indicator = document.getElementById('bonusIndicator');
    const amount = document.getElementById('bonusAmount');
    if (hasBonus) {
        indicator.style.display = 'inline-flex';
        amount.textContent = p.bonusBalance.toFixed(2);
    } else {
        indicator.style.display = 'none';
    }
    const lobbyInfo = document.getElementById('lobbyBonusInfo');
    const lobbyAmount = document.getElementById('lobbyBonusAmount');
    if (!p.hasClaimedWelcomeBonus && bonusSettings.welcomeBonusEnabled) {
        lobbyInfo.style.display = 'block';
        lobbyAmount.textContent = bonusSettings.welcomeBonusAmount.toFixed(2);
    } else {
        lobbyInfo.style.display = 'none';
    }
    document.getElementById('bonusBalBtn').textContent = 'Bonus ' + (p.bonusBalance > 0 ? '(' + fmt(p.bonusBalance) + ')' : '');
}

function setActiveBalance(b) { activeBalance = b; document.getElementById('mainBalBtn').classList.toggle('active', b === 'main'); document.getElementById('bonusBalBtn').classList.toggle('active', b === 'bonus'); }

function refreshHeader() {
    const p = currentProfile();
    const nameEl = document.getElementById('whoName');
    const avEl = document.getElementById('whoAv');
    const balEl = document.getElementById('balance');
    if (p) {
        nameEl.textContent = p.name || 'User';
        avEl.innerHTML = p.avatar || '<i class="fa-solid fa-user"></i>';
        balEl.textContent = fmt(p.balance) + ' ৳';
    } else {
        nameEl.textContent = 'Guest';
        avEl.innerHTML = '<i class="fa-solid fa-user"></i>';
        balEl.textContent = '0.00 ৳';
    }
    updateBonusUI();
    applyMaintenance();
}

// ===== RESEND API HELPERS =====
async function callResendApi(payload) {
    try {
        const res = await fetch(RESEND_API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (!res.ok) {
            const errText = await res.text();
            throw new Error(errText || 'Email service error (HTTP ' + res.status + ')');
        }
        return res.json();
    } catch (e) {
        console.error('Resend fetch error:', e);
        throw new Error('Could not reach email server.');
    }
}

async function sendOtpEmail(toEmail, code, purpose) {
    try {
        await callResendApi({ action: 'sendOtp', to: toEmail, code, purpose });
        return true;
    } catch (e) {
        showToast('Email error: ' + e.message, 'error');
        return false;
    }
}

async function sendVerificationEmail(toEmail, name, uid) {
    try {
        await callResendApi({ action: 'sendVerification', to: toEmail, name, uid });
        return true;
    } catch (e) {
        showToast('Email error: ' + e.message, 'error');
        return false;
    }
}

function generateOtpCode() { return String(Math.floor(100000 + Math.random() * 900000)); }

async function issueOtp(uid, purpose, email) {
    const code = generateOtpCode();
    await db.collection('otps').doc(`${uid}_${purpose}`).set({ code, expiresAt: Date.now() + 10 * 60 * 1000, purpose, uid });
    return sendOtpEmail(email, code, purpose);
}

async function checkOtp(uid, purpose, inputCode) {
    const snap = await db.collection('otps').doc(`${uid}_${purpose}`).get();
    if (!snap.exists) return { ok: false, reason: 'No code requested. Tap "Send code" first.' };
    const d = snap.data();
    if (Date.now() > d.expiresAt) return { ok: false, reason: 'Code expired. Request a new one.' };
    if (String(inputCode).trim() !== String(d.code)) return { ok: false, reason: 'Incorrect code.' };
    await db.collection('otps').doc(`${uid}_${purpose}`).delete();
    return { ok: true };
}

// ===== CHAT API =====
async function callChatApi(message) {
    try {
        const res = await fetch(CHAT_API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message })
        });
        if (!res.ok) {
            const errText = await res.text();
            throw new Error(errText || 'Chat error (HTTP ' + res.status + ')');
        }
        const data = await res.json();
        return data.reply || 'Sorry, I could not process that.';
    } catch (e) {
        console.error('Chat API error:', e);
        throw new Error('Could not reach chat server.');
    }
}

// ===== LOBBY =====
function renderLobby() {
    const onboard = document.getElementById('onboardCard');
    const profilesCard = document.getElementById('profilesCard');
    const gamesCard = document.getElementById('gamesCard');
    if (!currentProfile()) {
        onboard.style.display = 'block';
        profilesCard.style.display = 'none';
        gamesCard.style.display = 'none';
        renderAuthForm();
        return;
    }
    onboard.style.display = 'none';
    profilesCard.style.display = 'block';

    // Games card is shown for logged-in users (lottery lives here) or if games exist
    const showGamesCard = (state.games && state.games.length > 0) || !!currentProfile();
    gamesCard.style.display = showGamesCard ? 'block' : 'none';

    const p = currentProfile();
    const chipHTML = `
        <div class="profileChip active ${p.role==='admin'?'host':''}">
            <div class="av">${p.avatar}</div>
            <div class="info"><div class="nm">${p.name}</div><div class="bal">Main: ${fmt(p.balance)} ${p.currency || 'BDT'}${p.bonusBalance > 0 ? ' · Bonus: '+fmt(p.bonusBalance) : ''}</div></div>
        </div>`;
    document.getElementById('profileRow').innerHTML = chipHTML;
    document.getElementById('switchProfileRow').innerHTML = `
        <div class="hostNote" style="margin-bottom:10px;">Signed in as <b>${p.email}</b></div>
        ${chipHTML}
        <button class="betBtn cancel" style="margin-top:12px;" onclick="logoutAccount()">Log out</button>`;
    const userPanel = document.getElementById('userPanel');
    if (userPanel) {
        const historyRows = (p.betHistory || []).slice(0, 8).map(item =>
            `<div class="historyItem"><span>${item.game} · ${item.result}</span><span>${item.amount.toFixed(2)} / ${item.payout.toFixed(2)}</span></div>`
        ).join('');
        const statusNote = (p.status?.depositFrozen || p.status?.withdrawFrozen || p.status?.frozen) ?
            `<div class="hostNote" style="color:var(--neon-red);">${p.status.frozen ? '🔒 Account frozen. ' : ''}${p.status.depositFrozen ? 'Deposits restricted. ' : ''}${p.status.withdrawFrozen ? 'Withdrawals restricted.' : ''}</div>` : '';
        const bonusInfo = p.bonusBalance > 0 ?
            `<div class="hostNote" style="color:var(--gold);"><i class="fa-solid fa-gift"></i> Bonus balance: ${fmt(p.bonusBalance)} ৳</div>` : '';
        userPanel.innerHTML =
            `<div class="hostNote">Account: ${p.name} · ${p.email} · ${p.currency || 'BDT'} · Referral: <b style="color:var(--gold)">${p.referralCode||''}</b></div>${bonusInfo}${statusNote}<div class="historyList">${historyRows || '<div class="emptyNote">No bets placed yet.</div>'}</div>`;
    }
    maybeShowVerifyBanner();
    renderGameGrid();
    updateBonusUI();
}

function renderGameGrid() {
    const grid = document.getElementById('gameGrid');
    if (!grid) return;

    const enabledGames = (state.games || []).filter(g => g.enabled !== false);
    const hasLottery = !!currentProfile(); // Lottery is shown to logged-in users

    if (!enabledGames.length && !hasLottery) {
        grid.innerHTML = '<div class="emptyNote">No games available yet.</div>';
        return;
    }

    let html = '';

    // Lottery — navigates to dedicated page
    if (hasLottery) {
        html += `
            <div class="gameCard" onclick="enterLottery()">
                <div class="icon">🎰</div>
                <div class="title">Lottery</div>
                <div class="desc">Win the prize pool</div>
                <span class="pill">Big wins</span>
            </div>
        `;
    }

    html += enabledGames.map(g =>
        `<div class="gameCard ${g.enabled===false?'disabled':''}" onclick="${g.enabled===false?'':`enterGame('${g.id}')`}">
            <div class="icon">${g.icon || '🎮'}</div>
            <div class="title">${g.title}</div>
            <div class="desc">${g.desc || 'New game'}</div>
            <span class="pill">${g.id}</span>
        </div>`
    ).join('');

    grid.innerHTML = html;
}

function goHome() {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById('screen-lobby').classList.add('active');
    renderLobby();
}

function enterGame(name) {
    if (!currentProfile()) { showToast('Log in first'); return; }
    if (checkFrozen()) return;
    const target = document.getElementById('screen-' + name);
    if (!target) { showToast('Game not available'); return; }
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    target.classList.add('active');
}

function enterLottery() {
    if (!currentProfile()) { showToast('Log in first', 'error'); return; }
    if (checkFrozen()) return;
    window.location.href = '/lottery/';
}

function openModal(id) { document.getElementById(id).classList.add('show'); }
function closeModal(id) { document.getElementById(id).classList.remove('show'); }

document.querySelectorAll('.modalOverlay').forEach(m => {
    m.addEventListener('click', e => { if (e.target === m) m.classList.remove('show'); });
});

document.getElementById('depBtn').onclick = () => { if (!currentProfile()) { showToast('Log in first', 'error'); return; } loadMyRequests(); openModal('depModal'); };
document.getElementById('notifBtn').onclick = () => { openModal('notifModal'); };
document.getElementById('fairBtn').onclick = () => { openFairnessModal(); };

// ===== RENDER SETTINGS MODAL =====
function renderSettingsModal() {
    const p = currentProfile();
    if (!p) return;
    document.getElementById('settingsName').value = p.name || '';
    document.getElementById('settingsCurrency').value = p.currency || 'BDT';
    document.getElementById('settingsReferralCode').value = p.referralCode || '';
    const pad = document.getElementById('settingsAvatarPad');
    pad.innerHTML = AVATARS.map(a =>
        `<button type="button" class="amountChip ${p.avatar===a?'active':''}" onclick="pickAvatar('${a}')">${a}</button>`
    ).join('');
    const entryEl = document.getElementById('settingsReferralEntry');
    if (p.referredBy) entryEl.innerHTML = `<div class="hostNote">You joined using a referral code — you'll get a 50% bonus on your first deposit.</div>`;
    else entryEl.innerHTML = `<div class="hostRow" style="margin-top:8px;"><input type="text" id="enterReferralCode" class="smallInput" placeholder="Have a friend's code? Enter it" style="flex:1;"><button onclick="applyReferralCodeNow()">Apply</button></div>`;
    const resendBtn = document.getElementById('resendVerifyBtn');
    if (resendBtn) { resendBtn.style.display = p.emailVerified ? 'none' : 'block'; }
    const statusEl = document.getElementById('emailVerifyStatusNote');
    if (statusEl) {
        statusEl.textContent = p.emailVerified ? '✅ Your email is verified.' : '⚠️ Your email is not verified yet.';
        statusEl.style.color = p.emailVerified ? 'var(--green)' : 'var(--gold)';
    }
}

let pendingAvatar = null;
function pickAvatar(a) { pendingAvatar = a; document.querySelectorAll('#settingsAvatarPad .amountChip').forEach(btn => btn.classList.toggle('active', btn.textContent === a)); }

function saveProfileSettings() {
    const p = currentProfile();
    if (!p) return;
    const name = document.getElementById('settingsName').value.trim();
    const currency = document.getElementById('settingsCurrency').value;
    if (!name) { showToast('Name cannot be empty', 'error'); return; }
    p.name = name;
    p.currency = currency;
    if (pendingAvatar) { p.avatar = pendingAvatar; pendingAvatar = null; }
    saveState();
    showToast('Profile updated', 'success');
}

function copyReferralCode() {
    const el = document.getElementById('settingsReferralCode');
    el.select();
    try { document.execCommand('copy'); showToast('Copied!', 'success'); } catch (e) { showToast('Copy manually', 'error'); }
}

async function applyReferralCodeNow() {
    const p = currentProfile();
    if (!p || p.referredBy) return;
    const code = document.getElementById('enterReferralCode').value.trim().toUpperCase();
    if (!code) return;
    if (code === p.referralCode) { showToast("You can't refer yourself", 'error'); return; }

    try {
        let affiliateUid = null;
        let promoDocRef = null;

        // Check promo codes collection first
        const promoSnap = await db.collection('promoCodes').doc(code).get();
        if (promoSnap.exists && promoSnap.data().active !== false) {
            const affUid = promoSnap.data().affiliateUid;
            const affSnap = await db.collection('affiliates').doc(affUid).get();
            if (affSnap.exists && affSnap.data().status === 'active') {
                affiliateUid = affUid;
                promoDocRef = promoSnap.ref;
            }
        }

        // Fallback to legacy affiliates lookup
        if (!affiliateUid) {
            const affSnap = await db.collection('affiliates')
                .where('referralCode', '==', code)
                .where('status', '==', 'active')
                .limit(1)
                .get();
            if (!affSnap.empty) {
                affiliateUid = affSnap.docs[0].id;
                promoDocRef = db.collection('promoCodes').doc(code);
            }
        }

        if (!affiliateUid) {
            showToast('Referral code not found or affiliate not active.', 'error');
            return;
        }

        // Prevent self-referral
        if (affiliateUid === currentUser.uid) {
            showToast("You can't refer yourself", 'error');
            return;
        }

        p.referredBy = affiliateUid;
        p.referredByCode = code;
        saveState();

        // Track signup on promo code
        if (promoDocRef) {
            try {
                await promoDocRef.update({ signups: firebase.firestore.FieldValue.increment(1) });
            } catch (e) {}
        }

        showToast('Referral code applied! 50% bonus on first deposit.', 'success');
        renderSettingsModal();
    } catch (e) {
        console.error('applyReferralCodeNow error:', e);
        showToast('Could not apply code: ' + e.message, 'error');
    }
}
function changeAccountPassword() {
    if (!checkRateLimit()) return;
    const pw = document.getElementById('settingsNewPassword').value;
    if (!pw || pw.length < 6) { showToast('Password must be 6+ chars', 'error'); return; }
    if (!currentUser) return;
    currentUser.updatePassword(pw).then(() => {
        showToast('Password updated', 'success');
        document.getElementById('settingsNewPassword').value = '';
    }).catch(err => {
        if (err.code === 'auth/requires-recent-login') showToast('Please log out and back in, then try again.', 'error');
        else showToast(err.message || 'Could not update password', 'error');
    });
}

// ===== EMAIL VERIFICATION =====
function maybeShowVerifyBanner() {
    const slot = document.getElementById('verifyBannerSlot');
    if (!slot) return;
    const p = currentProfile();
    if (p && !p.emailVerified) {
        slot.innerHTML = `<div class="verifyBanner"><span><i class="fa-solid fa-triangle-exclamation"></i> Please verify your email to unlock deposits and withdrawals.</span><button onclick="resendVerificationEmail()">Resend verification email</button></div>`;
    } else {
        slot.innerHTML = '';
    }
}

function openEmailVerifyModal() {
    document.getElementById('verifyEmailAddr').textContent = currentUser?.email || '';
    openModal('emailVerifyModal');
}

function resendVerificationEmail() {
    if (!checkRateLimit()) return;
    if (!currentUser) return;
    const p = currentProfile();
    if (!p) return;
    if (p.emailVerified) { showToast('Your email is already verified.', 'info'); return; }
    sendVerificationEmail(currentUser.email, p.name, currentUser.uid)
        .then(() => { showToast('Verification email sent.', 'success'); })
        .catch(err => showToast(err.message || 'Could not send', 'error'));
}

function checkEmailVerifiedNow() {
    if (!currentUser) return;
    db.collection('users').doc(currentUser.uid).get().then(snap => {
        if (!snap.exists) return;
        const data = snap.data();
        if (data.emailVerified) {
            const p = currentProfile();
            if (p) p.emailVerified = true;
            showToast('Email verified ✓', 'success');
            closeModal('emailVerifyModal');
            maybeShowVerifyBanner();
            renderSettingsModal();
            renderLobby();
        } else {
            showToast('Still not verified. Click the link in the email.', 'error');
        }
    }).catch(err => showToast('Could not check verification status.', 'error'));
}

// ===== WITHDRAW OTP =====
async function sendWithdrawOtp() {
    if (!checkRateLimit()) return;
    const p = currentProfile();
    if (!p || !currentUser) return;
    const btn = document.getElementById('withdrawOtpSendBtn');
    btn.disabled = true;
    const ok = await issueOtp(currentUser.uid, 'withdraw', p.email);
    btn.disabled = false;
    if (ok) showToast('Verification code emailed.', 'success');
    else showToast('Failed to send code. Check backend.', 'error');
}

// ===== DEPOSIT / WITHDRAW =====
let depMode = 'deposit', selectedPayment = 'bkash';

// Load payment methods from Firestore (admin-editable) and re-render the UI
function initPaymentMethods() {
    if (!firebaseReady || !db) { setTimeout(initPaymentMethods, 400); return; }

    db.collection('settings').doc('paymentMethods').onSnapshot(snap => {
        if (snap.exists) {
            const saved = snap.data();
            paymentMethods = {
                bkash:  { ...DEFAULT_PAYMENT_METHODS.bkash,  ...(saved.bkash  || {}) },
                nagad:  { ...DEFAULT_PAYMENT_METHODS.nagad,  ...(saved.nagad  || {}) },
                rocket: { ...DEFAULT_PAYMENT_METHODS.rocket, ...(saved.rocket || {}) }
            };
        } else {
            paymentMethods = { ...DEFAULT_PAYMENT_METHODS };
        }
        renderPayMethodCards();
        renderPaymentGuide();
    }, err => console.warn('Payment methods listener:', err));
}

function renderPayMethodCards() {
    const grid = document.getElementById('payMethodGrid');
    if (!grid) return;
    const methods = Object.entries(paymentMethods).filter(([, v]) => v.enabled !== false);
    if (!methods.length) {
        grid.innerHTML = '<div class="emptyNote">No payment methods available.</div>';
        return;
    }
    // Ensure selectedPayment points to an enabled method
    if (!methods.some(([k]) => k === selectedPayment)) {
        selectedPayment = methods[0][0];
    }
    grid.innerHTML = methods.map(([key, meta]) => `
        <div class="methodCard ${selectedPayment === key ? 'active' : ''}" onclick="selectPaymentMethod('${key}')">
            <i class="fa-solid fa-money-bill-wave"></i> ${meta.name}
        </div>
    `).join('');
}

function selectPaymentMethod(method) {
    if (!paymentMethods[method] || paymentMethods[method].enabled === false) {
        showToast('Payment method unavailable', 'error');
        return;
    }
    selectedPayment = method;
    document.querySelectorAll('.methodCard').forEach(card => {
        const label = paymentMethods[method].name.toLowerCase();
        card.classList.toggle('active', card.textContent.trim().toLowerCase().includes(label));
    });
    renderPaymentGuide();
}

function renderPaymentGuide() {
    const guide = document.getElementById('paymentGuide');
    if (!guide) return;

    const stepsByMethod = {
        bkash:  ['Open bKash app', 'Choose Send Money', 'Send to merchant number', 'Use the exact amount shown', 'Save the transaction ID'],
        nagad:  ['Open Nagad app', 'Go to Send Money', 'Send to merchant number', 'Confirm the amount', 'Keep the reference number'],
        rocket: ['Open Rocket app', 'Select Send Money', 'Send to merchant number', 'Enter the exact amount', 'Copy the transaction reference']
    };

    const meta = paymentMethods[selectedPayment];
    if (!meta) {
        guide.innerHTML = '<div class="emptyNote">No payment method selected.</div>';
        return;
    }
    const steps = stepsByMethod[selectedPayment] || stepsByMethod.bkash;

    guide.innerHTML = `<div class="adminBadge">${meta.name} instructions</div>
        <div class="guideStep"><b>1</b><span>Send to <b>${meta.number}</b> <button type="button" onclick="copyMerchantNumber('${meta.number}')" style="background:#26303c;border:1px solid var(--border);color:#fff;border-radius:6px;padding:2px 8px;font-size:11px;cursor:pointer;">Copy</button> using the exact amount requested.</span></div>
        <div class="guideStep"><b>2</b><span>${steps[1]}</span></div>
        <div class="guideStep"><b>3</b><span>${steps[2]}</span></div>
        <div class="guideStep"><b>4</b><span>${steps[3]}</span></div>
        <div class="guideStep"><b>5</b><span>${steps[4]}</span></div>`;
}

function copyMerchantNumber(number) { navigator.clipboard?.writeText(number).then(() => showToast('Copied!', 'success')).catch(() => showToast('Could not copy', 'error')); }

function switchDepTab(mode) {
    depMode = mode;
    document.getElementById('depTabD').classList.toggle('active', mode === 'deposit');
    document.getElementById('depTabW').classList.toggle('active', mode === 'withdraw');
    document.getElementById('withdrawField').style.display = mode === 'withdraw' ? 'grid' : 'none';
    document.getElementById('withdrawOtpField').style.display = mode === 'withdraw' ? 'grid' : 'none';
    document.getElementById('trxField').style.display = mode === 'deposit' ? 'grid' : 'none';
    document.getElementById('amountLabel').textContent = mode === 'withdraw' ? 'Withdraw amount (৳)' : 'Amount (৳)';
    document.getElementById('paymentGuide').style.display = mode === 'withdraw' ? 'none' : 'grid';
    document.getElementById('payMethodGrid').style.display = mode === 'withdraw' ? 'none' : 'grid';
    renderPayMethodCards();
    renderPaymentGuide();
}

function submitDepositRequest() {
    if (!checkRateLimit()) return;
    const amt = parseFloat(document.getElementById('depAmt').value);
    const trx = document.getElementById('trxId').value.trim();
    if (!amt || amt <= 0) { showToast('Enter a valid amount', 'error'); return; }
    const p = currentProfile();
    if (!p) return;
    if (depMode === 'deposit') {
        if (state.adminSettings.allowDeposits === false) { showToast('Deposits are disabled site-wide.', 'error'); return; }
        if (p.status?.depositFrozen) { showToast('Deposits restricted on your account.', 'error'); return; }
        if (!p.emailVerified) { showToast('Please verify your email first.', 'error'); openEmailVerifyModal(); return; }
        if (amt < 200) { showToast('Minimum deposit is 200 ৳', 'error'); return; }
        if (!trx) { showToast('Enter a transaction ID', 'error'); return; }
        finalizeRequestSubmit(amt, trx);
    } else {
        if (state.adminSettings.allowWithdraws === false) { showToast('Withdrawals are disabled site-wide.', 'error'); return; }
        if (p.status?.withdrawFrozen) { showToast('Withdrawals restricted.', 'error'); return; }
        if (!p.emailVerified) { showToast('Please verify your email first.', 'error'); openEmailVerifyModal(); return; }
        if (amt < 1000) { showToast('Minimum withdrawal is 1000 ৳', 'error'); return; }
        const totalBalance = (p.balance || 0) + (p.bonusBalance || 0);
        if (totalBalance < amt) { showToast('Insufficient balance', 'error'); return; }
        const code = document.getElementById('withdrawOtpInput').value.trim();
        if (!code) { showToast('Enter the email verification code.', 'error'); return; }
        checkOtp(currentUser.uid, 'withdraw', code).then(res => {
            if (!res.ok) { showToast(res.reason, 'error'); return; }
            finalizeRequestSubmit(amt, '');
        });
    }
}

function finalizeRequestSubmit(amt, trx) {
    const p = currentProfile();
    db.collection('requests').add({
        uid: p.uid,
        profileName: p.name,
        type: depMode,
        amount: amt,
        method: selectedPayment,
        trxId: depMode === 'deposit' ? trx : '',
        withdrawNumber: document.getElementById('withdrawNumber').value.trim(),
        status: 'pending',
        createdAt: Date.now()
    }).then(() => {
        document.getElementById('depAmt').value = '';
        document.getElementById('trxId').value = '';
        document.getElementById('withdrawNumber').value = '';
        document.getElementById('withdrawOtpInput').value = '';
        showToast(`Request submitted: ${depMode} ${fmt(amt)} ৳`, 'success');
        loadMyRequests();
    }).catch(err => showToast(err.message || 'Could not submit', 'error'));
}

function loadMyRequests() {
    const p = currentProfile();
    if (!db || !p) return;
    db.collection('requests').where('uid', '==', p.uid).get().then(snap => {
        let docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        docs.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        state.myRequests = docs;
        renderMyRequestList();
    }).catch(err => {
        console.error('Error loading requests:', err);
        state.myRequests = [];
        renderMyRequestList();
    });
}

function renderMyRequestList() {
    const el = document.getElementById('myRequestList');
    if (!el) return;
    const list = state.myRequests || [];
    if (!list.length) { el.innerHTML = '<div class="emptyNote">No requests yet.</div>'; return; }
    const statusColor = { pending: 'var(--gold)', approved: 'var(--green)', denied: 'var(--neon-red)' };
    el.innerHTML = list.map(r =>
        `<div class="reqRow">
            <div class="top"><span>${r.type==='deposit'?'<i class="fa-solid fa-upload"></i> Deposit':'<i class="fa-solid fa-download"></i> Withdraw'} <b>${fmt(r.amount)}</b> ৳</span><span style="color:${statusColor[r.status]||'var(--text-muted)'};font-weight:800;text-transform:capitalize;">${r.status}</span></div>
            <div class="hostNote">${r.method || ''}${r.trxId ? ` · TX: ${r.trxId}` : ''} · ${new Date(r.createdAt||Date.now()).toLocaleString()}</div>
        </div>`
    ).join('');
}

// ===== NOTIFICATIONS =====
let userNotifications = [];

function renderNotifications() {
    const el = document.getElementById('notifList');
    if (!el) return;
    if (!userNotifications.length) { el.innerHTML = '<div class="emptyNote">No notifications yet.</div>'; return; }
    el.innerHTML = userNotifications.map(n =>
        `<div class="notifItem">
            <span class="badge ${n.type === 'admin' ? 'admin' : 'user'}">${n.type === 'admin' ? '<i class="fas fa-bullhorn"></i>' : '<i class="fas fa-info-circle"></i>'}</span>
            <span class="msg">${n.message}</span>
            <span class="time">${new Date(n.timestamp).toLocaleString()}</span>
        </div>`
    ).join('');
}

function updateNotifBadge() {
    const badge = document.getElementById('notifBadge');
    if (!badge) return;
    const unread = userNotifications.filter(n => !n.read).length;
    if (unread > 0) { badge.style.display = 'flex'; badge.textContent = unread; } else { badge.style.display = 'none'; }
}

function markAllRead() {
    if (!db || !currentUser) return;
    const unread = userNotifications.filter(n => !n.read);
    if (!unread.length) { showToast('Nothing to mark as read', 'info'); return; }
    const batch = db.batch();
    unread.forEach(n => batch.update(db.collection('notifications').doc(n.id), { read: true }));
    batch.commit().then(() => {
        userNotifications.forEach(n => n.read = true);
        renderNotifications();
        updateNotifBadge();
        showToast('All marked read', 'success');
    }).catch(err => showToast('Error', 'error'));
}

function deleteAllNotifications() {
    if (!db || !currentUser) return;
    if (!userNotifications.length) { showToast('No notifications to delete', 'info'); return; }
    if (!confirm('Delete all notifications?')) return;
    const batch = db.batch();
    userNotifications.forEach(n => batch.delete(db.collection('notifications').doc(n.id)));
    batch.commit().then(() => { userNotifications = []; renderNotifications(); updateNotifBadge(); showToast('All deleted', 'success'); }).catch(err => showToast('Error', 'error'));
}

// ===== FOOTER PAGES =====
// ===== FOOTER PAGES — real content =====
const FOOTER_CONTENT = {
    terms: `
        <p><em>Last updated: January 2026</em></p>

        <h4>1. Acceptance of Terms</h4>
        <p>By accessing or using BD win777 ("the Site"), you agree to be bound by these Terms of Service. If you do not agree, please stop using the Site immediately.</p>

        <h4>2. Eligibility</h4>
        <p>You must be at least <strong>18 years old</strong> and legally permitted to participate in online lottery / gaming activities in your jurisdiction. It is your responsibility to check your local laws. BD win777 reserves the right to request proof of age at any time and to close accounts that violate this rule.</p>

        <h4>3. Your Account</h4>
        <p>You are responsible for maintaining the confidentiality of your login credentials and for all activity that occurs under your account. If you suspect unauthorised access, contact support immediately. BD win777 is not liable for losses caused by your failure to keep your credentials secure.</p>

        <h4>4. Deposits & Withdrawals</h4>
        <p>Deposits are processed manually after our team verifies your transaction reference. Withdrawals require email verification and are subject to our review. We reserve the right to request identity documents (KYC) before any withdrawal is released.</p>
        <p>Minimum deposit: <strong>200 ৳</strong>. Minimum withdrawal: <strong>1,000 ৳</strong>.</p>

        <h4>5. Lottery Rules</h4>
        <p>Each lottery publishes its entry fee, prize structure, pool size, minimum ticket count, and draw time before sales open. Winners are selected by a provably-fair process (SHA-256 committed seed + HMAC-SHA256 winner selection). All results are verifiable after the draw by clicking "Re-verify this draw" on any drawn lottery.</p>
        <p>If fewer than the minimum number of tickets are sold, the lottery is automatically cancelled and all entry fees are refunded to the original balance within minutes.</p>

        <h4>6. Prohibited Conduct</h4>
        <p>The following are strictly prohibited and result in permanent account closure:</p>
        <ul>
            <li>Using multiple accounts to claim multiple welcome bonuses or free tickets</li>
            <li>Any attempt to exploit bugs, manipulate outcomes, or interfere with the fairness engine</li>
            <li>Fraudulent deposits or chargebacks</li>
            <li>Harassment of staff or other players</li>
        </ul>

        <h4>7. Termination</h4>
        <p>BD win777 reserves the right to suspend, freeze, or terminate any account at any time, with or without notice, for violations of these Terms. Balance held in a terminated account may be forfeited if the violation is confirmed.</p>

        <h4>8. Limitation of Liability</h4>
        <p>BD win777 is provided on an "as is" basis. We are not liable for service interruptions, technical failures, or losses caused by events outside our reasonable control. Our maximum liability to you is limited to the balance held in your account at the time a dispute arises.</p>

        <h4>9. Changes to Terms</h4>
        <p>We may update these Terms from time to time. Continued use of the Site after changes are posted constitutes acceptance of the new Terms.</p>

        <h4>10. Contact</h4>
        <p>Questions? Email <a href="mailto:support@bdwin777.site" style="color:var(--gold);">support@bdwin777.site</a>.</p>
    `,

    faq: `
        <p>Quick answers to the most common questions.</p>

        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">How do I create an account?</summary>
            <p style="padding:6px 0 10px 14px;color:var(--text-muted);">Click "Register" on the homepage. Choose a username, enter your email, pick a password, and confirm. You'll receive a verification link by email — click it to unlock deposits and withdrawals.</p>
        </details>

        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">How do I deposit?</summary>
            <p style="padding:6px 10px 10px 14px;color:var(--text-muted);">Open the wallet icon at the top. Choose Bkash, Nagad, or Rocket. Send the exact amount to the merchant number shown, then paste the transaction ID into the form and submit. Our team verifies deposits usually within a few minutes.</p>
        </details>

        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">How long do withdrawals take?</summary>
            <p style="padding:6px 10px 10px 14px;color:var(--text-muted);">Withdrawals are processed manually. Most are completed within a few hours. Large first-time withdrawals may require identity verification (KYC) before release.</p>
        </details>

        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">Why do I need to verify my email?</summary>
            <p style="padding:6px 10px 10px 14px;color:var(--text-muted);">Email verification confirms the account is really yours and is required before any deposit or withdrawal. It's how we prevent account hijacking and fake accounts.</p>
        </details>

        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">How is the lottery drawn? Is it fair?</summary>
            <p style="padding:6px 10px 10px 14px;color:var(--text-muted);">Yes. When a lottery is created, we generate a secret server seed and publish its SHA-256 hash immediately. At draw time we reveal the seed and use HMAC-SHA256(seed, "lotteryId:nonce:place") to select each winner. Anyone can verify: hash the revealed seed → must match the published hash; re-run the HMAC → must produce the same winner. Click "Re-verify this draw" on any drawn lottery to check.</p>
        </details>

        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">What is a "secret number" and what happens if I forget it?</summary>
            <p style="padding:6px 10px 10px 14px;color:var(--text-muted);">Your secret number is a private 6-digit code shown on your ticket. It's for your reference only. If you win, the payout is automatic — you don't need the secret number to receive it. Keep it safe anyway; it proves the ticket was yours if there's ever a dispute.</p>
        </details>

        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">Can I buy multiple tickets in one lottery?</summary>
            <p style="padding:6px 10px 10px 14px;color:var(--text-muted);">Yes — buy as many as you like, subject to the pool size. Each ticket gets its own pool number and secret code. Multiple tickets from the same user can win multiple places.</p>
        </details>

        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">What's a "free ticket" lottery?</summary>
            <p style="padding:6px 10px 10px 14px;color:var(--text-muted);">Some lotteries are marked FREE — no balance charge. You can claim one ticket per free lottery. Prizes are fixed by admin and paid the same way as paid draws.</p>
        </details>

        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">What happens if a lottery is cancelled?</summary>
            <p style="padding:6px 10px 10px 14px;color:var(--text-muted);">If fewer tickets than the minimum are sold by draw time, the lottery is cancelled and every ticket holder is refunded the full entry fee to their balance automatically.</p>
        </details>

        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">How do I earn referral bonuses?</summary>
            <p style="padding:6px 10px 10px 14px;color:var(--text-muted);">Share your referral link (Settings → Your referral code). When a friend signs up with your code and makes their first deposit, you earn a commission on it. Later deposits from the same friend earn recurring commission. Track everything from the Affiliate tab.</p>
        </details>

        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">What are the minimum amounts?</summary>
            <p style="padding:6px 10px 10px 14px;color:var(--text-muted);">Minimum deposit: 200 ৳. Minimum withdrawal: 1,000 ৳. Minimum lottery entry: varies by lottery — usually 20 ৳ or higher.</p>
        </details>

        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">How do I contact support?</summary>
            <p style="padding:6px 10px 10px 14px;color:var(--text-muted);">Use the chat button in the bottom-right corner — a support agent will reply. Or email <a href="mailto:support@bdwin777.site" style="color:var(--gold);">support@bdwin777.site</a>.</p>
        </details>
    `,

    responsible: `
        <p>Gambling is entertainment — not a way to make money. Please play with money you can afford to lose, and never chase losses.</p>

        <h4>Play Responsibly</h4>
        <ul style="padding-left:20px;line-height:1.9;">
            <li>Set a budget before you play, and stick to it.</li>
            <li>Never gamble with money you need for essentials.</li>
            <li>Take frequent breaks — don't play when you're upset, tired, or intoxicated.</li>
            <li>Treat losses as the cost of entertainment, not as a debt to recover.</li>
            <li>Don't gamble to solve financial problems.</li>
        </ul>

        <h4>Warning Signs</h4>
        <p>Stop and seek help if you notice any of these:</p>
        <ul style="padding-left:20px;line-height:1.9;">
            <li>You gamble longer than you intended.</li>
            <li>You lie about how much time or money you spend.</li>
            <li>You borrow money to gamble.</li>
            <li>Gambling causes problems at work or in relationships.</li>
            <li>You feel anxious or irritable when not gambling.</li>
        </ul>

        <h4>Tools Available On Your Account</h4>
        <p>Contact support at any time to:</p>
        <ul style="padding-left:20px;line-height:1.9;">
            <li>Request a temporary account freeze (24h, 7 days, or 30 days)</li>
            <li>Request a permanent self-exclusion</li>
            <li>Set a daily deposit limit</li>
        </ul>

        <h4>Get Help</h4>
        <p>Free, confidential support is available from:</p>
        <ul style="padding-left:20px;line-height:1.9;">
            <li><strong>Gambling Therapy</strong> — <a href="https://www.gamblingtherapy.org" target="_blank" rel="noopener" style="color:var(--gold);">gamblingtherapy.org</a></li>
            <li><strong>Gamblers Anonymous</strong> — <a href="https://www.gamblersanonymous.org" target="_blank" rel="noopener" style="color:var(--gold);">gamblersanonymous.org</a></li>
            <li><strong>Your local helpline</strong> — search "gambling helpline" in your country</li>
        </ul>

        <h4>Our Commitment</h4>
        <p>BD win777 is strictly 18+. We reserve the right to refuse service to anyone we believe may be at risk of problem gambling. If you feel your gaming has become a problem, please contact us at <a href="mailto:support@bdwin777.site" style="color:var(--gold);">support@bdwin777.site</a> and we will help you close or pause your account.</p>
    `,

    licence: `
        <h4>Fair Play</h4>
        <p>Every lottery on BD win777 uses a <strong>provably-fair</strong> draw process. When a lottery is created, we generate a random server seed and publish its SHA-256 hash immediately. At draw time we reveal the seed and use HMAC-SHA256 to select winners. Anyone can independently verify both the hash commitment and the winner selection — no trust in us is required.</p>
        <p>Click "Re-verify this draw" on any drawn lottery to confirm the outcome.</p>

        <h4>Data Protection</h4>
        <p>Your account data is stored in Google Firebase (Firestore). All connections are encrypted over HTTPS/TLS. Sensitive fields (role, status, balance) are locked by Firestore security rules and cannot be modified by your client — only by our server-side functions.</p>
        <p>We do not sell your personal data. Email addresses are used only for verification, withdrawals, and important account notifications.</p>

        <h4>Complaints</h4>
        <p>If you have a complaint about a draw result, a deposit, or a withdrawal, contact <a href="mailto:support@bdwin777.site" style="color:var(--gold);">support@bdwin777.site</a> within 30 days of the incident with your account details. We aim to respond to every complaint within 48 hours.</p>

        <h4>Age Verification</h4>
        <p>You must be 18 or older to use BD win777. We may request identity documents at any time to confirm your age. Accounts found to belong to minors will be closed and any balance forfeited.</p>

        <h4>Licensing Statement</h4>
        <p>BD win777 operates under the laws of the jurisdiction where it is registered. It is your responsibility to confirm that using the site is legal in your country before registering. We are not liable for users who access the site from prohibited jurisdictions.</p>
    `
};

function openFooterPage(page) {
    const titles = {
        terms: 'Terms of Service',
        faq: 'Frequently Asked Questions',
        responsible: 'Responsible Gaming',
        licence: 'Licence & Fair Play'
    };
    document.getElementById('footerPageTitle').textContent = titles[page] || 'Page';
    document.getElementById('footerPageContent').innerHTML = FOOTER_CONTENT[page] || '<p>Page not found.</p>';
    openModal('footerPageModal');
}

// ===== CHAT =====
function toggleChat() {
    const box = document.getElementById('chatBox');
    box.classList.toggle('open');
    if (box.classList.contains('open')) { document.getElementById('chatInput').focus(); }
}

async function sendChatMessage() {
    if (!checkRateLimit()) return;
    const input = document.getElementById('chatInput');
    const msg = input.value.trim();
    if (!msg) return;
    const btn = document.getElementById('chatSendBtn');
    btn.disabled = true;
    const messages = document.getElementById('chatMessages');
    const userDiv = document.createElement('div');
    userDiv.className = 'chat-msg user';
    userDiv.innerHTML = msg + `<span class="time">${new Date().toLocaleTimeString()}</span>`;
    messages.appendChild(userDiv);
    input.value = '';
    messages.scrollTop = messages.scrollHeight;
    const typingDiv = document.createElement('div');
    typingDiv.className = 'chat-msg typing';
    typingDiv.textContent = '✍️ typing...';
    messages.appendChild(typingDiv);
    messages.scrollTop = messages.scrollHeight;
    try {
        const reply = await callChatApi(msg);
        typingDiv.remove();
        const botDiv = document.createElement('div');
        botDiv.className = 'chat-msg bot';
        botDiv.innerHTML = reply + `<span class="time">${new Date().toLocaleTimeString()}</span>`;
        messages.appendChild(botDiv);
        messages.scrollTop = messages.scrollHeight;
    } catch (e) {
        typingDiv.remove();
        const fallbacks = [
            'Welcome to BD win777! How can I help you today?',
            'You can deposit via Bkash, Nagad, or Rocket. Check the wallet icon.',
            'Try the Daily Lottery — pick a number and win the pool!',
            'To withdraw, go to wallet → Withdraw → enter amount → verify OTP.',
            'Referral bonus: get 30% of your friend\'s first deposit!',
            'We\'re here 24/7. Contact us anytime via this chat.'
        ];
        const fallback = fallbacks[Math.floor(Math.random() * fallbacks.length)];
        const botDiv = document.createElement('div');
        botDiv.className = 'chat-msg bot';
        botDiv.innerHTML = fallback + `<span class="time">${new Date().toLocaleTimeString()}</span>`;
        messages.appendChild(botDiv);
        messages.scrollTop = messages.scrollHeight;
        console.warn('Chat API failed, using fallback:', e);
    }
    btn.disabled = false;
}

document.getElementById('chatInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendChatMessage();
});

// ===== FAIR ENGINE =====
async function sha256Hex(str) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function hmacSha256Hex(keyHex, msg) {
    const keyBytes = new Uint8Array(keyHex.match(/.{1,2}/g).map(b => parseInt(b, 16)));
    const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
    return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function randomHex(bytes) {
    const arr = new Uint8Array(bytes);
    crypto.getRandomValues(arr);
    return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
}

function loadOrCreateClientSeed() {
    try {
        let s = localStorage.getItem('bdwin_clientSeed');
        if (!s) { s = randomHex(6); localStorage.setItem('bdwin_clientSeed', s); }
        return s;
    } catch (e) { return randomHex(6); }
}

const FAIR = { clientSeed: loadOrCreateClientSeed(), nonce: 0, serverSeed: null, serverSeedHash: null, log: [] };

async function fairCommitRound() {
    FAIR.serverSeed = randomHex(32);
    FAIR.serverSeedHash = await sha256Hex(FAIR.serverSeed);
    FAIR.nonce++;
    return FAIR.serverSeedHash;
}

async function fairResolveRound(gameName) {
    if (!FAIR.serverSeed) await fairCommitRound();
    const hex = await hmacSha256Hex(FAIR.serverSeed, `${FAIR.clientSeed}:${FAIR.nonce}`);
    const intVal = parseInt(hex.slice(0, 13), 16);
    const float = intVal / Math.pow(2, 52);
    const entry = { game: gameName, hash: FAIR.serverSeedHash, seed: FAIR.serverSeed, clientSeed: FAIR.clientSeed, nonce: FAIR.nonce, hex, float };
    FAIR.log.unshift(entry);
    if (FAIR.log.length > 25) FAIR.log.pop();
    FAIR.serverSeed = null;
    FAIR.serverSeedHash = null;
    renderFairLog();
    return entry;
}

async function fairRandom01(gameName) {
    await fairCommitRound();
    const entry = await fairResolveRound(gameName);
    return entry.float;
}

function openFairnessModal() {
    document.getElementById('clientSeedInput').value = FAIR.clientSeed;
    renderFairLog();
    openModal('fairModal');
}

function updateClientSeed() {
    const v = document.getElementById('clientSeedInput').value.trim();
    if (!v) { showToast('Client seed cannot be empty', 'error'); return; }
    FAIR.clientSeed = v;
    try { localStorage.setItem('bdwin_clientSeed', v); } catch (e) {}
    FAIR.nonce = 0;
    showToast('Client seed updated — future rounds will use it', 'success');
}

async function verifyFairEntry(i) {
    const e = FAIR.log[i];
    if (!e) return;
    const rehash = await sha256Hex(e.seed);
    const rehex = await hmacSha256Hex(e.seed, `${e.clientSeed}:${e.nonce}`);
    const ok = rehash === e.hash && rehex === e.hex;
    showToast(ok ? 'Verified ✓ — hash and HMAC both match' : 'Verification failed — mismatch detected', ok ? 'success' : 'error');
}

function renderFairLog() {
    const el = document.getElementById('fairLog');
    if (!el) return;
    if (!FAIR.log.length) { el.innerHTML = '<div class="emptyNote">No rounds played yet this session.</div>'; return; }
    el.innerHTML = FAIR.log.map((e, i) =>
        `
        <div class="fairLogItem">
            <div class="row"><span>${e.game}</span><span>nonce ${e.nonce}</span></div>
            <div class="row"><span>Hash (shown before round):</span></div><div>${e.hash}</div>
            <div class="row"><span>Revealed seed:</span></div><div>${e.seed}</div>
            <div class="row"><span>Client seed / HMAC output:</span></div><div>${e.clientSeed} → ${e.hex.slice(0,24)}…</div>
            <button onclick="verifyFairEntry(${i})" style="margin-top:6px;background:#26303c;border:1px solid var(--border);color:#fff;border-radius:6px;padding:4px 10px;font-size:11px;cursor:pointer;">Re-verify this round</button>
        </div>`
    ).join('');
}


// ===== REFERRAL CLICK TRACKER =====
// Fires once per session when the user lands on ?ref=CODE
function initReferralClickTracker() {
    const ref = getUrlParam('ref');
    if (!ref) return;
    try {
        const key = 'refClick_' + ref.toUpperCase();
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, '1');
        db.collection('promoCodes').doc(ref.toUpperCase()).update({
            clicks: firebase.firestore.FieldValue.increment(1)
        }).catch(() => {}); // Silent — code might not exist
    } catch (e) {}
}

// ===== ANNOUNCEMENT BAR =====
// Live banner set by admin (settings/announcement). Shows to guests and players,
// auto-invalidates dismissal when the admin saves a new version.
function initAnnouncement() {
    if (!firebaseReady || !db) {
        setTimeout(initAnnouncement, 400);
        return;
    }

    db.collection('settings').doc('announcement').onSnapshot(snap => {
        const el = document.getElementById('announcementBar');
        if (!el) return;

        if (!snap.exists || !snap.data().text) {
            el.style.display = 'none';
            el.innerHTML = '';
            return;
        }

        const d = snap.data();
        const version = d.updatedAt || 0;

        let dismissed = false;
        try { dismissed = sessionStorage.getItem('announceDismissed_' + version) === '1'; } catch (e) {}

        if (dismissed) {
            el.style.display = 'none';
            return;
        }

        el.innerHTML = '';
        const span = document.createElement('span');
        span.textContent = d.text;
        el.appendChild(span);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = '✕';
        btn.setAttribute('aria-label', 'Dismiss');
        btn.style.cssText = 'position:absolute;right:10px;top:50%;transform:translateY(-50%);background:transparent;border:none;color:inherit;font-size:15px;cursor:pointer;opacity:0.65;padding:2px 6px;';
        btn.onclick = () => dismissAnnouncement(version);
        el.appendChild(btn);

        el.style.background = d.bg || '#f5a623';
        el.style.color = d.color || '#111';
        el.style.display = 'flex';
    }, err => console.warn('Announcement listener:', err));
}

function dismissAnnouncement(version) {
    const el = document.getElementById('announcementBar');
    if (el) el.style.display = 'none';
    try { sessionStorage.setItem('announceDismissed_' + version, '1'); } catch (e) {}
}

// ===== MAINTENANCE MODE =====
// When settings/maintenance.enabled is true, show a fullscreen overlay to non-admin
// users. Admins are exempt so they can still preview the player site during downtime.
function applyMaintenance() {
    const isAdmin = currentProfile()?.role === 'admin';
    const show = maintenanceState.enabled && !isAdmin;
    const existing = document.getElementById('maintenanceOverlay');

    if (show) {
        if (!existing) {
            const overlay = document.createElement('div');
            overlay.id = 'maintenanceOverlay';
            overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(11,13,16,0.97);display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;';
            overlay.innerHTML = `
                <div style="max-width:420px;">
                    <div style="font-size:64px;margin-bottom:16px;">🛠️</div>
                    <h1 style="font-size:22px;font-weight:800;color:#fff;margin:0 0 10px;">Under maintenance</h1>
                    <p id="maintenanceMessage" style="font-size:14px;color:#7d8794;line-height:1.6;margin:0 0 20px;"></p>
                    <p style="font-size:12px;color:#7d8794;">Please try again in a few minutes.</p>
                </div>
            `;
            document.body.appendChild(overlay);
        }
        const msgEl = document.getElementById('maintenanceMessage');
        if (msgEl) msgEl.textContent = maintenanceState.message || 'We are performing scheduled maintenance. Please check back shortly.';
    } else {
        if (existing) existing.remove();
    }
}

function initMaintenanceCheck() {
    if (!firebaseReady || !db) { setTimeout(initMaintenanceCheck, 400); return; }

    db.collection('settings').doc('maintenance').onSnapshot(snap => {
        maintenanceState = {
            enabled: snap.exists && snap.data().enabled === true,
            message: snap.exists ? (snap.data().message || 'We are performing scheduled maintenance. Please check back shortly.') : ''
        };
        applyMaintenance();
    }, err => console.warn('Maintenance listener:', err));
}

// ===== WELCOME BANNER =====
function initWelcomeBanner() {
    try { if (sessionStorage.getItem('welcomeBannerDismissed') === '1') return; } catch (e) {}
    const el = document.getElementById('welcomeBanner');
    if (el) el.style.display = 'block';
}

function dismissWelcomeBanner() {
    const el = document.getElementById('welcomeBanner');
    if (el) el.style.display = 'none';
    try { sessionStorage.setItem('welcomeBannerDismissed', '1'); } catch (e) {}
}

// ===== INIT =====
renderLobby();
refreshHeader();
initFirebase();
initAnnouncement();
initMaintenanceCheck();
initReferralClickTracker();
initPaymentMethods();
initWelcomeBanner();

console.log('✅ BD win777 loaded — lottery-ready');
console.log('🔥 Firebase:', firebaseReady ? '✅ Connected' : '❌ Not connected');
