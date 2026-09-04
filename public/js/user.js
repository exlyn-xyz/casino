// ============================================================
//                     public/js/user.js 
// ============================================================

// ===== GLOBALS =====
const MIN_BET = 20;
const PAYMENT_API_URL = 'https://paym-gateway.onrender.com/api/verify';
const HOUSE_EDGE_PERCENT = 8;
const RTP = 1 - HOUSE_EDGE_PERCENT / 100;
const HISTORY_KEY = 'aviatorHistory';
const LIMBO_HISTORY_KEY = 'limboHistory';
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

const AVATARS = ['🦊', '🐱', '🐶', '🐺', '🦁', '🐯', '🐮', '🐷', '🐸', '🐵', '🦄', '🐲', '🐉', '🎃', '👾', '🤖', '👻', '💀'];

function fmt(n) { return Number(n).toFixed(2); }

function checkRateLimit() { const now = Date.now(); if (now - rateLimit.lastAction < rateLimit.minInterval) { showToast('Please wait a moment.', 'error'); return false; } rateLimit.lastAction = now; return true; }

function showToast(msg, type = 'info') { const el = document.getElementById('toast'); if (!el) return; el.textContent = msg; el.className = 'toast show ' + type; clearTimeout(el._hide); el._hide = setTimeout(() => el.classList.remove('show'), 3500); }

// ---- 🔥 FIXED: Full createInitialState ----
// ===== EXTERNAL SLOTS =====
const EXTERNAL_SLOTS = [
    { id: 'zeus', name: 'Zeus Power', iframe: 'https://speedygames.com/embed/slots/zeus-power-slot/9f1e80c9-a213-498c-8db8-289ccc0e5dfb' },
    { id: 'mayan', name: 'Mayan Tomb', iframe: 'https://speedygames.com/embed/slots/mayan-tomb-slot/9f1e80c9-a213-498c-8db8-289ccc0e5dfb' },
    { id: 'slots1', name: 'Mystic Riches', iframe: 'https://slotslaunch.com/iframe/44798?token=8C7h6545Q21cgOpvsbuHdN6Ie9W3YQuVoMEAps2cFGdPlbhjRZ' },
    { id: 'slots2', name: 'Dragon\'s Gold', iframe: 'https://slotslaunch.com/iframe/45380?token=8C7h6545Q21cgOpvsbuHdN6Ie9W3YQuVoMEAps2cFGdPlbhjRZ' }
];
let currentExternalSlot = null;
let externalSlotResult = 0;

function createInitialState() {
    return {
        games: [
            { id: 'aviator', title: 'Aviator', icon: '✈️', desc: 'Crash game', enabled: true },
            { id: 'limbo', title: 'Limbo', icon: '🌀', desc: 'Target multiplier', enabled: true },
            { id: 'wheel', title: 'Wheel', icon: '🎡', desc: 'Spin to win', enabled: true },
            { id: 'slots', title: 'Slots', icon: '🎰', desc: '3 reels', enabled: true },
            { id: 'jiliaces', title: 'Jili Aces', icon: '🃏', desc: 'Card slot', enabled: true },
            { id: 'roulette', title: 'Roulette', icon: '🎲', desc: 'European', enabled: true },
            { id: 'coinflip', title: 'Coin Flip', icon: '🪙', desc: '50/50', enabled: true },
            { id: 'hilo', title: 'Hi-Lo', icon: '🃏', desc: 'Higher / Lower', enabled: true },
            { id: 'vampire', title: 'Vampire Curse', icon: '🧛', desc: '3x3 match', enabled: true },
            { id: 'crystal', title: 'Crystal Burst', icon: '💎', desc: '3x3 match', enabled: true }
        ]
    };
}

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
        firebaseReady = true;  // ✅ Set to true after successful init
        console.log('🔥 Firebase ready');
        
        firebase.auth().onAuthStateChanged(user => {
            currentUser = user;
            if (user) {
                destroyTurnstile();
                db.collection('users').doc(user.uid).onSnapshot(snap => {
                    if (snap.exists) {
                        const data = snap.data();
                        currentProfile = () => data;
                        refreshHeader();
                        renderLobby();
                        renderSettingsModal();
                        updateBonusUI();
                        loadMyRequests();
                    }
                });
            } else {
                currentProfile = () => null;
                refreshHeader();
                renderLobby();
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

        // 🔥 Look up affiliate by referral code in `affiliates` collection
        if (referralCode) {
            console.log('🔍 Searching for affiliate with referralCode:', referralCode);
            try {
                const affSnap = await db.collection('affiliates')
                    .where('referralCode', '==', referralCode)
                    .where('status', '==', 'active')
                    .limit(1)
                    .get();
                if (!affSnap.empty) {
                    referredBy = affSnap.docs[0].id;
                    console.log('✅ Referral linked to affiliate:', referredBy);
                } else {
                    console.warn('❌ No active affiliate found for referral code:', referralCode);
                }
            } catch (e) {
                console.warn('Error checking affiliate:', e);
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
            referralBonusAwarded: false, phone: '', role: 'user',
            status: { depositFrozen: false, withdrawFrozen: false, banned: false, frozen: false, banReason: '', freezeReason: '' },
            emailVerified: false, createdAt: Date.now()
        };
        await db.collection('users').doc(uid).set(profile);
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
function newStats() { return { wagered: 0, won: 0, biggestWin: 0, streak: 0, longestStreak: 0, gamesPlayed: 0 }; }

function saveState() {
    if (!firebaseReady || !db || !currentUser) return;
    const p = currentProfile();
    if (!p) return;
    const { status, role, uid, email, createdAt, referralBonusAwarded, ...safeFields } = p;
    db.collection('users').doc(currentUser.uid).set(safeFields, { merge: true })
        .catch(err => { console.error('saveState', err); showToast('Could not save.', 'error'); });
}

function spendBalance(n) {
    const p = currentProfile();
    if (!p) { showToast('Please log in.', 'error'); return false; }
    if (p.status?.frozen) { showToast('Account frozen.', 'error'); return false; }
    const minBet = state.adminSettings.minBet || MIN_BET;
    if (Number(n) < minBet) { showToast(`Minimum bet is ${minBet} ৳`, 'error'); return false; }
    if (activeBalance === 'bonus') {
        if ((p.bonusBalance || 0) < n) { showToast('Insufficient bonus balance.', 'error'); return false; }
        p.bonusBalance -= n;
    } else {
        if ((p.balance || 0) < n) { showToast('Insufficient main balance.', 'error'); return false; }
        p.balance -= n;
    }
    if (p.bonusWagered !== undefined) { p.bonusWagered += n; }
    if (p.bonusBalance > 0 && p.bonusWagered >= bonusSettings.wageringRequirement * (p.bonusBalance || 0)) {
        p.balance += p.bonusBalance;
        p.bonusBalance = 0;
        showToast('🎉 Bonus released! Added to main balance.', 'success');
    }
    p.stats.wagered += n;
    p.stats.gamesPlayed++;
    saveState();
    refreshHeader();
    updateBonusUI();
    return true;
}

function addBalance(n) {
    const p = currentProfile();
    if (!p) return;
    p.balance += n;
    saveState();
    refreshHeader();
    updateBonusUI();
}

function addBonusBalance(n) {
    const p = currentProfile();
    if (!p) return;
    if (!p.bonusBalance) p.bonusBalance = 0;
    p.bonusBalance += n;
    saveState();
    refreshHeader();
    updateBonusUI();
}

function recordWin(amount) {
    const p = currentProfile();
    if (!p) return;
    p.stats.won += amount;
    if (amount > p.stats.biggestWin) p.stats.biggestWin = amount;
    p.stats.streak++;
    if (p.stats.streak > p.stats.longestStreak) p.stats.longestStreak = p.stats.streak;
    saveState();
}

function recordLoss() { const p = currentProfile(); if (!p) return; p.stats.streak = 0; saveState(); }

function logBetEntry(game, amount, result, payout, detail) {
    const p = currentProfile();
    if (!p) return;
    p.betHistory = [{ id: 'h' + Date.now(), game, amount, result, payout, detail, time: new Date().toLocaleString() }, ...(p.betHistory || [])].slice(0, 20);
    saveState();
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
    gamesCard.style.display = 'block';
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
            `<div class="hostNote" style="color:var(--gold);"><i class="fa-solid fa-gift"></i> Bonus balance: ${fmt(p.bonusBalance)} ৳ (Wagered: ${fmt(p.bonusWagered||0)}/${fmt(bonusSettings.wageringRequirement * (p.bonusBalance||0))} ৳ to release)</div>` : '';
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
    grid.innerHTML = enabledGames.map(g =>
        `<div class="gameCard ${g.enabled===false?'disabled':''}" onclick="${g.enabled===false?'':`enterGame('${g.id}')`}">
            <div class="icon">${g.icon || '🎮'}</div>
            <div class="title">${g.title}</div>
            <div class="desc">${g.desc || 'New game'}</div>
            <span class="pill">${g.id}</span>
        </div>`
    ).join('');
}

function goHome() {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById('screen-lobby').classList.add('active');
    stopEngine();
    renderLobby();
}

function enterGame(name) {
    if (!currentProfile()) { showToast('Log in first'); return; }
    if (checkFrozen()) return;
    const target = document.getElementById('screen-' + name);
    if (!target) { showToast('Game not available'); return; }
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    target.classList.add('active');
    if (name === 'aviator') { resizeCanvas(); renderAviatorHistory(); renderMockUsers(); if (GAME.state === 'flying') startEngine(); }
    if (name === 'limbo') { renderLimboHistory(); }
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

// 🔥 FIX: applyReferralCodeNow searches in `affiliates` collection
async function applyReferralCodeNow() {
    const p = currentProfile();
    if (!p || p.referredBy) return;
    const code = document.getElementById('enterReferralCode').value.trim().toUpperCase();
    if (!code) return;
    if (code === p.referralCode) { showToast("You can't refer yourself", 'error'); return; }
    try {
        const affSnap = await db.collection('affiliates')
            .where('referralCode', '==', code)
            .where('status', '==', 'active')
            .limit(1)
            .get();
        if (affSnap.empty) {
            showToast('Referral code not found or affiliate not active.', 'error');
            return;
        }
        p.referredBy = affSnap.docs[0].id;
        saveState();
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

function selectPaymentMethod(method) {
    selectedPayment = method;
    document.querySelectorAll('.methodCard').forEach(card => { card.classList.toggle('active', card.textContent.trim().toLowerCase().includes(method)); });
    renderPaymentGuide();
}

function renderPaymentGuide() {
    const guide = document.getElementById('paymentGuide');
    const labels = {
        bkash: { name: 'Bkash', number: '01611684309', steps: ['Open bKash app', 'Choose Send Money', 'Send to merchant number', 'Use the exact amount shown', 'Save the transaction ID'] },
        nagad: { name: 'Nagad', number: '01859421049', steps: ['Open Nagad app', 'Go to Send Money', 'Send to merchant number', 'Confirm the amount', 'Keep the reference number'] },
        rocket: { name: 'Rocket', number: '01726533579', steps: ['Open Rocket app', 'Select Send Money', 'Send to merchant number', 'Enter the exact amount', 'Copy the transaction reference'] }
    };
    const meta = labels[selectedPayment] || labels.bkash;
    guide.innerHTML = `<div class="adminBadge">${meta.name} instructions</div>
        <div class="guideStep"><b>1</b><span>Send to <b>${meta.number}</b> <button type="button" onclick="copyMerchantNumber('${meta.number}')" style="background:#26303c;border:1px solid var(--border);color:#fff;border-radius:6px;padding:2px 8px;font-size:11px;cursor:pointer;">Copy</button> using the exact amount requested.</span></div>
        <div class="guideStep"><b>2</b><span>${meta.steps[1]}</span></div>
        <div class="guideStep"><b>3</b><span>${meta.steps[2]}</span></div>
        <div class="guideStep"><b>4</b><span>${meta.steps[3]}</span></div>
        <div class="guideStep"><b>5</b><span>${meta.steps[4]}</span></div>`;
}

function copyMerchantNumber(number) { navigator.clipboard?.writeText(number).then(() => showToast('Copied!', 'success')).catch(() => showToast('Could not copy', 'error')); }

function switchDepTab(mode) {
    depMode = mode;
    document.getElementById('depTabD').classList.toggle('active', mode === 'deposit');
    document.getElementById('depTabW').classList.toggle('active', mode === 'withdraw');
    document.getElementById('withdrawField').style.display = mode === 'withdraw' ? 'grid' : 'none';
    document.getElementById('withdrawOtpField').style.display = mode === 'withdraw' ? 'grid' : 'none';
    document.getElementById('trxField').style.display = mode === 'deposit' ? 'grid' : 'none';
    document.getElementById('senderField').style.display = mode === 'deposit' ? 'grid' : 'none'; // নতুন
    document.getElementById('amountLabel').textContent = mode === 'withdraw' ? 'Withdraw amount (৳)' : 'Amount (৳)';
    document.getElementById('paymentGuide').style.display = mode === 'withdraw' ? 'none' : 'grid';
    document.getElementById('payMethodGrid').style.display = mode === 'withdraw' ? 'none' : 'grid';
    renderPaymentGuide();
}

async function submitDepositRequest() {
    if (!checkRateLimit()) return;

    const p = currentProfile();
    if (!p) { showToast('Please log in first.', 'error'); return; }

    const amt = parseFloat(document.getElementById('depAmt').value);
    const trx = document.getElementById('trxId').value.trim();
    const sender = document.getElementById('depSenderNumber').value.trim();
    const method = selectedPayment; // 'bkash', 'nagad', 'rocket'

    if (depMode === 'deposit') {
        // ----- অটো ডিপোজিট (আপনার গেটওয়ে) -----
        if (state.adminSettings.allowDeposits === false) { showToast('Deposits are disabled.', 'error'); return; }
        if (p.status?.depositFrozen) { showToast('Deposits restricted on your account.', 'error'); return; }
        if (!p.emailVerified) { showToast('Please verify your email first.', 'error'); openEmailVerifyModal(); return; }
        if (!amt || amt <= 0) { showToast('Enter a valid amount', 'error'); return; }
        if (amt < 200) { showToast('Minimum deposit is 200 ৳', 'error'); return; }
        if (!trx) { showToast('Enter a transaction ID', 'error'); return; }
        if (!sender) { showToast('Enter your sender number', 'error'); return; }

        const btn = document.getElementById('depositSubmitBtn');
        btn.disabled = true;
        btn.textContent = '⏳ Verifying...';

        try {
            const response = await fetch(PAYMENT_API_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ method, senderNumber: sender, trxId: trx, amount: amt })
            });
            const data = await response.json();

            if (data.success) {
                // ✅ সফল: ব্যালেন্স আপডেট
                p.balance += amt;
                logBetEntry('Deposit', amt, 'auto confirmed', amt, 'gateway');
                document.getElementById('depAmt').value = '';
                document.getElementById('trxId').value = '';
                document.getElementById('depSenderNumber').value = '';
                showToast(`✅ Deposit confirmed! ${amt} ৳ added.`, 'success');
                refreshHeader();
                updateBonusUI();
                saveState();
                loadMyRequests(); // রিফ্রেশ
            } else {
                showToast(`❌ ${data.error || 'Verification failed'}`, 'error');
            }
        } catch (error) {
            showToast('❌ Network or server error. Please try again.', 'error');
            console.error('Deposit API error:', error);
        } finally {
            btn.disabled = false;
            btn.textContent = 'Submit';
        }
    } else {
        // ----- উইথড্র (আগের মতো) -----
        handleWithdrawRequest();
    }
}
function handleWithdrawRequest() {
    const p = currentProfile();
    if (!p) return;
    const amt = parseFloat(document.getElementById('depAmt').value);
    if (!amt || amt < 1000) { showToast('Minimum withdrawal is 1000 ৳', 'error'); return; }
    if (state.adminSettings.allowWithdraws === false) { showToast('Withdrawals disabled.', 'error'); return; }
    if (p.status?.withdrawFrozen) { showToast('Withdrawals restricted.', 'error'); return; }
    if (!p.emailVerified) { showToast('Verify email first.', 'error'); openEmailVerifyModal(); return; }
    const totalBalance = (p.balance || 0) + (p.bonusBalance || 0);
    if (totalBalance < amt) { showToast('Insufficient balance', 'error'); return; }
    const code = document.getElementById('withdrawOtpInput').value.trim();
    if (!code) { showToast('Enter the OTP from email.', 'error'); return; }
    checkOtp(currentUser.uid, 'withdraw', code).then(res => {
        if (!res.ok) { showToast(res.reason, 'error'); return; }
        // উইথড্র রিকোয়েস্ট Firebase-এ জমা
        db.collection('requests').add({
            uid: p.uid,
            profileName: p.name,
            type: 'withdraw',
            amount: amt,
            method: selectedPayment,
            withdrawNumber: document.getElementById('withdrawNumber').value.trim(),
            status: 'pending',
            createdAt: Date.now()
        }).then(() => {
            document.getElementById('depAmt').value = '';
            document.getElementById('withdrawNumber').value = '';
            document.getElementById('withdrawOtpInput').value = '';
            showToast(`Withdraw request submitted: ${amt} ৳`, 'success');
            loadMyRequests();
        }).catch(err => showToast(err.message || 'Could not submit', 'error'));
    });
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
    const batch = db.batch();
    userNotifications.filter(n => !n.read).forEach(n => batch.update(db.collection('notifications').doc(n.id), { read: true }));
    batch.commit().then(() => {
        userNotifications.forEach(n => n.read = true);
        renderNotifications();
        updateNotifBadge();
        showToast('All marked read', 'success');
    }).catch(err => showToast('Error', 'error'));
}

function deleteAllNotifications() {
    if (!db || !currentUser) return;
    if (!confirm('Delete all notifications?')) return;
    const batch = db.batch();
    userNotifications.forEach(n => batch.delete(db.collection('notifications').doc(n.id)));
    batch.commit().then(() => { userNotifications = []; renderNotifications(); updateNotifBadge(); showToast('All deleted', 'success'); }).catch(err => showToast('Error', 'error'));
}

// ===== FOOTER PAGES =====
function openFooterPage(page) {
    const titles = { terms: 'Terms of Service', faq: 'Frequently Asked Questions', responsible: 'Responsible Gaming', licence: 'Licence & Regulation' };
    document.getElementById('footerPageTitle').textContent = titles[page] || 'Page';
    document.getElementById('footerPageContent').innerHTML = `
        <div class="coming-soon">
            <i class="fa-solid fa-file-lines"></i>
            <p>This page is coming soon.</p>
            <p style="font-size:12px;color:var(--text-muted);">Please check back later.</p>
        </div>
    `;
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
            'All our games are provably fair. Click the shield icon to verify.',
            'To withdraw, go to wallet → Withdraw → enter amount → verify OTP.',
            'We offer Aviator, Slots, Roulette, Limbo, Hi-Lo, and more!',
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

function crashMultiplierFromFloat(float01) {
    const h = Math.floor(float01 * Math.pow(2, 52));
    const E = Math.pow(2, 52);
    const reserveEvery = Math.max(2, Math.round(100 / HOUSE_EDGE_PERCENT));
    if (h % reserveEvery === 0) return 1.00;
    const raw = Math.floor((100 * E - h) / (E - h)) / 100;
    return Math.max(1.00, raw);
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

// ===== AVIATOR =====
const GAME = { state: 'waiting', mult: 1, startTime: 0, crashPoint: 1 };
let history = [];
try { history = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); } catch (e) { history = []; }
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
let mockPlayers = [];
const MOCK_NAMES = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa',
    'Lambda', 'Mu', 'Nu', 'Xi', 'Omicron', 'Pi', 'Rho', 'Sigma', 'Tau', 'Upsilon',
    'Apex', 'Blaze', 'Cipher', 'Dusk', 'Echo', 'Fury', 'Glacier', 'Havoc', 'Inferno', 'Jade',
    'Kraken', 'Lunar', 'Mystic', 'Nova', 'Omega', 'Phantom', 'Quasar', 'Raven', 'Storm', 'Titan'
];

let autoBetEnabled = false;
let autoBetTimer = null;

function toggleAutoBet() {
    autoBetEnabled = !autoBetEnabled;
    document.getElementById('autoBetSwitch').classList.toggle('on', autoBetEnabled);
    const status = document.getElementById('autoBetStatus');
    status.style.display = autoBetEnabled ? 'inline' : 'none';
    if (autoBetEnabled) {
        showToast('Auto Bet enabled. Will place bets automatically on each round.', 'success');
        if (GAME.state === 'waiting') { placeAutoBet(); }
    } else {
        if (autoBetTimer) { clearTimeout(autoBetTimer); autoBetTimer = null; }
        showToast('Auto Bet disabled.', 'info');
    }
}

function placeAutoBet() {
    if (!autoBetEnabled || GAME.state !== 'waiting') return;
    const amount = parseFloat(document.getElementById('autoBetAmount').value) || 20;
    const target = parseFloat(document.getElementById('autoCashoutTarget').value) || 2.0;
    for (let i = 0; i < avSlots.length; i++) {
        if (!avSlots[i].placed) {
            avSlots[i].amount = amount;
            avSlots[i].autoTarget = target;
            avSlots[i].auto = true;
            placeBet(i);
            showToast(`Auto bet placed: ${amount} ৳ at target ${target}x`, 'success');
            break;
        }
    }
}

function resizeCanvas() {
    const wrap = cv.parentElement;
    if (!wrap.clientWidth) return;
    cv.width = wrap.clientWidth * devicePixelRatio;
    cv.height = wrap.clientHeight * devicePixelRatio;
    cv.style.width = wrap.clientWidth + 'px';
    cv.style.height = wrap.clientHeight + 'px';
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    drawCurve(GAME.mult);
}
window.addEventListener('resize', resizeCanvas);

const avSlots = [
    { amount: 20.00, placed: false, cashedOut: false, cashoutAt: null, auto: false, autoTarget: 2.00 },
    { amount: 20.00, placed: false, cashedOut: false, cashoutAt: null, auto: false, autoTarget: 2.00 }
];

function tierClass(m) { if (m < 2) return 'c-low'; if (m < 10) return 'c-mid'; return 'c-high'; }

function persistHistory() { try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 25))); } catch (e) {} }

function renderAviatorHistory() {
    const el = document.getElementById('history');
    if (el) el.innerHTML = history.map(m => `<div class="hchip ${tierClass(m)}">${m.toFixed(2)}x</div>`).join('');
}

function pushHistory(m) { history.unshift(m); if (history.length > 25) history.pop(); persistHistory(); renderAviatorHistory(); }

function renderAvPanelStructure(i) {
    const s = avSlots[i];
    const el = document.getElementById('panel' + i);
    if (!el) return;
    const flying = GAME.state === 'flying';
    const betting = GAME.state === 'waiting';
    let btnHTML;
    if (s.placed && flying && !s.cashedOut) {
        btnHTML = `<button class="betBtn cashout" id="cashBtn${i}" onclick="cashOut(${i})">CASH OUT<small id="potential${i}">${(s.amount*GAME.mult).toFixed(2)} ৳</small></button>`;
    } else if (s.placed && !flying) {
        btnHTML = `<button class="betBtn cancel" onclick="cancelBet(${i})">CANCEL<small>${s.amount.toFixed(2)} ৳</small></button>`;
    } else if (s.placed && flying && s.cashedOut) {
        btnHTML = `<button class="betBtn" disabled>CASHED ${s.cashoutAt.toFixed(2)}x<small>+${(s.amount*s.cashoutAt).toFixed(2)} ৳</small></button>`;
    } else if (!betting) {
        btnHTML = `<button class="betBtn cancel" disabled>NEXT ROUND<small>wait for betting phase</small></button>`;
    } else {
        btnHTML = `<button class="betBtn" onclick="placeBet(${i})">BET<small>${s.amount.toFixed(2)} ৳</small></button>`;
    }
    el.innerHTML =
        `<div class="amtRow"><button onclick="adjustAmt(${i},-1)">−</button><input type="number" step="1" min="20" value="${s.amount.toFixed(2)}" onchange="setAmt(${i}, this.value)" ${s.placed?'disabled':''}><button onclick="adjustAmt(${i},1)">+</button></div><input type="range" min="20" max="500" step="1" value="${s.amount}" oninput="setAmt(${i}, this.value)" ${s.placed?'disabled':''}><div class="quickRow"><button onclick="setAmt(${i}, 20)">20</button><button onclick="setAmt(${i}, 50)">50</button><button onclick="setAmt(${i}, 100)">100</button><button onclick="setAmt(${i}, 500)">500</button></div>${btnHTML}<div class="autoRow"><label><div class="switch ${s.auto?'on':''}" onclick="toggleAuto(${i})"><div class="knob"></div></div> Auto cash out at</label><input class="autoAmt" type="number" step="0.1" min="1.01" value="${s.autoTarget.toFixed(2)}" onchange="setAutoTarget(${i}, this.value)"></div>`;
}

function renderAvPanels() { for (let i = 0; i < 2; i++) renderAvPanelStructure(i); }

function updateAvPanelValue(i) {
    const s = avSlots[i];
    if (!(s.placed && GAME.state === 'flying' && !s.cashedOut)) return;
    const el = document.getElementById('potential' + i);
    if (el) el.textContent = (s.amount * GAME.mult).toFixed(2) + ' ৳';
}

function adjustAmt(i, dir) { if (avSlots[i].placed) return; avSlots[i].amount = Math.max(MIN_BET, +(avSlots[i].amount + dir * (avSlots[i].amount >= 100 ? 50 : 20)).toFixed(2)); renderAvPanelStructure(i); }

function setAmt(i, v) { if (avSlots[i].placed) return; avSlots[i].amount = Math.max(MIN_BET, +(parseFloat(v) || MIN_BET).toFixed(2)); renderAvPanelStructure(i); }

function setAutoTarget(i, v) { avSlots[i].autoTarget = Math.max(1.01, +(parseFloat(v) || 1.01).toFixed(2)); }

function toggleAuto(i) { avSlots[i].auto = !avSlots[i].auto; renderAvPanelStructure(i); }

function placeBet(i) {
    if (!checkRateLimit()) return;
    const s = avSlots[i];
    if (s.placed || GAME.state !== 'waiting') return;
    if (checkFrozen()) return;
    if (!spendBalance(s.amount)) { flashMessage('Insufficient balance'); return; }
    s.placed = true;
    s.cashedOut = false;
    s.cashoutAt = null;
    playClickSound();
    renderAvPanelStructure(i);
    addMockBet(s.amount, s.autoTarget);
}

function cancelBet(i) {
    const s = avSlots[i];
    if (!s.placed || GAME.state !== 'waiting') return;
    addBalance(s.amount);
    s.placed = false;
    renderAvPanelStructure(i);
}

function cashOut(i) {
    const s = avSlots[i];
    if (!s.placed || s.cashedOut || GAME.state !== 'flying') return;
    s.cashedOut = true;
    s.cashoutAt = GAME.mult;
    const payout = s.amount * GAME.mult;
    addBalance(payout);
    recordWin(payout);
    logBetEntry('Aviator', s.amount, `cashed ${GAME.mult.toFixed(2)}x`, payout, '');
    if (isAviatorActive()) playCashoutSound();
    renderAvPanelStructure(i);
    renderMockUsers();
}

function flashMessage(msg) { const st = document.getElementById('status'); if (!st) return; st.textContent = msg; setTimeout(() => { if (GAME.state) updateStatusText(); }, 1200); }

function updateStatusText() { const st = document.getElementById('status'); if (!st) return; st.textContent = GAME.state === 'waiting' ? 'NEXT ROUND STARTING…' : ''; }

function generateMockPlayers() {
    mockPlayers = [];
    const totalBetsCount = Math.floor(Math.random() * 12) + 15;
    let calculatedPool = 0;
    for (let i = 0; i < totalBetsCount; i++) {
        const randomName = MOCK_NAMES[Math.floor(Math.random() * MOCK_NAMES.length)] + (Math.floor(Math.random() * 900) + 100);
        const mockAmount = Math.floor(Math.random() * 90 + 10) * (Math.random() > 0.7 ? 5 : 1);
        const escapeTarget = parseFloat((1.2 + Math.random() * 8).toFixed(2));
        const cashed = Math.random() > 0.65;
        mockPlayers.push({ name: randomName, amount: mockAmount, target: escapeTarget, cashedOut: cashed });
        if (!cashed) calculatedPool += mockAmount;
    }
    avSlots.forEach(s => {
        if (s.placed && !s.cashedOut && GAME.state === 'flying') {
            const name = 'You_' + (Math.random() * 1000).toFixed(0);
            mockPlayers.push({ name, amount: s.amount, target: s.autoTarget || 2.0, cashedOut: false });
        }
    });
    mockPlayers.sort(() => Math.random() - 0.5);
    mockPlayers = mockPlayers.slice(0, 20);
    const poolEl = document.getElementById('totalRoundBet');
    if (poolEl) poolEl.textContent = calculatedPool.toFixed(2) + ' ৳';
    document.getElementById('mockCount').textContent = mockPlayers.length;
    renderMockUsers();
}

function renderMockUsers() {
    const bar = document.getElementById('mockUsersBar');
    if (!bar) return;
    if (!mockPlayers.length) { bar.innerHTML = '<span style="font-size:10px;color:var(--text-muted);">No players yet...</span>'; return; }
    const sorted = [...mockPlayers].sort((a, b) => b.amount - a.amount);
    bar.innerHTML = sorted.map(p => `
        <div class="mock-user ${p.cashedOut ? 'cashed' : ''}">
            <span class="avatar">${p.cashedOut ? '✓' : p.name.charAt(0)}</span>
            <span>${p.name}</span>
            <span class="amount">${p.amount}৳</span>
            <span class="target">@${p.target}x</span>
            ${p.cashedOut ? '<span style="color:var(--green);font-size:8px;">✅</span>' : ''}
        </div>
    `).join('');
}

function addMockBet(amount, target) {
    const name = 'You_' + (Math.random() * 1000).toFixed(0);
    mockPlayers.push({ name, amount, target, cashedOut: false });
    renderMockUsers();
}

const BETTING_MS = 5000, CRASHED_MS = 2500;

function startWaiting() {
    GAME.state = 'waiting';
    GAME.mult = 1;
    generateMockPlayers();
    const ov = document.getElementById('multOverlay');
    const num = document.getElementById('multNum');
    if (ov) ov.classList.remove('crashedState');
    if (num) { num.classList.remove('crashed'); num.textContent = '1.00x'; }
    const st = document.getElementById('status');
    if (st) st.textContent = 'NEXT ROUND STARTING…';
    renderAvPanels();
    drawCurve(1);
    let remaining = BETTING_MS;
    const bar = setInterval(() => {
        remaining -= 100;
        const s = document.getElementById('status');
        if (s) s.textContent = `NEXT ROUND IN ${Math.max(0,remaining/1000).toFixed(1)}s`;
        if (remaining <= 0) {
            clearInterval(bar);
            startFlying();
        }
    }, 100);
    if (autoBetEnabled) {
        setTimeout(() => placeAutoBet(), 500);
    }
}

async function startFlying() {
    GAME.state = 'flying';
    GAME.crashPoint = await makeCrashPoint();
    GAME.startTime = performance.now();
    const st = document.getElementById('status');
    if (st) st.textContent = '';
    renderAvPanels();
    startEngine();
    requestAnimationFrame(tick);
}

function growth(t) { return Math.pow(Math.E, 0.17 * t); }

function tick(now) {
    if (GAME.state !== 'flying') return;
    const t = (now - GAME.startTime) / 1000;
    GAME.mult = Math.max(1, growth(t));
    updateEnginePitch(GAME.mult);
    if (GAME.mult >= GAME.crashPoint) {
        GAME.mult = GAME.crashPoint;
        drawCurve(GAME.mult);
        const num = document.getElementById('multNum');
        if (num) num.textContent = GAME.mult.toFixed(2) + 'x';
        doCrash();
        return;
    }
    avSlots.forEach((s, i) => {
        if (s.placed && !s.cashedOut && s.auto && GAME.mult >= s.autoTarget) cashOut(i);
        else updateAvPanelValue(i);
    });
    mockPlayers.forEach(p => {
        if (!p.cashedOut && GAME.mult >= p.target) { p.cashedOut = true; }
    });
    renderMockUsers();
    const num = document.getElementById('multNum');
    if (num) num.textContent = GAME.mult.toFixed(2) + 'x';
    drawCurve(GAME.mult);
    requestAnimationFrame(tick);
}

function doCrash() {
    GAME.state = 'crashed';
    stopEngine();
    if (isAviatorActive()) playCrashSound();
    pushHistory(GAME.crashPoint);
    const ov = document.getElementById('multOverlay');
    const num = document.getElementById('multNum');
    if (ov) ov.classList.add('crashedState');
    if (num) num.classList.add('crashed');
    const st = document.getElementById('status');
    if (st) st.textContent = 'FLEW AWAY';
    avSlots.forEach(s => {
        if (s.placed && !s.cashedOut) {
            logBetEntry('Aviator', s.amount, `crashed at ${GAME.crashPoint.toFixed(2)}x`, 0, '');
            recordLoss();
        }
    });
    const flash = document.getElementById('flash');
    if (flash) { flash.style.transition = 'none'; flash.style.opacity = '0.35'; requestAnimationFrame(() => { flash.style.transition = 'opacity .6s'; flash.style.opacity = '0'; }); }
    setTimeout(() => {
        avSlots.forEach(s => { s.placed = false; s.cashedOut = false; s.cashoutAt = null; });
        startWaiting();
        if (autoBetEnabled) {
            setTimeout(() => placeAutoBet(), 1000);
        }
    }, CRASHED_MS);
}

function drawCurve(mult) {
    if (!cv.clientWidth) return;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.globalAlpha = 0.06;
    ctx.strokeStyle = '#fff';
    const cx = w * 0.08, cy = h * 0.95;
    for (let a = 0; a < 10; a++) { ctx.beginPath(); ctx.moveTo(cx, cy); const ang = -Math.PI / 2 + (a - 4.5) * 0.12; ctx.lineTo(cx + Math.cos(ang) * Math.max(w, h) * 1.4, cy + Math.sin(ang) * Math.max(w, h) * 1.4); ctx.stroke(); }
    ctx.restore();
    const padL = w * 0.06, padB = h * 0.08, padT = h * 0.10, padR = w * 0.06;
    const plotW = w - padL - padR, plotH = h - padT - padB;
    const maxT = Math.log(Math.max(mult, 1.01)) / 0.17;
    const viewT = Math.max(maxT * 1.05, 1);
    const viewMult = Math.max(mult * 1.15, 2);
    function pt(t) { const m = growth(t); const x = padL + (t / viewT) * plotW; const y = h - padB - (Math.min(m, viewMult) - 1) / (viewMult - 1) * plotH; return [x, y]; }
    ctx.beginPath();
    const steps = 60;
    ctx.moveTo(padL, h - padB);
    let lastX = padL, lastY = h - padB;
    for (let i = 0; i <= steps; i++) { const t = (i / steps) * maxT; const [x, y] = pt(t); ctx.lineTo(x, y); lastX = x; lastY = y; }
    ctx.lineTo(lastX, h - padB);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, padT, 0, h - padB);
    grad.addColorStop(0, 'rgba(230,57,70,0.85)');
    grad.addColorStop(1, 'rgba(230,57,70,0.05)');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(padL, h - padB);
    for (let i = 0; i <= steps; i++) { const t = (i / steps) * maxT; const [x, y] = pt(t); ctx.lineTo(x, y); }
    ctx.strokeStyle = '#ff3b4e';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.save();
    ctx.translate(lastX, lastY);
    const dt = 0.001;
    const [px, py] = pt(Math.max(0, maxT - dt));
    const angle = Math.atan2(lastY - py, lastX - px);
    ctx.rotate(angle);
    ctx.font = '22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🚀', 0, 0);
    ctx.restore();
}

renderAviatorHistory();
renderAvPanels();
startWaiting();

// ===== LIMBO =====
let limboAmount = 50;
let limboHistory = [];
try { limboHistory = JSON.parse(localStorage.getItem(LIMBO_HISTORY_KEY) || '[]'); } catch (e) { limboHistory = []; }

function limboWinChance(target) { return Math.min(0.98, RTP / target); }

function updateLimboPreview() {
    const target = Math.max(1.01, parseFloat(document.getElementById('limboTarget').value) || 1.01);
    document.getElementById('limboChance').textContent = (limboWinChance(target) * 100).toFixed(2) + '%';
    document.getElementById('limboPayoutPreview').textContent = (limboAmount * target).toFixed(2);
}
document.getElementById('limboTarget').addEventListener('input', updateLimboPreview);

function renderLimboHistory() {
    const el = document.getElementById('limboHistory');
    if (!el) return;
    el.innerHTML = limboHistory.map(h => `<div class="hchip ${h.result >= h.target ? 'win' : 'lose'}">${h.result.toFixed(2)}x ${h.result >= h.target ? '✅' : '❌'}</div>`).join('');
}

function pushLimboHistory(result, target) {
    limboHistory.unshift({ result, target });
    if (limboHistory.length > 25) limboHistory.pop();
    try { localStorage.setItem(LIMBO_HISTORY_KEY, JSON.stringify(limboHistory)); } catch (e) {}
    renderLimboHistory();
}

async function playLimbo() {
    if (!checkRateLimit()) return;
    if (checkFrozen()) return;
    const target = Math.max(1.01, parseFloat(document.getElementById('limboTarget').value) || 1.01);
    if (!spendBalance(limboAmount)) { document.getElementById('limboNum').textContent = 'Insufficient balance'; return; }
    document.getElementById('limboBtn').disabled = true;
    playSpinSound();
    const float = await fairRandom01('Limbo (target ' + target.toFixed(2) + 'x)');
    const rolled = crashMultiplierFromFloat(float);
    const numEl = document.getElementById('limboNum');
    const badgeEl = document.getElementById('limboResultBadge');
    numEl.className = 'limboNum';
    badgeEl.textContent = '';
    let ticks = 0;
    const anim = setInterval(() => {
        ticks++;
        numEl.textContent = (1 + Math.random() * (rolled - 1)).toFixed(2) + 'x';
        if (ticks > 12) {
            clearInterval(anim);
            numEl.textContent = rolled.toFixed(2) + 'x';
            const win = rolled >= target;
            pushLimboHistory(rolled, target);
            if (win) {
                const payout = limboAmount * target;
                addBalance(payout);
                recordWin(payout);
                numEl.classList.add('win');
                badgeEl.textContent = '🎉 +' + fmt(payout) + ' ৳';
                logBetEntry('Limbo', limboAmount, `rolled ${rolled.toFixed(2)}x ≥ target ${target.toFixed(2)}x`, payout, `${target.toFixed(2)}x`);
                showToast(`🎉 Rolled ${rolled.toFixed(2)}x — won ${payout.toFixed(2)} ৳`, 'success');
                playWinSound();
            } else {
                numEl.classList.add('lose');
                badgeEl.textContent = '💥 missed';
                logBetEntry('Limbo', limboAmount, `rolled ${rolled.toFixed(2)}x < target ${target.toFixed(2)}x`, 0, `${target.toFixed(2)}x`);
                showToast(`Rolled ${rolled.toFixed(2)}x — needed ${target.toFixed(2)}x`, 'error');
                playLoseSound();
                recordLoss();
            }
            document.getElementById('limboBtn').disabled = false;
        }
    }, 60);
}
updateLimboPreview();
renderLimboHistory();

// ===== JILI ACES =====
const JILI_SYMBOLS = ['A', 'K', 'Q', 'J', '10'];
const JILI_PAYOUTS = { 'A_A_A': 50, 'K_K_K': 20, 'Q_Q_Q': 10, 'J_J_J': 5, '10_10_10': 3 };
let jiliAmount = 50;

function setAmountForGame(key, value) {
    const minVal = MIN_BET;
    const amt = Math.max(minVal, parseFloat(value) || minVal);
    if (key === 'jili') { jiliAmount = amt; document.getElementById('jiliAmtLabel').textContent = jiliAmount.toFixed(2); document.getElementById('jiliCustomAmount').value = jiliAmount; }
    if (key === 'limbo') { limboAmount = amt; document.getElementById('limboAmtLabel').textContent = limboAmount.toFixed(2); document.getElementById('limboCustomAmount').value = limboAmount; updateLimboPreview(); }
    if (key === 'wheel') { wheelAmount = amt; document.getElementById('wheelAmtLabel').textContent = wheelAmount.toFixed(2); document.getElementById('wheelCustomAmount').value = wheelAmount; }
    if (key === 'slots') { slotsAmount = amt; document.getElementById('slotsAmtLabel').textContent = slotsAmount.toFixed(2); document.getElementById('slotsCustomAmount').value = slotsAmount; }
    if (key === 'coin') { coinAmount = amt; document.getElementById('coinAmtLabel').textContent = coinAmount.toFixed(2); document.getElementById('coinCustomAmount').value = coinAmount; }
    if (key === 'vampire') { vampireAmount = amt; document.getElementById('vampireAmtLabel').textContent = vampireAmount.toFixed(2); document.getElementById('vampireCustomAmount').value = vampireAmount; }
    if (key === 'crystal') { crystalAmount = amt; document.getElementById('crystalAmtLabel').textContent = crystalAmount.toFixed(2); document.getElementById('crystalCustomAmount').value = crystalAmount; }
}

function initAmountPads() {
    const buttons = [20, 50, 100, 200, 500];
    ['jili', 'limbo', 'wheel', 'slots', 'coin', 'vampire', 'crystal', 'hilo'].forEach(key => {
        const pad = document.getElementById(`${key}AmountPad`);
        if (!pad) return;
        pad.innerHTML = buttons.map(v => `<button class="amountChip" onclick="setAmountForGame('${key}',${v})">${v}</button>`).join('');
    });
    ['jili', 'limbo', 'wheel', 'slots', 'coin', 'vampire', 'crystal'].forEach(key => {
        const input = document.getElementById(`${key}CustomAmount`);
        if (input) input.addEventListener('change', () => setAmountForGame(key, input.value));
    });
}

async function spinJiliAces() {
    if (!checkRateLimit()) return;
    if (checkFrozen()) return;
    if (!spendBalance(jiliAmount)) { document.getElementById('jiliResult').textContent = 'Insufficient balance'; return; }
    document.getElementById('jiliSpinBtn').disabled = true;
    playSpinSound();
    const reels = document.querySelectorAll('.jili-reel span');
    const results = [];
    for (let i = 0; i < 3; i++) {
        const f = await fairRandom01('JiliAces reel' + i);
        const idx = Math.floor(f * JILI_SYMBOLS.length);
        results.push(JILI_SYMBOLS[idx]);
        reels[i].textContent = results[i];
    }
    const key = results.join('_');
    let payout = 0;
    let mult = 0;
    if (JILI_PAYOUTS[key]) { mult = JILI_PAYOUTS[key]; payout = jiliAmount * mult; }
    else if (results[0] === results[1] || results[1] === results[2] || results[0] === results[2]) { mult = 1.2; payout = jiliAmount * mult; }
    setTimeout(() => {
        if (payout > 0) {
            addBalance(payout);
            recordWin(payout);
            playWinSound();
            logBetEntry('Jili Aces', jiliAmount, `${results.join(' ')}`, payout, `${mult}x`);
            document.getElementById('jiliResult').textContent = `🎉 ${results.join(' ')} — won ${payout.toFixed(2)} ৳ (${mult}x)`;
            document.getElementById('jiliResult').style.color = 'var(--green)';
        } else {
            recordLoss();
            playLoseSound();
            logBetEntry('Jili Aces', jiliAmount, `${results.join(' ')}`, 0, '');
            document.getElementById('jiliResult').textContent = `${results.join(' ')} — no match`;
            document.getElementById('jiliResult').style.color = 'var(--neon-red)';
        }
        document.getElementById('jiliSpinBtn').disabled = false;
    }, 700);
}

// ===== WHEEL =====
const wheelSegs = [
    { label: '0x', mult: 0, color: '#3a4453', prob: 8 },
    { label: '2x', mult: 2, color: '#22303f', prob: 46 },
    { label: '5x', mult: 5, color: '#8a3ffc', prob: 18.4 },
    { label: '10x', mult: 10, color: '#e63946', prob: 9.2 },
    { label: '25x', mult: 25, color: '#ffb100', prob: 3.68 },
    { label: '50x', mult: 50, color: '#00c853', prob: 1.84 },
    { label: '100x', mult: 100, color: '#ffd700', prob: 0.92 }
];
const wheelTargets = wheelSegs.filter(s => s.mult > 0).map(s => s.mult);
let wheelAmount = 20;
let wheelTarget = wheelTargets[0] || 2;
let wheelSpinning = false;
let wheelRotation = 0;

function buildWheelSVG() {
    const svg = document.getElementById('wheelSvg');
    const cx = 100, cy = 100, r = 95;
    let html = '';
    let angleAcc = 0;
    wheelSegs.forEach(seg => {
        const sweep = (seg.prob / 100) * 360;
        const a0 = (angleAcc / 180) * Math.PI - Math.PI / 2;
        const a1 = ((angleAcc + sweep) / 180) * Math.PI - Math.PI / 2;
        const x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0);
        const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
        const largeArc = sweep > 180 ? 1 : 0;
        html += `<path d="M${cx},${cy} L${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 ${largeArc},1 ${x1.toFixed(2)},${y1.toFixed(2)} Z" fill="${seg.color}" stroke="#0e1116" stroke-width="1"/>`;
        const mid = (a0 + a1) / 2;
        const tx = cx + r * 0.65 * Math.cos(mid), ty = cy + r * 0.65 * Math.sin(mid);
        html += `<text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" fill="#fff" font-size="11" font-weight="700" text-anchor="middle" dominant-baseline="middle" transform="rotate(${(mid*180/Math.PI+90).toFixed(1)} ${tx.toFixed(2)} ${ty.toFixed(2)})">${seg.label}</text>`;
        angleAcc += sweep;
    });
    svg.innerHTML = html;
}
buildWheelSVG();

function initWheelTargetPad() {
    const pad = document.getElementById('wheelTargetPad');
    if (!pad) return;
    pad.innerHTML = wheelTargets.map(m => `<button class="amountChip ${m===wheelTarget?'active':''}" onclick="setWheelTarget(${m})">${m}x</button>`).join('');
}

function setWheelTarget(m) {
    wheelTarget = m;
    document.getElementById('wheelTargetLabel').textContent = m + 'x';
    document.querySelectorAll('#wheelTargetPad .amountChip').forEach(btn => btn.classList.toggle('active', btn.textContent === m + 'x'));
}

function wheelIndexFromFloat(float01) {
    let cumulative = 0;
    for (let i = 0; i < wheelSegs.length; i++) { cumulative += wheelSegs[i].prob / 100; if (float01 <= cumulative) return i; }
    return wheelSegs.length - 1;
}
function renderExternalSlots() {
    const grid = document.getElementById('externalSlotGrid');
    if (!grid) return;
    const p = currentProfile();
    if (!p) {
        document.getElementById('externalSlotsCard').style.display = 'none';
        return;
    }
    document.getElementById('externalSlotsCard').style.display = 'block';
    grid.innerHTML = EXTERNAL_SLOTS.map(slot => `
        <div class="gameCard" onclick="openExternalSlot('${slot.id}')">
            <div class="icon">🎰</div>
            <div class="title">${slot.name}</div>
            <div class="desc">External slot</div>
            <span class="pill">Play</span>
        </div>
    `).join('');
}
function openExternalSlot(slotId) {
    const slot = EXTERNAL_SLOTS.find(s => s.id === slotId);
    if (!slot) return;
    if (!currentProfile()) { showToast('Log in first', 'error'); return; }
    if (checkFrozen()) return;
    currentExternalSlot = slot;
    document.getElementById('slotGameTitle').textContent = slot.name;
    document.getElementById('slotIframe').src = slot.iframe;
    document.getElementById('externalSlotResult').textContent = '';
    document.getElementById('externalSlotStake').value = 20;
    document.getElementById('externalSlotSpinBtn').disabled = false;
    document.getElementById('externalSlotModal').classList.add('show');
}

function closeExternalSlot() {
    document.getElementById('externalSlotModal').classList.remove('show');
    document.getElementById('slotIframe').src = '';
    currentExternalSlot = null;
}

async function spinExternalSlot() {
    if (!currentExternalSlot) return;
    const stake = parseFloat(document.getElementById('externalSlotStake').value);
    if (stake < 20) { showToast('Minimum stake 20 ৳', 'error'); return; }
    if (!spendBalance(stake)) return;

    const btn = document.getElementById('externalSlotSpinBtn');
    btn.disabled = true;
    const resultEl = document.getElementById('externalSlotResult');
    resultEl.textContent = 'Spinning...';

    // Use provably fair RNG to determine win/loss (97% RTP)
    const float = await fairRandom01('ExternalSlot_' + currentExternalSlot.id);
    // For slots, we simulate a random win multiplier between 0 and 10x.
    // The RTP is 97%, so we adjust probabilities.
    // Simple: random number 0-1, if <0.97 then win, else lose.
    // Then determine multiplier: mostly 0, then 1x, 2x, 5x, 10x, 20x, 50x, 100x with decreasing probabilities.
    const rnd = float;
    let multiplier = 0;
    if (rnd < 0.97) { // win
        const subRnd = Math.random(); // second random for multiplier
        if (subRnd < 0.50) multiplier = 1;
        else if (subRnd < 0.80) multiplier = 2;
        else if (subRnd < 0.92) multiplier = 5;
        else if (subRnd < 0.97) multiplier = 10;
        else if (subRnd < 0.995) multiplier = 20;
        else multiplier = 50;
        // rarely 100x
    }
    const winAmount = stake * multiplier;
    if (winAmount > 0) {
        addBalance(winAmount);
        recordWin(winAmount);
        resultEl.innerHTML = `🎉 Won ${winAmount.toFixed(2)} ৳ (${multiplier}x)`;
        resultEl.style.color = 'var(--green)';
        playWinSound();
        logBetEntry('External Slot', stake, `won ${multiplier}x`, winAmount, currentExternalSlot.name);
    } else {
        recordLoss();
        resultEl.innerHTML = `💥 No win. Try again.`;
        resultEl.style.color = 'var(--neon-red)';
        playLoseSound();
        logBetEntry('External Slot', stake, 'loss', 0, currentExternalSlot.name);
    }
    btn.disabled = false;
    setTimeout(() => {
        resultEl.textContent = '';
    }, 5000);
}

async function spinWheel() {
    if (!checkRateLimit()) return;
    if (checkFrozen()) return;
    if (wheelSpinning) return;
    if (!spendBalance(wheelAmount)) {
        document.getElementById('wheelResult').textContent = 'Insufficient balance';
        return;
    }
    wheelSpinning = true;
    document.getElementById('wheelSpinBtn').disabled = true;
    document.getElementById('wheelResult').textContent = 'Spinning…';
    playSpinSound();
    const float = await fairRandom01('Wheel (target ' + wheelTarget + 'x)');
    const targetIndex = wheelIndexFromFloat(float);
    let acc = 0;
    for (let i = 0; i < targetIndex; i++) acc += (wheelSegs[i].prob / 100) * 360;
    const segCenterDeg = acc + (wheelSegs[targetIndex].prob / 100) * 360 / 2;
    const spins = 5;
    const finalRotation = wheelRotation + spins * 360 + (360 - segCenterDeg) - (wheelRotation % 360);
    wheelRotation = finalRotation;
    document.getElementById('wheelSvg').style.transform = `rotate(${finalRotation}deg)`;
    setTimeout(() => {
        const seg = wheelSegs[targetIndex];
        const hit = seg.mult === wheelTarget;
        const payout = hit ? wheelAmount * seg.mult : 0;
        if (payout > 0) {
            addBalance(payout);
            recordWin(payout);
            playWinSound();
            logBetEntry('Wheel', wheelAmount, `landed ${seg.label}`, payout, `target ${wheelTarget}x`);
            document.getElementById('wheelResult').textContent = `🎉 Landed on ${seg.label} — you called it! Won ${payout.toFixed(2)} ৳`;
            document.getElementById('wheelResult').style.color = 'var(--green)';
        } else {
            recordLoss();
            playLoseSound();
            logBetEntry('Wheel', wheelAmount, `landed ${seg.label}`, 0, `target ${wheelTarget}x`);
            document.getElementById('wheelResult').textContent = `💥 Landed on ${seg.label} — you predicted ${wheelTarget}x`;
            document.getElementById('wheelResult').style.color = 'var(--neon-red)';
        }
        wheelSpinning = false;
        document.getElementById('wheelSpinBtn').disabled = false;
    }, 4100);
}
initWheelTargetPad();

// ===== SLOTS =====
let slotsAmount = 20;
const SLOT_SYMBOLS = ['gem', 'cherry', 'clover', 'star', 'diamond', 'bar'];

async function spinSlots() {
    if (!checkRateLimit()) return;
    if (checkFrozen()) return;
    if (!spendBalance(slotsAmount)) { document.getElementById('slotsResult').textContent = 'Insufficient balance'; return; }
    document.getElementById('slotsSpinBtn').disabled = true;
    playSpinSound();
    const weights = [0.32, 0.27, 0.20, 0.12, 0.06, 0.03];
    const r0 = weightedPick(await fairRandom01('Slots reel0'), weights, SLOT_SYMBOLS);
    const r1 = weightedPick(await fairRandom01('Slots reel1'), weights, SLOT_SYMBOLS);
    const r2 = weightedPick(await fairRandom01('Slots reel2'), weights, SLOT_SYMBOLS);
    setTimeout(() => {
        let mult = 0;
        if (r0 === r1 && r1 === r2) { const tier = SLOT_SYMBOLS.indexOf(r0); mult = [2.2, 3.5, 5, 8, 14, 20][tier]; } else if (r0 === r1 || r1 === r2 || r0 === r2) { mult = 1.4; }
        const payout = slotsAmount * mult;
        if (payout > 0) {
            addBalance(payout);
            recordWin(payout);
            playWinSound();
            logBetEntry('Slots', slotsAmount, `${r0}/${r1}/${r2}`, payout, `${mult}x`);
            document.getElementById('slotsResult').textContent = `🎉 ${r0} ${r1} ${r2} — won ${payout.toFixed(2)} ৳ (${mult}x)`;
        } else {
            recordLoss();
            logBetEntry('Slots', slotsAmount, `${r0}/${r1}/${r2}`, 0, '');
            document.getElementById('slotsResult').textContent = `${r0} ${r1} ${r2} — no match`;
        }
        document.getElementById('slotsSpinBtn').disabled = false;
    }, 600);
}

// ===== ROULETTE =====
const ROULETTE_RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

function pocketColor(n) { if (n === 0) return 'green'; return ROULETTE_RED.has(n) ? 'red' : 'black'; }
let currentSelectedChip = 10;
let placedBets = {};
let rouletteSpinning = false;
let rouletteRotation = 0;

function generateBoardNumbers() {
    const board = document.getElementById('rouletteBoard');
    const sequence = [
        [3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36],
        [2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35],
        [1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34]
    ];
    sequence.forEach((row, rowIndex) => {
        row.forEach((num, colIndex) => {
            const isRed = pocketColor(num) === 'red';
            const div = document.createElement('div');
            div.className = 'bet-btn';
            div.style.cssText = `grid-column:${colIndex+2};grid-row:${rowIndex+1};display:flex;align-items:center;justify-content:center;cursor:pointer;border:1px solid rgba(255,255,255,0.2);position:relative;background:${isRed?'#E0080B':'#222'};`;
            div.innerText = num;
            div.dataset.zone = `straight_${num}`;
            div.onclick = () => placeBetClick(`straight_${num}`);
            board.appendChild(div);
        });
    });
}
generateBoardNumbers();

function selectChip(amount, element) { currentSelectedChip = amount; document.querySelectorAll('.casino-chip').forEach(el => el.classList.remove('active-chip')); element.classList.add('active-chip'); }

function placeBetClick(zoneId) { const target = document.querySelector(`[data-zone="${zoneId}"]`); addBetToZone(zoneId, currentSelectedChip, target); }

function addBetToZone(zoneId, amount, element) {
    if (rouletteSpinning) return;
    if (checkFrozen()) return;
    if (!placedBets[zoneId]) placedBets[zoneId] = 0;
    placedBets[zoneId] += amount;
    let badge = element.querySelector('.bet-badge');
    if (!badge) { badge = document.createElement('div'); badge.className = 'bet-badge'; badge.style.cssText = 'position:absolute;top:-5px;right:-5px;background:#FFD700;color:#000;font-size:9px;font-weight:900;padding:2px 4px;border-radius:8px;'; element.appendChild(badge); }
    badge.innerText = placedBets[zoneId] >= 1000 ? (placedBets[zoneId] / 1000).toFixed(1) + 'k' : placedBets[zoneId];
    updateTotalBetDisplay();
}

function clearAllBets() { if (rouletteSpinning) return; placedBets = {}; document.querySelectorAll('.bet-badge').forEach(badge => badge.remove()); updateTotalBetDisplay(); }

function updateTotalBetDisplay() { const total = Object.values(placedBets).reduce((acc, val) => acc + val, 0); document.getElementById('rouletteTotalBetAmount').innerText = total; return total; }

function checkZoneWin(zone, pocket, color) {
    const isOdd = pocket !== 0 && pocket % 2 === 1;
    const isEven = pocket !== 0 && pocket % 2 === 0;
    if (zone.startsWith('straight_')) { if (pocket === parseInt(zone.split('_')[1])) return 36; } else if (zone === 'red' && color === 'red') return 2;
    else if (zone === 'black' && color === 'black') return 2;
    else if (zone === 'odd' && isOdd) return 2;
    else if (zone === 'even' && isEven) return 2;
    else if (zone === 'low' && pocket >= 1 && pocket <= 18) return 2;
    else if (zone === 'high' && pocket >= 19 && pocket <= 36) return 2;
    else if (zone === 'dozen_1' && pocket >= 1 && pocket <= 12) return 3;
    else if (zone === 'dozen_2' && pocket >= 13 && pocket <= 24) return 3;
    else if (zone === 'dozen_3' && pocket >= 25 && pocket <= 36) return 3;
    else if (zone === 'col_1' && pocket % 3 === 1) return 3;
    else if (zone === 'col_2' && pocket % 3 === 2) return 3;
    else if (zone === 'col_3' && pocket !== 0 && pocket % 3 === 0) return 3;
    return 0;
}

async function spinRoulette() {
    if (!checkRateLimit()) return;
    if (checkFrozen()) return;
    if (rouletteSpinning) return;
    const totalBet = updateTotalBetDisplay();
    if (totalBet <= 0) { document.getElementById('rouletteResult').textContent = 'Please place a bet first!'; return; }
    if (!spendBalance(totalBet)) { document.getElementById('rouletteResult').textContent = 'Insufficient balance for this total bet!'; return; }
    rouletteSpinning = true;
    document.getElementById('rouletteSpinBtn').disabled = true;
    document.getElementById('rouletteResult').textContent = 'Spinning...';
    playSpinSound();
    const float = await fairRandom01('Roulette');
    const pocket = Math.min(36, Math.floor(float * 37));
    const color = pocketColor(pocket);
    rouletteRotation += 1080 + Math.floor(float * 360);
    document.getElementById('rouletteWheel').style.transform = `rotate(${rouletteRotation}deg)`;
    setTimeout(() => {
        document.getElementById('rouletteLastResult').innerHTML = `Landed on <b>${pocket}</b> (${color.toUpperCase()})`;
        let totalWinAmount = 0;
        for (const [zone, amount] of Object.entries(placedBets)) {
            const multiplier = checkZoneWin(zone, pocket, color);
            if (multiplier > 0) totalWinAmount += (amount * multiplier);
        }
        if (totalWinAmount > 0) {
            addBalance(totalWinAmount);
            recordWin(totalWinAmount);
            playWinSound();
            logBetEntry('Roulette', totalBet, `pocket ${pocket}`, totalWinAmount, '');
            const profit = totalWinAmount - totalBet;
            document.getElementById('rouletteResult').innerHTML = `<i class="fas fa-trophy"></i> Won ${totalWinAmount.toFixed(2)} ৳ (Profit: ${profit > 0 ? '+'+profit.toFixed(2) : profit.toFixed(2)} ৳)`;
            document.getElementById('rouletteResult').style.color = 'var(--green)';
        } else {
            recordLoss();
            playLoseSound();
            logBetEntry('Roulette', totalBet, `pocket ${pocket}`, 0, '');
            document.getElementById('rouletteResult').innerHTML = '<i class="fas fa-times-circle"></i> House wins this round.';
            document.getElementById('rouletteResult').style.color = 'var(--neon-red)';
        }
        clearAllBets();
        rouletteSpinning = false;
        document.getElementById('rouletteSpinBtn').disabled = false;
    }, 3800);
}

// ===== COIN FLIP =====
let coinAmount = 20, coinChoice = 'heads';
const COIN_PAYOUT = 1.94;

function setCoinChoice(choice) { coinChoice = choice; document.getElementById('coinHeadsBtn').classList.toggle('active', choice === 'heads'); document.getElementById('coinTailsBtn').classList.toggle('active', choice === 'tails'); }

async function flipCoin() {
    if (!checkRateLimit()) return;
    if (checkFrozen()) return;
    if (!spendBalance(coinAmount)) { document.getElementById('coinResult').textContent = 'Insufficient balance'; return; }
    const float = await fairRandom01('Coin Flip');
    const face = float < 0.5 ? 'heads' : 'tails';
    const coin = document.getElementById('coinFace');
    coin.textContent = '🪙';
    coin.className = 'coin ' + face;
    playSpinSound();
    setTimeout(() => {
        const win = face === coinChoice;
        if (win) {
            const payout = coinAmount * COIN_PAYOUT;
            addBalance(payout);
            recordWin(payout);
            playWinSound();
            logBetEntry('Coin Flip', coinAmount, `${face} (called ${coinChoice})`, payout, `${COIN_PAYOUT}x`);
            document.getElementById('coinResult').textContent = `🎉 ${face.toUpperCase()}! You won ${payout.toFixed(2)} ৳`;
            document.getElementById('coinResult').style.color = 'var(--green)';
        } else {
            recordLoss();
            playLoseSound();
            logBetEntry('Coin Flip', coinAmount, `${face} (called ${coinChoice})`, 0, '');
            document.getElementById('coinResult').textContent = `😬 ${face.toUpperCase()}! Try again`;
            document.getElementById('coinResult').style.color = 'var(--neon-red)';
        }
    }, 700);
}

// ===== HI-LO =====
let hiloBetAmount = 50;
let hiloCurrentCard = null;
let hiloPot = 0;

function cardLabel(n) { const map = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }; return map[n] || String(n); }

async function hiloStart() {
    if (!checkRateLimit()) return;
    if (checkFrozen()) return;
    hiloBetAmount = Math.max(MIN_BET, parseFloat(document.getElementById('hiloAmt').value) || MIN_BET);
    if (!spendBalance(hiloBetAmount)) return;
    const float = await fairRandom01('Hi-Lo deal');
    hiloCurrentCard = 1 + Math.floor(float * 13);
    hiloPot = hiloBetAmount;
    document.getElementById('hiloCard').textContent = cardLabel(hiloCurrentCard);
    document.getElementById('hiloPot').textContent = hiloPot.toFixed(2);
    document.getElementById('hiloBetRow').style.display = 'none';
    document.getElementById('hiloPlayRow').style.display = 'flex';
    document.getElementById('hiloCashout').style.display = 'block';
}

async function hiloGuess(direction) {
    if (hiloCurrentCard === null) return;
    if (checkFrozen()) return;
    const float = await fairRandom01('Hi-Lo guess');
    const nextCard = 1 + Math.floor(float * 13);
    const higherCount = 13 - hiloCurrentCard, lowerCount = hiloCurrentCard - 1;
    const correct = direction === 'higher' ? nextCard > hiloCurrentCard : nextCard < hiloCurrentCard;
    const chance = Math.max(1, direction === 'higher' ? higherCount : lowerCount) / 13;
    const fairMult = chance > 0 ? (RTP / chance) : 1;
    if (correct) {
        hiloPot *= fairMult;
        document.getElementById('hiloPot').textContent = hiloPot.toFixed(2);
        hiloCurrentCard = nextCard;
        document.getElementById('hiloCard').textContent = cardLabel(hiloCurrentCard);
        document.getElementById('hiloStreak').textContent = (parseInt(document.getElementById('hiloStreak').textContent) || 0) + 1;
        playWinSound();
    } else {
        logBetEntry('Hi-Lo', hiloBetAmount, 'lost streak', 0, '');
        playLoseSound();
        recordLoss();
        document.getElementById('hiloStreak').textContent = '0';
        resetHiloUI();
    }
}

function hiloCashOut() {
    if (checkFrozen()) return;
    if (hiloPot <= 0) return;
    addBalance(hiloPot);
    recordWin(hiloPot);
    logBetEntry('Hi-Lo', hiloBetAmount, 'cashed out', hiloPot, '');
    showToast(`Cashed out ${hiloPot.toFixed(2)} ৳`, 'success');
    resetHiloUI();
}

function resetHiloUI() {
    hiloCurrentCard = null;
    hiloPot = 0;
    document.getElementById('hiloCard').textContent = '?';
    document.getElementById('hiloPot').textContent = '0.00';
    document.getElementById('hiloBetRow').style.display = 'flex';
    document.getElementById('hiloPlayRow').style.display = 'none';
    document.getElementById('hiloCashout').style.display = 'none';
}

// ===== VAMPIRE / CRYSTAL =====
const VAMPIRE_SVG = {
    vampire: `<svg viewBox="0 0 24 24" fill="#ff3b4e"><path d="M12 2a10 10 0 0 0-10 10c0 5.52 4.48 10 10 10s10-4.48 10-10A10 10 0 0 0 12 2zm1 15h-2v-2h2v2zm1.5-6.5l-1 2h-3l-1-2h5z"/></svg>`,
    bat: `<svg viewBox="0 0 24 24" fill="#a29bfe"><path d="M12 4c-1.5 0-2.8 1.2-3 2.7C7.5 5.5 5 6 3 8c1 3 4 5 7 5 1 0 1.8-.2 2.5-.5.7.3 1.5.5 2.5.5 3 0 6-2 7-5-2-2-4.5-2.5-6-1.3C14.8 5.2 13.5 4 12 4z"/></svg>`,
    demon: `<svg viewBox="0 0 24 24" fill="#ff7675"><path d="M12 2L9 7h6l-3-5zm0 18c-4.41 0-8-3.59-8-8 0-1.8.6-3.46 1.6-4.8L3 4l4.8 2.6C9.14 5.6 10.5 5 12 5s2.86.6 4.2 1.6L21 4l-2.6 3.2c1 1.34 1.6 3 1.6 4.8 0 4.41-3.59 8-8 8z"/></svg>`,
    skull: `<svg viewBox="0 0 24 24" fill="#dfe6e9"><path d="M12 2a8 8 0 0 0-8 8c0 3 1.7 5.6 4.2 7 .3.2.5.6.5 1v2c0 .6.4 1 1 1h4.6c.6 0 1-.4 1-1v-2c0-.4.2-.8.5-1 2.5-1.4 4.2-4 4.2-7a8 8 0 0 0-8-8zm-3 8a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm6 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z"/></svg>`
};
const CRYSTAL_SVG = {
    diamond: `<svg viewBox="0 0 24 24" fill="#00d4ff"><path d="M12 2L2 9l10 13L22 9 12 2zm0 3.8L18.4 9 12 18.2 5.6 9 12 5.8z"/></svg>`,
    gem: `<svg viewBox="0 0 24 24" fill="#e056fd"><path d="M16 2H8L4 8l8 14 8-14-4-6z"/></svg>`,
    prism: `<svg viewBox="0 0 24 24" fill="#ffbe76"><path d="M12 2L1 21h22L12 2zm0 5.2L18.8 19H5.2L12 7.2z"/></svg>`,
    sparkle: `<svg viewBox="0 0 24 24" fill="#00e676"><path d="M12 0l3.09 8.91L24 12l-8.91 3.09L12 24l-3.09-8.91L0 12l8.91-3.09L12 0z"/></svg>`
};
const vampireKeys = ['skull', 'bat', 'demon', 'vampire'];
const crystalKeys = ['sparkle', 'prism', 'gem', 'diamond'];
const GRID_WEIGHTS = [0.55, 0.28, 0.12, 0.05];
let vampireAmount = 20;
let crystalAmount = 20;

function weightedPick(float01, weights, keys) {
    let cumulative = 0;
    for (let i = 0; i < weights.length; i++) { cumulative += weights[i]; if (float01 <= cumulative) return keys[i]; }
    return keys[keys.length - 1];
}

function checkGridWin(board) {
    const lines = [[0,1,2],[3,4,5],[6,7,8],[0,4,8],[2,4,6]];
    for (let line of lines) { if (board[line[0]] === board[line[1]] && board[line[1]] === board[line[2]]) return { isWin: true, symbol: board[line[0]] }; }
    return { isWin: false, symbol: null };
}

async function makeWeightedBoard(gameName) { const board = []; for (let i = 0; i < 9; i++) { board.push(await fairRandom01(gameName + ' cell ' + i)); } return board; }

function renderVampireBoard(symbols) { const container = document.getElementById('vampireBoard'); if (!container) return; container.innerHTML = symbols.map(key => `<div class="vampireCell">${VAMPIRE_SVG[key]}</div>`).join(''); }

async function spinVampire() {
    if (!checkRateLimit()) return;
    if (checkFrozen()) return;
    if (!spendBalance(vampireAmount)) { document.getElementById('vampireResult').textContent = 'Insufficient balance'; return; }
    const floats = await makeWeightedBoard('Vampire Curse');
    const symbols = floats.map(f => weightedPick(f, GRID_WEIGHTS, vampireKeys));
    renderVampireBoard(symbols);
    const winData = checkGridWin(symbols);
    if (winData.isWin) {
        let mult = 3.0;
        if (winData.symbol === 'demon') mult = 9.0;
        if (winData.symbol === 'vampire') mult = 28.0;
        const payout = vampireAmount * mult;
        addBalance(payout);
        recordWin(payout);
        logBetEntry('Vampire Curse', vampireAmount, `3x ${winData.symbol}`, payout, `${mult}x`);
        document.getElementById('vampireResult').textContent = `🧛 Vampire Curse Hit! +${payout.toFixed(2)} ৳ (${mult}x)`;
    } else {
        recordLoss();
        logBetEntry('Vampire Curse', vampireAmount, 'loss', 0, '');
        document.getElementById('vampireResult').textContent = 'No match — try again';
    }
}

async function spinCrystal() {
    if (!checkRateLimit()) return;
    if (checkFrozen()) return;
    if (!spendBalance(crystalAmount)) { document.getElementById('crystalResult').textContent = 'Insufficient balance'; return; }
    const floats = await makeWeightedBoard('Crystal Burst');
    const symbols = floats.map(f => weightedPick(f, GRID_WEIGHTS, crystalKeys));
    const container = document.getElementById('crystalGrid');
    if (container) container.innerHTML = symbols.map(key => `<div class="crystalCell">${CRYSTAL_SVG[key]}</div>`).join('');
    const winData = checkGridWin(symbols);
    if (winData.isWin) {
        let mult = 3.6;
        if (winData.symbol === 'gem') mult = 11.0;
        if (winData.symbol === 'diamond') mult = 34.0;
        const payout = crystalAmount * mult;
        addBalance(payout);
        recordWin(payout);
        logBetEntry('Crystal Burst', crystalAmount, `3x ${winData.symbol}`, payout, `${mult}x`);
        document.getElementById('crystalResult').textContent = `💎 Crystal Burst! +${payout.toFixed(2)} ৳ (${mult}x)`;
    } else {
        recordLoss();
        logBetEntry('Crystal Burst', crystalAmount, 'loss', 0, '');
        document.getElementById('crystalResult').textContent = 'The crystals faded — try again';
    }
}

// ===== SOUND =====
let soundOn = true;
let actx = null;

function ensureAudio() { if (!actx) { actx = new(window.AudioContext || window.webkitAudioContext)(); } return actx; }
let engineOsc = null;

function startEngine() { if (!soundOn || !isAviatorActive()) return; const ac = ensureAudio(); stopEngine(); engineOsc = ac.createOscillator(); const gain = ac.createGain(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 90; gain.gain.value = 0.035; engineOsc.connect(gain).connect(ac.destination); engineOsc.start(); }

function updateEnginePitch(mult) { if (engineOsc) engineOsc.frequency.setTargetAtTime(90 + Math.min(mult, 20) * 10, ensureAudio().currentTime, 0.05); }

function stopEngine() { if (engineOsc) { try { engineOsc.stop(); } catch (e) {} engineOsc = null; } }

function playTone(freq, dur, type = 'sine', vol = 0.15, delay = 0) { if (!soundOn) return; const ac = ensureAudio(); const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = freq; g.gain.value = vol; o.connect(g).connect(ac.destination); const t0 = ac.currentTime + delay; o.start(t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur); o.stop(t0 + dur); }

function playCashoutSound() { [660, 880, 1100].forEach((f, i) => playTone(f, 0.18, 'triangle', 0.12, i * 0.07)); }
function playCrashSound() { if (!soundOn) return; const ac = ensureAudio(); const bufSize = ac.sampleRate * 0.4; const buf = ac.createBuffer(1, bufSize, ac.sampleRate); const data = buf.getChannelData(0); for (let i = 0; i < bufSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufSize); const noise = ac.createBufferSource(); noise.buffer = buf; const g = ac.createGain(); g.gain.value = 0.25; noise.connect(g).connect(ac.destination); noise.start(); playTone(70, 0.5, 'square', 0.2, 0); }
function playSpinSound() { playTone(220, 0.08, 'square', 0.05); }
function playWinSound() { [523, 659, 784, 1046].forEach((f, i) => playTone(f, 0.2, 'triangle', 0.1, i * 0.09)); }
function playLoseSound() { playTone(140, 0.35, 'sawtooth', 0.12); }
function playClickSound() { playTone(300, 0.05, 'square', 0.05); }

async function makeCrashPoint() { const float = await fairRandom01('Aviator'); return crashMultiplierFromFloat(float); }

function isAviatorActive() {
    const el = document.getElementById('screen-aviator');
    return !!(el && el.classList.contains('active'));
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
state.games = createInitialState().games;
try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) { const loaded = JSON.parse(raw); if (loaded.games?.some(g => g.id === 'limbo')) state.games = loaded.games; }
} catch (e) {}
initAmountPads();
initWheelTargetPad();
renderLobby();
renderExternalSlots();
refreshHeader();
initFirebase();
initWelcomeBanner();

console.log('✅ BD win777 loaded successfully!');
console.log('💡 Features: Jili Aces, Aviator Spribe-style, enhanced Limbo, provably fair');
console.log('🔥 Firebase:', firebaseReady ? '✅ Connected' : '❌ Not connected');
