// ============================================================
//  public/js/user.js — BD win777 player front-end (index /en)
//  Loaded ONLY by index.html. login.html uses login.js,
//  register.html uses register.js. Never mix.
// ============================================================

// ===== CONFIG =====
const MIN_BET      = 20;
const MIN_DEPOSIT  = 200;
const MIN_WITHDRAW = 1000;
const CHAT_API_URL = '/api/chat';
const RESEND_API_URL = '/api/email';
const OTP_API_URL  = '/api/otp';

const AVATARS = ['🦊','🐱','🐶','🐺','🦁','🐯','🐮','🐷','🐸','🐵','🦄','🐲','🐉','🎃','👾','🤖','👻','💀'];

const DEFAULT_PAYMENT_METHODS = {
    bkash:  { name: 'Bkash',  number: '01611684309', enabled: true },
    nagad:  { name: 'Nagad',  number: '01859421049', enabled: true },
    rocket: { name: 'Rocket', number: '01726533579', enabled: true }
};

// ===== GLOBALS =====
let db             = null;
let firebaseReady  = false;
let currentUser    = null;
let currentProfile = () => null;

let profileUnsubscribe       = null;
let notificationsUnsubscribe = null;
let settingsUnsubscribe      = null;
let userNotifications        = [];

let state = {
    authMode:      'login',
    games:         [],
    myRequests:    [],
    adminSettings: {
        allowDeposits:        true,
        allowWithdraws:       true,
        minBet:               MIN_BET,
        referralEnabled:      true,
        referralBonusPercent: 30,
        supportNote:          ''
    }
};

// Deposit-triggered bonus only. No signup/welcome bonus.
let bonusSettings = {
    depositBonusEnabled: true,
    depositBonusPercent: 0,
    minDepositForBonus:  200,
    maxBonusAmount:      2000,
    wageringRequirement: 3
};

let paymentMethods   = { ...DEFAULT_PAYMENT_METHODS };
let maintenanceState = { enabled: false, message: '' };
let rateLimit        = { lastAction: 0, minInterval: 300 };
let activeBalance    = 'main';
let depMode          = 'deposit';
let selectedPayment  = 'bkash';
let pendingAvatar    = null;

// ===== SMALL HELPERS =====
function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c =>
        ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}
function fmt(n) { return Number(n || 0).toFixed(2); }
function setHTML(id, html) { const el = document.getElementById(id); if (el) el.innerHTML = html; }

function showToast(msg, type = 'info') {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast show ' + type;
    clearTimeout(el._hide);
    el._hide = setTimeout(() => el.classList.remove('show'), 3500);
}

function checkRateLimit() {
    const now = Date.now();
    if (now - rateLimit.lastAction < rateLimit.minInterval) {
        showToast('Please wait a moment.', 'error'); return false;
    }
    rateLimit.lastAction = now; return true;
}

function openModal(id)  { const el = document.getElementById(id); if (el) el.classList.add('show'); }
function closeModal(id) { const el = document.getElementById(id); if (el) el.classList.remove('show'); }

function getUrlParam(param) {
    return new URLSearchParams(window.location.search).get(param) || '';
}

async function apiPost(url, body) {
    let token = '';
    try { if (currentUser) token = await currentUser.getIdToken(); } catch (e) {}

    const res = await fetch(url, {
        method:  'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: 'Bearer ' + token } : {})
        },
        body: JSON.stringify(body || {})
    });

    let data = null;
    try { data = await res.json(); } catch (e) {}

    if (!res.ok || (data && data.success === false)) {
        throw new Error((data && (data.error || data.message)) || ('Request failed (HTTP ' + res.status + ')'));
    }
    return data || {};
}

// ===== SETTINGS/GLOBAL =====
function loadGlobalSettings() {
    if (!db) return;
    if (settingsUnsubscribe) { try { settingsUnsubscribe(); } catch (e) {} settingsUnsubscribe = null; }

    settingsUnsubscribe = db.collection('settings').doc('global').onSnapshot(snap => {
        if (!snap.exists) return;
        const d = snap.data();

        if (typeof d.allowDeposits        === 'boolean') state.adminSettings.allowDeposits        = d.allowDeposits;
        if (typeof d.allowWithdraws       === 'boolean') state.adminSettings.allowWithdraws       = d.allowWithdraws;
        if (typeof d.referralEnabled      === 'boolean') state.adminSettings.referralEnabled      = d.referralEnabled;
        if (typeof d.referralBonusPercent === 'number')  state.adminSettings.referralBonusPercent = d.referralBonusPercent;
        if (typeof d.minBet               === 'number')  state.adminSettings.minBet               = d.minBet;
        if (typeof d.supportNote          === 'string')  state.adminSettings.supportNote          = d.supportNote;

        if (typeof d.depositBonusEnabled  === 'boolean') bonusSettings.depositBonusEnabled  = d.depositBonusEnabled;
        if (typeof d.depositBonusPercent  === 'number')  bonusSettings.depositBonusPercent  = d.depositBonusPercent;
        if (typeof d.minDepositForBonus   === 'number')  bonusSettings.minDepositForBonus   = d.minDepositForBonus;
        if (typeof d.maxBonusAmount       === 'number')  bonusSettings.maxBonusAmount       = d.maxBonusAmount;
        if (typeof d.wageringRequirement  === 'number')  bonusSettings.wageringRequirement  = d.wageringRequirement;

        updateBonusUI();
    }, err => console.warn('Settings listener:', err));
}

// ===== FIREBASE INIT =====
function initFirebase() {
    if (typeof firebase === 'undefined') {
        console.warn('Firebase SDK not loaded');
        showToast('Could not connect to Firebase. Please refresh.', 'error');
        return;
    }

    try {
        if (!firebase.apps.length) {
            firebase.initializeApp({
                apiKey:            'AIzaSyBYgC9_4_Sv2Ikqw5I2gKUWYJ-lhAybNRE',
                authDomain:        'kmhiu-2693c.firebaseapp.com',
                projectId:         'kmhiu-2693c',
                storageBucket:     'kmhiu-2693c.firebasestorage.app',
                messagingSenderId: '642375941060',
                appId:             '1:642375941060:web:214540d0a9c1e25bbcc291'
            });
        }

        db = firebase.firestore();
        firebaseReady = true;
        loadGlobalSettings();

        firebase.auth().onAuthStateChanged(user => {
            currentUser = user;

            if (profileUnsubscribe)       { try { profileUnsubscribe(); }       catch (e) {} profileUnsubscribe = null; }
            if (notificationsUnsubscribe) { try { notificationsUnsubscribe(); } catch (e) {} notificationsUnsubscribe = null; }

            if (user) {
                profileUnsubscribe = db.collection('users').doc(user.uid).onSnapshot(snap => {
                    if (!snap.exists) return;
                    const data = snap.data();

                    if (data.status?.banned) {
                        showToast('Account banned: ' + (data.status.banReason || ''), 'error');
                        firebase.auth().signOut(); return;
                    }
                    if (data.status?.frozen) {
                        showToast('Account frozen: ' + (data.status.freezeReason || ''), 'error');
                    }

                    currentProfile = () => data;
                    refreshHeader();
                    renderLobby();
                    renderSettingsModal();
                    updateBonusUI();
                    loadMyRequests();
                    applyMaintenance();
                }, err => console.warn('Profile listener:', err));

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

// ===== LOGOUT =====
function logoutAccount() {
    firebase.auth().signOut().then(() => {
        currentProfile = () => null;
        closeModal('settingsModal');
        closeModal('switchModal');
        showToast('Logged out successfully', 'success');
        renderLobby();
        refreshHeader();
    }).catch(err => showToast('Error logging out: ' + err.message, 'error'));
}

// ===== PROFILE =====
function saveState() {
    if (!firebaseReady || !db || !currentUser) return;
    const p = currentProfile();
    if (!p) return;

    const safe = {};
    ['name','avatar','currency','phone'].forEach(k => {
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

function renderDepositBonusPromo() {
    const el = document.getElementById('lobbyBonusInfo');
    if (!el) return;

    const b = bonusSettings;
    if (!b.depositBonusEnabled || !(b.depositBonusPercent > 0)) {
        el.style.display = 'none'; return;
    }

    el.innerHTML =
        `<i class="fa-solid fa-gift"></i> Deposit <b>${fmt(b.minDepositForBonus)} ৳</b> or more and get a ` +
        `<b>${b.depositBonusPercent}%</b> bonus — up to <b>${fmt(b.maxBonusAmount)} ৳</b>. ` +
        `<span style="opacity:0.8;font-weight:500;">Credited when your deposit is approved.</span>`;
    el.style.display = 'block';
}

function updateBonusUI() {
    const p = currentProfile();

    const indicator = document.getElementById('bonusIndicator');
    const amount    = document.getElementById('bonusAmount');
    if (p && p.bonusBalance > 0) {
        if (indicator) indicator.style.display = 'inline-flex';
        if (amount)    amount.textContent = fmt(p.bonusBalance);
    } else if (indicator) {
        indicator.style.display = 'none';
    }

    const bonusBtn = document.getElementById('bonusBalBtn');
    if (bonusBtn) {
        bonusBtn.textContent = 'Bonus' + (p && p.bonusBalance > 0 ? ' (' + fmt(p.bonusBalance) + ')' : '');
    }

    renderDepositBonusPromo();
}

function getDisplayBalance() {
    const p = currentProfile();
    if (!p) return 0;
    return activeBalance === 'bonus' ? (p.bonusBalance || 0) : (p.balance || 0);
}

function setActiveBalance(b) {
    activeBalance = b;
    document.getElementById('mainBalBtn')?.classList.toggle('active', b === 'main');
    document.getElementById('bonusBalBtn')?.classList.toggle('active', b === 'bonus');
    refreshHeader();
}

function refreshHeader() {
    const p      = currentProfile();
    const nameEl = document.getElementById('whoName');
    const avEl   = document.getElementById('whoAv');
    const balEl  = document.getElementById('balance');

    if (nameEl) nameEl.textContent = p ? (p.name || 'User') : 'Guest';
    if (avEl)   avEl.innerHTML     = (p && p.avatar) || '<i class="fa-solid fa-user"></i>';
    if (balEl) {
        balEl.textContent = fmt(getDisplayBalance()) + ' ৳'
            + (activeBalance === 'bonus' ? ' (Bonus)' : '');
    }

    updateBonusUI();
    applyMaintenance();
}

// ===== EMAIL API =====
async function callResendApi(payload) {
    try {
        const res = await fetch(RESEND_API_URL, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify(payload)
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

async function sendVerificationEmail(toEmail, name, uid) {
    try {
        await callResendApi({ action: 'sendVerification', to: toEmail, name, uid });
        return true;
    } catch (e) {
        showToast('Email error: ' + e.message, 'error');
        return false;
    }
}

// ===== CHAT API =====
async function callChatApi(message) {
    try {
        const res = await fetch(CHAT_API_URL, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ message })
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
    const onboard      = document.getElementById('onboardCard');
    const profilesCard = document.getElementById('profilesCard');
    const gamesCard    = document.getElementById('gamesCard');
    const p            = currentProfile();

    if (!p) {
        if (onboard)      onboard.style.display      = 'block';
        if (profilesCard) profilesCard.style.display = 'none';
        if (gamesCard)    gamesCard.style.display    = 'none';
        return;
    }

    if (onboard)      onboard.style.display      = 'none';
    if (profilesCard) profilesCard.style.display = 'block';
    if (gamesCard)    gamesCard.style.display    = 'block';

    const chipHTML = `
        <div class="profileChip active ${p.role === 'admin' ? 'host' : ''}">
            <div class="av">${esc(p.avatar)}</div>
            <div class="info">
                <div class="nm">${esc(p.name)}</div>
                <div class="bal">Main: ${fmt(p.balance)} ${esc(p.currency || 'BDT')}${p.bonusBalance > 0 ? ' · Bonus: ' + fmt(p.bonusBalance) : ''}</div>
            </div>
        </div>`;

    setHTML('profileRow', chipHTML);
    setHTML('switchProfileRow', `
        <div class="hostNote" style="margin-bottom:10px;">Signed in as <b>${esc(p.email)}</b></div>
        ${chipHTML}
        <button class="betBtn cancel" style="margin-top:12px;" onclick="logoutAccount()">Log out</button>`);

    const userPanel = document.getElementById('userPanel');
    if (userPanel) {
        const historyRows = (p.betHistory || []).slice(0, 8).map(item =>
            `<div class="historyItem"><span>${esc(item.game)} · ${esc(item.result)}</span><span>${fmt(item.amount)} / ${fmt(item.payout)}</span></div>`
        ).join('');

        const status = p.status || {};
        const statusNote = (status.depositFrozen || status.withdrawFrozen || status.frozen)
            ? `<div class="hostNote" style="color:var(--neon-red);">${
                  status.frozen ? '🔒 Account frozen. ' : ''
              }${status.depositFrozen ? 'Deposits restricted. ' : ''}${
                  status.withdrawFrozen ? 'Withdrawals restricted.' : ''
              }</div>`
            : '';

        const bonusInfo = p.bonusBalance > 0
            ? `<div class="hostNote" style="color:var(--gold);"><i class="fa-solid fa-gift"></i> Bonus balance: ${fmt(p.bonusBalance)} ৳` +
              (bonusSettings.wageringRequirement > 0
                  ? ` <span style="color:var(--text-muted);">(${bonusSettings.wageringRequirement}× wagering)</span>`
                  : '') +
              `</div>`
            : '';

        userPanel.innerHTML =
            `<div class="hostNote">Account: ${esc(p.name)} · ${esc(p.email)} · ${esc(p.currency || 'BDT')}</div>
             ${bonusInfo}${statusNote}
             <div class="historyList">${historyRows || '<div class="emptyNote">No bets placed yet.</div>'}</div>`;
    }

    maybeShowVerifyBanner();
    renderGameGrid();
    updateBonusUI();
}

function renderGameGrid() {
    const grid = document.getElementById('gameGrid');
    if (!grid) return;

    const enabledGames = (state.games || []).filter(g => g.enabled !== false);
    const hasLottery   = !!currentProfile();

    if (!enabledGames.length && !hasLottery) {
        grid.innerHTML = '<div class="emptyNote">No games available yet.</div>';
        return;
    }

    let html = '';
    if (hasLottery) {
        html += `

        <div class="gameCard" onclick="plinko()">
                <div class="icon">⏬</div>
                <div class="title">Plinko</div>
                <div class="desc">Chase the Big win</div>
                <span class="pill">Big wins</span>
            </div>
            <div class="gameCard" onclick="aviator()">
                <div class="icon">🚀</div>
                <div class="title">Aviator</div>
                <div class="desc">Reach the sky</div>
                <span class="pill">Big wins</span>
            </div>
            <div class="gameCard" onclick="blackjack()">
                <div class="icon">🃏</div>
                <div class="title">BlackJack</div>
                <div class="desc">Crush the Dealer</div>
                <span class="pill">Big wins</span>
            </div>
            <div class="gameCard" onclick="enterLottery()">
                <div class="icon">🎰</div>
                <div class="title">Lottery</div>
                <div class="desc">Win the prize pool</div>
                <span class="pill">Big wins</span>
            </div>`;
    }

    html += enabledGames.map(g => `
        <div class="gameCard" onclick="enterGame('${esc(g.id)}')">
            <div class="icon">${esc(g.icon || '🎮')}</div>
            <div class="title">${esc(g.title)}</div>
            <div class="desc">${esc(g.desc || 'New game')}</div>
            <span class="pill">${esc(g.id)}</span>
        </div>`).join('');

    grid.innerHTML = html;
}

function goHome() {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById('screen-lobby')?.classList.add('active');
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

function plinko() {
    if (!currentProfile()) { showToast('Log in first', 'error'); return; }
    if (checkFrozen()) return;
    window.location.href = 'games/originals/plinko/';
}

function aviator() {
    if (!currentProfile()) { showToast('Log in first', 'error'); return; }
    if (checkFrozen()) return;
    window.location.href = 'games/originals/aviator/';
}

function blackjack() {
    if (!currentProfile()) { showToast('Log in first', 'error'); return; }
    if (checkFrozen()) return;
    window.location.href = 'games/originals/blackjack/';
}

// ===== SETTINGS MODAL =====
function renderSettingsModal() {
    const p = currentProfile();
    if (!p) return;

    const nameEl = document.getElementById('settingsName');
    const curEl  = document.getElementById('settingsCurrency');
    if (nameEl) nameEl.value = p.name || '';
    if (curEl)  curEl.value  = p.currency || 'BDT';

    const pad = document.getElementById('settingsAvatarPad');
    if (pad) {
        pad.innerHTML = AVATARS.map(a =>
            `<button type="button" class="amountChip ${p.avatar === a ? 'active' : ''}" onclick="pickAvatar('${a}')">${a}</button>`
        ).join('');
    }

    const resendBtn = document.getElementById('resendVerifyBtn');
    if (resendBtn) resendBtn.style.display = p.emailVerified ? 'none' : 'block';

    const statusEl = document.getElementById('emailVerifyStatusNote');
    if (statusEl) {
        statusEl.textContent = p.emailVerified ? '✅ Your email is verified.' : '⚠️ Your email is not verified yet.';
        statusEl.style.color = p.emailVerified ? 'var(--green)' : 'var(--gold)';
    }
}

function pickAvatar(a) {
    pendingAvatar = a;
    document.querySelectorAll('#settingsAvatarPad .amountChip')
        .forEach(btn => btn.classList.toggle('active', btn.textContent === a));
}

function saveProfileSettings() {
    const p = currentProfile();
    if (!p) return;

    const name     = document.getElementById('settingsName')?.value.trim() || '';
    const currency = document.getElementById('settingsCurrency')?.value || 'BDT';
    if (!name) { showToast('Name cannot be empty', 'error'); return; }

    p.name     = name;
    p.currency = currency;
    if (pendingAvatar) { p.avatar = pendingAvatar; pendingAvatar = null; }

    saveState();
    showToast('Profile updated', 'success');
}

function changeAccountPassword() {
    if (!checkRateLimit()) return;
    const pw = document.getElementById('settingsNewPassword')?.value || '';
    if (!pw || pw.length < 6) { showToast('Password must be 6+ chars', 'error'); return; }
    if (!currentUser) return;

    currentUser.updatePassword(pw).then(() => {
        showToast('Password updated', 'success');
        const el = document.getElementById('settingsNewPassword');
        if (el) el.value = '';
    }).catch(err => {
        if (err.code === 'auth/requires-recent-login') {
            showToast('Please log out and back in, then try again.', 'error');
        } else {
            showToast(err.message || 'Could not update password', 'error');
        }
    });
}

// ===== EMAIL VERIFICATION =====
function maybeShowVerifyBanner() {
    const slot = document.getElementById('verifyBannerSlot');
    if (!slot) return;

    const p = currentProfile();
    slot.innerHTML = (p && !p.emailVerified)
        ? `<div class="verifyBanner"><span><i class="fa-solid fa-triangle-exclamation"></i> Please verify your email to unlock deposits and withdrawals.</span><button onclick="resendVerificationEmail()">Resend verification email</button></div>`
        : '';
}

function openEmailVerifyModal() {
    const el = document.getElementById('verifyEmailAddr');
    if (el) el.textContent = currentUser?.email || '';
    openModal('emailVerifyModal');
}

function resendVerificationEmail() {
    if (!checkRateLimit()) return;
    if (!currentUser) return;
    const p = currentProfile();
    if (!p) return;
    if (p.emailVerified) { showToast('Your email is already verified.', 'info'); return; }

    sendVerificationEmail(currentUser.email, p.name, currentUser.uid)
        .then(() => showToast('Verification email sent.', 'success'))
        .catch(err => showToast(err.message || 'Could not send', 'error'));
}

function checkEmailVerifiedNow() {
    if (!currentUser) return;
    db.collection('users').doc(currentUser.uid).get().then(snap => {
        if (!snap.exists) return;
        if (snap.data().emailVerified) {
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
    }).catch(() => showToast('Could not check verification status.', 'error'));
}

// ===== WITHDRAW OTP (server-side) =====
async function sendWithdrawOtp() {
    if (!checkRateLimit()) return;
    const p = currentProfile();
    if (!p || !currentUser) return;

    const btn = document.getElementById('withdrawOtpSendBtn');
    if (btn) btn.disabled = true;

    try {
        await apiPost(OTP_API_URL, { action: 'request', purpose: 'withdraw' });
        showToast('Verification code sent to your email.', 'success');
    } catch (e) {
        showToast(e.message || 'Could not send code.', 'error');
    } finally {
        if (btn) btn.disabled = false;
    }
}

// ===== DEPOSIT / WITHDRAW =====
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

    if (!methods.some(([k]) => k === selectedPayment)) selectedPayment = methods[0][0];

    grid.innerHTML = methods.map(([key, meta]) => `
        <div class="methodCard ${selectedPayment === key ? 'active' : ''}" onclick="selectPaymentMethod('${key}')">
            <i class="fa-solid fa-money-bill-wave"></i> ${esc(meta.name)}
        </div>`).join('');
}

function selectPaymentMethod(method) {
    if (!paymentMethods[method] || paymentMethods[method].enabled === false) {
        showToast('Payment method unavailable', 'error'); return;
    }
    selectedPayment = method;
    renderPayMethodCards();
    renderPaymentGuide();
}

function renderPaymentGuide() {
    const guide = document.getElementById('paymentGuide');
    if (!guide) return;

    const stepsByMethod = {
        bkash:  ['Open bKash app','Choose Send Money','Send to merchant number','Use the exact amount shown','Save the transaction ID'],
        nagad:  ['Open Nagad app','Go to Send Money','Send to merchant number','Confirm the amount','Keep the reference number'],
        rocket: ['Open Rocket app','Select Send Money','Send to merchant number','Enter the exact amount','Copy the transaction reference']
    };

    const meta = paymentMethods[selectedPayment];
    if (!meta) { guide.innerHTML = '<div class="emptyNote">No payment method selected.</div>'; return; }

    const steps = stepsByMethod[selectedPayment] || stepsByMethod.bkash;

    const b = bonusSettings;
    const bonusNote = (b.depositBonusEnabled && b.depositBonusPercent > 0)
        ? `<div class="guideStep" style="border-top:1px solid var(--border);margin-top:10px;padding-top:10px;">
             <b>🎁</b><span>Deposit <b>${fmt(b.minDepositForBonus)} ৳</b> or more and receive a <b>${b.depositBonusPercent}%</b> bonus
             (max <b>${fmt(b.maxBonusAmount)} ৳</b>) — credited to your bonus balance once the deposit is approved.</span>
           </div>`
        : '';

    guide.innerHTML = `
        <div class="adminBadge">${esc(meta.name)} instructions</div>
        <div class="guideStep"><b>1</b><span>Send to <b>${esc(meta.number)}</b> <button type="button" onclick="copyMerchantNumber('${esc(meta.number)}')" style="background:#26303c;border:1px solid var(--border);color:#fff;border-radius:6px;padding:2px 8px;font-size:11px;cursor:pointer;">Copy</button> using the exact amount requested.</span></div>
        <div class="guideStep"><b>2</b><span>${esc(steps[1])}</span></div>
        <div class="guideStep"><b>3</b><span>${esc(steps[2])}</span></div>
        <div class="guideStep"><b>4</b><span>${esc(steps[3])}</span></div>
        <div class="guideStep"><b>5</b><span>${esc(steps[4])}</span></div>
        ${bonusNote}`;
}

function copyMerchantNumber(number) {
    navigator.clipboard?.writeText(number)
        .then(() => showToast('Copied!', 'success'))
        .catch(() => showToast('Could not copy', 'error'));
}

function switchDepTab(mode) {
    depMode = mode;
    document.getElementById('depTabD')?.classList.toggle('active', mode === 'deposit');
    document.getElementById('depTabW')?.classList.toggle('active', mode === 'withdraw');

    const withdrawField    = document.getElementById('withdrawField');
    const withdrawOtpField = document.getElementById('withdrawOtpField');
    const trxField         = document.getElementById('trxField');
    const amountLabel      = document.getElementById('amountLabel');
    const guide            = document.getElementById('paymentGuide');
    const methodGrid       = document.getElementById('payMethodGrid');

    if (withdrawField)    withdrawField.style.display    = mode === 'withdraw' ? 'grid' : 'none';
    if (withdrawOtpField) withdrawOtpField.style.display = mode === 'withdraw' ? 'grid' : 'none';
    if (trxField)         trxField.style.display         = mode === 'deposit'  ? 'grid' : 'none';
    if (amountLabel)      amountLabel.textContent        = mode === 'withdraw' ? 'Withdraw amount (৳)' : 'Amount (৳)';
    if (guide)            guide.style.display            = mode === 'withdraw' ? 'none' : 'grid';
    if (methodGrid)       methodGrid.style.display       = mode === 'withdraw' ? 'none' : 'grid';

    renderPayMethodCards();
    renderPaymentGuide();
}

async function submitDepositRequest() {
    if (!checkRateLimit()) return;

    const amt = parseFloat(document.getElementById('depAmt')?.value);
    const trx = document.getElementById('trxId')?.value.trim() || '';
    if (!amt || amt <= 0) { showToast('Enter a valid amount', 'error'); return; }

    const p = currentProfile();
    if (!p) return;

    if (depMode === 'deposit') {
        if (state.adminSettings.allowDeposits === false) { showToast('Deposits are disabled site-wide.', 'error'); return; }
        if (p.status?.depositFrozen)                     { showToast('Deposits restricted on your account.', 'error'); return; }
        if (!p.emailVerified)                            { showToast('Please verify your email first.', 'error'); openEmailVerifyModal(); return; }
        if (amt < MIN_DEPOSIT)                           { showToast(`Minimum deposit is ${MIN_DEPOSIT} ৳`, 'error'); return; }
        if (!trx)                                        { showToast('Enter a transaction ID', 'error'); return; }
        finalizeRequestSubmit(amt, trx);
        return;
    }

    if (state.adminSettings.allowWithdraws === false) { showToast('Withdrawals are disabled site-wide.', 'error'); return; }
    if (p.status?.withdrawFrozen)                     { showToast('Withdrawals restricted.', 'error'); return; }
    if (!p.emailVerified)                             { showToast('Please verify your email first.', 'error'); openEmailVerifyModal(); return; }
    if (amt < MIN_WITHDRAW)                           { showToast(`Minimum withdrawal is ${MIN_WITHDRAW} ৳`, 'error'); return; }

    const totalBalance = (p.balance || 0) + (p.bonusBalance || 0);
    if (totalBalance < amt) { showToast('Insufficient balance', 'error'); return; }

    const code = document.getElementById('withdrawOtpInput')?.value.trim() || '';
    if (!code) { showToast('Enter the email verification code.', 'error'); return; }

    try {
        await apiPost(OTP_API_URL, { action: 'verify', purpose: 'withdraw', code });
    } catch (e) {
        showToast(e.message || 'Verification failed.', 'error'); return;
    }

    finalizeRequestSubmit(amt, '');
}

function finalizeRequestSubmit(amt, trx) {
    const p = currentProfile();
    if (!p) return;

    db.collection('requests').add({
        uid:            p.uid,
        profileName:    p.name,
        type:           depMode,
        amount:         amt,
        method:         selectedPayment,
        trxId:          depMode === 'deposit' ? trx : '',
        withdrawNumber: document.getElementById('withdrawNumber')?.value.trim() || '',
        status:         'pending',
        createdAt:      Date.now()
    }).then(() => {
        ['depAmt','trxId','withdrawNumber','withdrawOtpInput'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        showToast(`Request submitted: ${depMode} ${fmt(amt)} ৳`, 'success');
        loadMyRequests();
    }).catch(err => showToast(err.message || 'Could not submit', 'error'));
}

function loadMyRequests() {
    const p = currentProfile();
    if (!db || !p) return;

    db.collection('requests').where('uid', '==', p.uid).get().then(snap => {
        const docs = snap.docs
            .map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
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

    el.innerHTML = list.map(r => `
        <div class="reqRow">
            <div class="top">
                <span>${r.type === 'deposit' ? '<i class="fa-solid fa-upload"></i> Deposit' : '<i class="fa-solid fa-download"></i> Withdraw'} <b>${fmt(r.amount)}</b> ৳</span>
                <span style="color:${statusColor[r.status] || 'var(--text-muted)'};font-weight:800;text-transform:capitalize;">${esc(r.status)}</span>
            </div>
            <div class="hostNote">${esc(r.method || '')}${r.trxId ? ' · TX: ' + esc(r.trxId) : ''} · ${new Date(r.createdAt || Date.now()).toLocaleString()}</div>
        </div>`).join('');
}

// ===== NOTIFICATIONS =====
function renderNotifications() {
    const el = document.getElementById('notifList');
    if (!el) return;

    if (!userNotifications.length) {
        el.innerHTML = '<div class="emptyNote">No notifications yet.</div>';
        return;
    }

    el.innerHTML = userNotifications.map(n => `
        <div class="notifItem">
            <span class="badge ${n.type === 'admin' ? 'admin' : 'user'}">${n.type === 'admin' ? '<i class="fas fa-bullhorn"></i>' : '<i class="fas fa-info-circle"></i>'}</span>
            <span class="msg">${esc(n.message)}</span>
            <span class="time">${new Date(n.timestamp).toLocaleString()}</span>
        </div>`).join('');
}

function updateNotifBadge() {
    const badge = document.getElementById('notifBadge');
    if (!badge) return;
    const unread = userNotifications.filter(n => !n.read).length;
    badge.style.display = unread > 0 ? 'flex' : 'none';
    if (unread > 0) badge.textContent = unread;
}

function markAllRead() {
    if (!db || !currentUser) return;
    const unread = userNotifications.filter(n => !n.read);
    if (!unread.length) { showToast('Nothing to mark as read', 'info'); return; }

    const batch = db.batch();
    unread.forEach(n => batch.update(db.collection('notifications').doc(n.id), { read: true }));

    batch.commit().then(() => {
        userNotifications.forEach(n => { n.read = true; });
        renderNotifications();
        updateNotifBadge();
        showToast('All marked read', 'success');
    }).catch(() => showToast('Error', 'error'));
}

function deleteAllNotifications() {
    if (!db || !currentUser) return;
    if (!userNotifications.length) { showToast('No notifications to delete', 'info'); return; }
    if (!confirm('Delete all notifications?')) return;

    const batch = db.batch();
    userNotifications.forEach(n => batch.delete(db.collection('notifications').doc(n.id)));

    batch.commit().then(() => {
        userNotifications = [];
        renderNotifications();
        updateNotifBadge();
        showToast('All deleted', 'success');
    }).catch(() => showToast('Error', 'error'));
}

// ===== FOOTER PAGES =====
const FOOTER_CONTENT = {
    terms: `
        <p><em>Last updated: January 2026</em></p>
        <h4>1. Acceptance of Terms</h4>
        <p>By accessing or using BD win777 ("the Site"), you agree to be bound by these Terms of Service. If you do not agree, please stop using the Site immediately.</p>
        <h4>2. Eligibility</h4>
        <p>You must be at least <strong>18 years old</strong> and legally permitted to participate in online lottery / gaming activities in your jurisdiction.</p>
        <h4>3. Your Account</h4>
        <p>You are responsible for maintaining the confidentiality of your login credentials and for all activity that occurs under your account.</p>
        <h4>4. Deposits &amp; Withdrawals</h4>
        <p>Deposits are processed manually after our team verifies your transaction reference. Withdrawals require email verification. Minimum deposit: <strong>200 ৳</strong>. Minimum withdrawal: <strong>1,000 ৳</strong>.</p>
        <h4>5. Lottery Rules</h4>
        <p>Winners are selected by a provably-fair process (SHA-256 committed seed + HMAC-SHA256 winner selection).</p>
        <h4>6. Prohibited Conduct</h4>
        <ul>
            <li>Using multiple accounts to claim multiple bonuses or free tickets</li>
            <li>Any attempt to exploit bugs or interfere with the fairness engine</li>
            <li>Fraudulent deposits or chargebacks</li>
            <li>Harassment of staff or other players</li>
        </ul>
        <h4>7. Termination</h4>
        <p>BD win777 reserves the right to suspend, freeze, or terminate any account at any time for violations of these Terms.</p>
        <h4>8. Limitation of Liability</h4>
        <p>BD win777 is provided on an "as is" basis.</p>
        <h4>9. Changes to Terms</h4>
        <p>We may update these Terms from time to time.</p>
        <h4>10. Contact</h4>
        <p>Questions? Email <a href="mailto:support@bdwin777.site" style="color:var(--gold);">support@bdwin777.site</a>.</p>
        <p>Questions? Email <a href="mailto:payments@bdwin777.site" style="color:var(--gold);">payments@bdwin777.site</a>.</p>
        <p>Questions? Email <a href="mailto:security@bdwin777.site" style="color:var(--gold);">security@bdwin777.site</a>.</p>
        <p>Questions? Email <a href="mailto:partners@bdwin777.site" style="color:var(--gold);">partners@bdwin777.site</a>.</p>
    `,
    faq: `
        <p>Quick answers to the most common questions.</p>
        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">How do I create an account?</summary>
            <p style="padding:6px 0 10px 14px;color:var(--text-muted);">Click "Register" on the homepage. Choose a username, enter your email, pick a password, and confirm.</p>
        </details>
        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">How do I deposit?</summary>
            <p style="padding:6px 10px 10px 14px;color:var(--text-muted);">Open the wallet icon. Choose Bkash, Nagad, or Rocket. Send the exact amount to the merchant number shown, then paste the transaction ID.</p>
        </details>
        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">How long do withdrawals take?</summary>
            <p style="padding:6px 10px 10px 14px;color:var(--text-muted);">Withdrawals are processed manually. Most are completed within a few hours.</p>
        </details>
        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">Do I get a bonus on deposit?</summary>
            <p style="padding:6px 10px 10px 14px;color:var(--text-muted);">When a deposit bonus is running, depositing at least the advertised minimum earns a percentage bonus credited to your bonus balance once the deposit is approved.</p>
        </details>
        <details style="margin-bottom:10px;">
            <summary style="cursor:pointer;padding:8px 0;font-weight:700;color:var(--text);">How do I earn referral commissions?</summary>
            <p style="padding:6px 10px 10px 14px;color:var(--text-muted);">Only our affiliate partners have referral codes. If you're an affiliate, share your link.</p>
        </details>
    `,
    responsible: `
        <p>Gambling is entertainment — not a way to make money. Please play with money you can afford to lose.</p>
        <h4>Play Responsibly</h4>
        <ul style="padding-left:20px;line-height:1.9;">
            <li>Set a budget before you play, and stick to it.</li>
            <li>Never gamble with money you need for essentials.</li>
            <li>Take frequent breaks.</li>
            <li>Don't gamble to solve financial problems.</li>
        </ul>
        <h4>Get Help</h4>
        <p>Free, confidential support: <a href="https://www.gamblingtherapy.org" target="_blank" rel="noopener" style="color:var(--gold);">gamblingtherapy.org</a></p>
        <h4>Our Commitment</h4>
        <p>BD win777 is strictly 18+. Contact <a href="mailto:support@bdwin777.site" style="color:var(--gold);">support@bdwin777.site</a> if you need help closing or pausing your account.</p>
    `,
    licence: `
        <h4>Fair Play</h4>
        <p>Every lottery on BD win777 uses a <strong>provably-fair</strong> draw process with SHA-256 seed commitments and HMAC-SHA256 winner selection.</p>
        <h4>Data Protection</h4>
        <p>Your account data is stored in Google Firebase (Firestore). All connections are encrypted over HTTPS/TLS.</p>
        <h4>Complaints</h4>
        <p>If you have a complaint, contact <a href="mailto:support@bdwin777.site" style="color:var(--gold);">support@bdwin777.site</a> within 30 days.</p>
        <h4>Age Verification</h4>
        <p>You must be 18 or older to use BD win777.</p>
    `
};

function openFooterPage(page) {
    const titles = {
        terms:       'Terms of Service',
        faq:         'Frequently Asked Questions',
        responsible: 'Responsible Gaming',
        licence:     'Licence & Fair Play'
    };
    const titleEl   = document.getElementById('footerPageTitle');
    const contentEl = document.getElementById('footerPageContent');
    if (titleEl)   titleEl.textContent = titles[page] || 'Page';
    if (contentEl) contentEl.innerHTML = FOOTER_CONTENT[page] || '<p>Page not found.</p>';
    openModal('footerPageModal');
}

// ===== CHAT =====
function toggleChat() {
    const box = document.getElementById('chatBox');
    if (!box) return;
    box.classList.toggle('open');
    if (box.classList.contains('open')) document.getElementById('chatInput')?.focus();
}

async function sendChatMessage() {
    if (!checkRateLimit()) return;

    const input = document.getElementById('chatInput');
    if (!input) return;

    const msg = input.value.trim();
    if (!msg) return;

    const btn      = document.getElementById('chatSendBtn');
    const messages = document.getElementById('chatMessages');
    if (!messages) return;
    if (btn) btn.disabled = true;

    const stamp = new Date().toLocaleTimeString();
    const now   = `<span class="time">${stamp}</span>`;

    const userDiv = document.createElement('div');
    userDiv.className = 'chat-msg user';
    userDiv.innerHTML = esc(msg).replace(/\n/g, '<br>') + now;
    messages.appendChild(userDiv);
    input.value = '';
    messages.scrollTop = messages.scrollHeight;

    const typingDiv = document.createElement('div');
    typingDiv.className = 'chat-msg typing';
    typingDiv.textContent = '✍️ typing...';
    messages.appendChild(typingDiv);
    messages.scrollTop = messages.scrollHeight;

    let replyText;
    try {
        replyText = await callChatApi(msg);
    } catch (e) {
        const fallbacks = [
            'Welcome to BD win777! How can I help you today?',
            'You can deposit via Bkash, Nagad, or Rocket. Check the wallet icon.',
            'Try the Daily Lottery — pick a number and win the pool!',
            'To withdraw, go to wallet → Withdraw → enter amount → verify OTP.'
        ];
        replyText = fallbacks[Math.floor(Math.random() * fallbacks.length)];
        console.warn('Chat API failed, using fallback:', e);
    }

    typingDiv.remove();
    const botDiv = document.createElement('div');
    botDiv.className = 'chat-msg bot';
    botDiv.innerHTML = esc(replyText).replace(/\n/g, '<br>') + now;
    messages.appendChild(botDiv);
    messages.scrollTop = messages.scrollHeight;

    if (btn) btn.disabled = false;
}

// ===== FAIR ENGINE (display only) =====
async function sha256Hex(str) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function hmacSha256Hex(keyHex, msg) {
    const keyBytes = new Uint8Array(keyHex.match(/.{1,2}/g).map(b => parseInt(b, 16)));
    const key      = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig      = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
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
    FAIR.serverSeed     = randomHex(32);
    FAIR.serverSeedHash = await sha256Hex(FAIR.serverSeed);
    FAIR.nonce++;
    return FAIR.serverSeedHash;
}

async function fairResolveRound(gameName) {
    if (!FAIR.serverSeed) await fairCommitRound();
    const hex    = await hmacSha256Hex(FAIR.serverSeed, `${FAIR.clientSeed}:${FAIR.nonce}`);
    const intVal = parseInt(hex.slice(0, 13), 16);
    const float  = intVal / Math.pow(2, 52);
    const entry  = {
        game: gameName, hash: FAIR.serverSeedHash, seed: FAIR.serverSeed,
        clientSeed: FAIR.clientSeed, nonce: FAIR.nonce, hex, float
    };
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
    const el = document.getElementById('clientSeedInput');
    if (el) el.value = FAIR.clientSeed;
    renderFairLog();
    openModal('fairModal');
}

function updateClientSeed() {
    const v = document.getElementById('clientSeedInput')?.value.trim() || '';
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
    const rehex  = await hmacSha256Hex(e.seed, `${e.clientSeed}:${e.nonce}`);
    const ok     = rehash === e.hash && rehex === e.hex;
    showToast(ok ? 'Verified ✓ — hash and HMAC both match' : 'Verification failed — mismatch detected',
              ok ? 'success' : 'error');
}

function renderFairLog() {
    const el = document.getElementById('fairLog');
    if (!el) return;
    if (!FAIR.log.length) { el.innerHTML = '<div class="emptyNote">No rounds played yet this session.</div>'; return; }

    el.innerHTML = FAIR.log.map((e, i) => `
        <div class="fairLogItem">
            <div class="row"><span>${esc(e.game)}</span><span>nonce ${e.nonce}</span></div>
            <div class="row"><span>Hash (shown before round):</span></div><div>${esc(e.hash)}</div>
            <div class="row"><span>Revealed seed:</span></div><div>${esc(e.seed)}</div>
            <div class="row"><span>Client seed / HMAC output:</span></div><div>${esc(e.clientSeed)} → ${esc(e.hex.slice(0, 24))}…</div>
            <button onclick="verifyFairEntry(${i})" style="margin-top:6px;background:#26303c;border:1px solid var(--border);color:#fff;border-radius:6px;padding:4px 10px;font-size:11px;cursor:pointer;">Re-verify this round</button>
        </div>`).join('');
}

// ===== REFERRAL CLICK TRACKER (affiliate links only) =====
function initReferralClickTracker() {
    const ref = getUrlParam('ref').toUpperCase();
    if (!ref || !db) return;
    try {
        const key = 'refClick_' + ref;
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, '1');
        db.collection('promoCodes').doc(ref)
            .update({ clicks: firebase.firestore.FieldValue.increment(1) })
            .catch(() => {});
    } catch (e) {}
}

// ===== ANNOUNCEMENT BAR =====
function initAnnouncement() {
    if (!firebaseReady || !db) { setTimeout(initAnnouncement, 400); return; }

    db.collection('settings').doc('announcement').onSnapshot(snap => {
        const el = document.getElementById('announcementBar');
        if (!el) return;

        if (!snap.exists || !snap.data().text) {
            el.style.display = 'none'; el.innerHTML = ''; return;
        }

        const d       = snap.data();
        const version = d.updatedAt || 0;

        let dismissed = false;
        try { dismissed = sessionStorage.getItem('announceDismissed_' + version) === '1'; } catch (e) {}
        if (dismissed) { el.style.display = 'none'; return; }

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
        el.style.color      = d.color || '#111';
        el.style.display    = 'flex';
    }, err => console.warn('Announcement listener:', err));
}

function dismissAnnouncement(version) {
    const el = document.getElementById('announcementBar');
    if (el) el.style.display = 'none';
    try { sessionStorage.setItem('announceDismissed_' + version, '1'); } catch (e) {}
}

// ===== MAINTENANCE MODE =====
function applyMaintenance() {
    const isAdmin  = currentProfile()?.role === 'admin';
    const show     = maintenanceState.enabled && !isAdmin;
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
                </div>`;
            document.body.appendChild(overlay);
        }
        const msgEl = document.getElementById('maintenanceMessage');
        if (msgEl) msgEl.textContent = maintenanceState.message || 'We are performing scheduled maintenance. Please check back shortly.';
    } else if (existing) {
        existing.remove();
    }
}

function initMaintenanceCheck() {
    if (!firebaseReady || !db) { setTimeout(initMaintenanceCheck, 400); return; }

    db.collection('settings').doc('maintenance').onSnapshot(snap => {
        maintenanceState = {
            enabled: snap.exists && snap.data().enabled === true,
            message: snap.exists
                ? (snap.data().message || 'We are performing scheduled maintenance. Please check back shortly.')
                : ''
        };
        applyMaintenance();
    }, err => console.warn('Maintenance listener:', err));
}

// ===== WELCOME BANNER (UI announcement, NOT a bonus) =====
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

// ===== BOOT =====
function bootUserUI() {
    const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    bind('depBtn',   () => { if (!currentProfile()) { showToast('Log in first', 'error'); return; } loadMyRequests(); openModal('depModal'); });
    bind('notifBtn', () => openModal('notifModal'));
    bind('fairBtn',  () => openFairnessModal());

    document.querySelectorAll('.modalOverlay').forEach(m => {
        m.addEventListener('click', e => { if (e.target === m) m.classList.remove('show'); });
    });

    const chatInput = document.getElementById('chatInput');
    if (chatInput) chatInput.addEventListener('keydown', e => { if (e.key === 'Enter') sendChatMessage(); });

    renderLobby();
    refreshHeader();
    initFirebase();
    initAnnouncement();
    initMaintenanceCheck();
    initReferralClickTracker();
    initPaymentMethods();
    initWelcomeBanner();

    console.log('✅ BD win777 loaded');
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootUserUI);
} else {
    bootUserUI();
}
