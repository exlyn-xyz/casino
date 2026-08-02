// ============================================================
//                     public/js/main.js
// ============================================================

// ===== CONFIGURATION =====
const RESEND_API_URL = '/api/email';
const CHAT_API_URL = '/api/chat';

const firebaseConfig = {
    apiKey: 'AIzaSyBYgC9_4_Sv2Ikqw5I2gKUWYJ-lhAybNRE',
    authDomain: 'kmhiu-2693c.firebaseapp.com',
    projectId: 'kmhiu-2693c',
    storageBucket: 'kmhiu-2693c.firebasestorage.app',
    messagingSenderId: '642375941060',
    appId: '1:642375941060:web:214540d0a9c1e25bbcc291'
};

const HOUSE_EDGE_PERCENT = 3;
const RTP = 1 - HOUSE_EDGE_PERCENT / 100;
const MIN_BET = 20;
const MIN_BET_MESSAGE = 'Minimum bet is 20 ৳';

// ===== GLOBAL VARIABLES =====
let db = null;
let firebaseReady = false;
let currentUser = null;
let unsubscribeUserDoc = null;
let unsubscribeSettingsDoc = null;
let unsubscribeNotifications = null;

let activeBalance = 'main';

// ===== STATE =====
const STORE_KEY = 'bdwin_gameCatalog';
const HISTORY_KEY = 'bdwin_aviatorHistory';
const LIMBO_HISTORY_KEY = 'bdwin_limboHistory';
const AVATARS = ['🦄', '🐯', '🐸', '🐼', '🦊', '🐵', '🐧', '🐶', '🐣', '🐍', '🦖', '🐺', '🐷', '🌼', '🍁', '🐱', '🦁', '🐨', '🐙'];

function createInitialState() {
    return {
        profiles: [],
        allUsers: [],
        requests: [],
        myRequests: [],
        currentProfileId: null,
        authMode: 'login',
        games: [
            { id: 'aviator', title: 'Aviator', desc: 'Cash out before it flies away', icon: '<i class="fa-solid fa-rocket"></i> ', enabled: true },
            { id: 'limbo', title: 'Limbo', desc: 'Pick a target, beat the number', icon: '<i class="fa-solid fa-gauge-high"></i>', enabled: true },
            { id: 'wheel', title: 'Spin the Wheel', desc: 'Predict the exact segment', icon: '<i class="fa-solid fa-circle-notch"></i>', enabled: true },
            { id: 'slots', title: 'Slots', desc: 'Match three symbols', icon: '<i class="fa-solid fa-slot-machine"></i>', enabled: true },
            { id: 'hilo', title: 'Hi-Lo', desc: 'Guess higher or lower', icon: '<i class="fa-solid fa-clone"></i>', enabled: true },
            { id: 'roulette', title: 'Roulette', desc: 'European single-zero wheel', icon: '<i class="fa-solid fa-dice"></i>', enabled: true },
            { id: 'coinflip', title: 'Coin Flip', desc: 'Heads or tails for a quick win', icon: '<i class="fa-solid fa-coins"></i> ', enabled: true },
            { id: 'vampire', title: 'Vampire Curse', desc: 'Match dark symbols', icon: '<i class="fa-solid fa-bat"></i>', enabled: true },
            { id: 'crystal', title: 'Crystal Burst', desc: 'Shatter a crystal combo', icon: '<i class="fa-solid fa-gem"></i>', enabled: true }
        ],
        adminSettings: { referralEnabled: true, referralBonusPercent: 30, allowDeposits: true, allowWithdraws: true, minBet: 20, supportNote: '' }
    };
}
let state = createInitialState();

// ===== RATE LIMITING =====
let rateLimitState = {
    enabled: true,
    perMinute: 10,
    cooldown: 3,
    actions: []
};

function loadRateLimitSettings() {
    try {
        const saved = localStorage.getItem('rateLimitSettings');
        if (saved) {
            const parsed = JSON.parse(saved);
            rateLimitState = { ...rateLimitState, ...parsed };
        }
    } catch (e) {}
}
loadRateLimitSettings();

function isRateLimited() {
    if (!rateLimitState.enabled) return false;
    const now = Date.now();
    rateLimitState.actions = rateLimitState.actions.filter(t => now - t < 60000);
    if (rateLimitState.actions.length >= rateLimitState.perMinute) return true;
    if (rateLimitState.actions.length > 0) {
        const last = rateLimitState.actions[rateLimitState.actions.length - 1];
        if (now - last < rateLimitState.cooldown * 1000) return true;
    }
    return false;
}

function trackAction() {
    rateLimitState.actions.push(Date.now());
    try { localStorage.setItem('rateLimitSettings', JSON.stringify(rateLimitState)); } catch (e) {}
}

function checkRateLimit() {
    if (isRateLimited()) {
        showToast('⏱ Action limit reached. Please wait a moment.', 'error');
        return false;
    }
    trackAction();
    return true;
}

// ===== BONUS SETTINGS =====
let bonusSettings = {
    welcomeBonusEnabled: true,
    welcomeBonusAmount: 100,
    depositBonusEnabled: true,
    depositBonusPercent: 50,
    minDepositForBonus: 200,
    maxBonusAmount: 2000,
    wageringRequirement: 5
};

function loadBonusSettings() {
    try {
        const saved = localStorage.getItem('bonusSettings');
        if (saved) {
            const parsed = JSON.parse(saved);
            bonusSettings = { ...bonusSettings, ...parsed };
        }
    } catch (e) {}
    renderBonusSettingsForm();
}
loadBonusSettings();

function renderBonusSettingsForm() {
    const toggleWelcome = document.getElementById('toggleWelcomeBonus');
    const toggleDeposit = document.getElementById('toggleDepositBonus');
    if (toggleWelcome) toggleWelcome.classList.toggle('on', bonusSettings.welcomeBonusEnabled);
    if (toggleDeposit) toggleDeposit.classList.toggle('on', bonusSettings.depositBonusEnabled);
    const amt = document.getElementById('welcomeBonusAmount');
    if (amt) amt.value = bonusSettings.welcomeBonusAmount;
    const pct = document.getElementById('depositBonusPercent');
    if (pct) pct.value = bonusSettings.depositBonusPercent;
    const minDep = document.getElementById('minDepositForBonus');
    if (minDep) minDep.value = bonusSettings.minDepositForBonus;
    const maxAmt = document.getElementById('maxBonusAmount');
    if (maxAmt) maxAmt.value = bonusSettings.maxBonusAmount;
    const wagReq = document.getElementById('wageringRequirement');
    if (wagReq) wagReq.value = bonusSettings.wageringRequirement;
}

function toggleBonusSetting(key) {
    bonusSettings[key] = !bonusSettings[key];
    renderBonusSettingsForm();
    try { localStorage.setItem('bonusSettings', JSON.stringify(bonusSettings)); } catch (e) {}
}

function saveBonusSettings() {
    bonusSettings.welcomeBonusAmount = parseFloat(document.getElementById('welcomeBonusAmount').value) || 0;
    bonusSettings.depositBonusPercent = parseFloat(document.getElementById('depositBonusPercent').value) || 0;
    bonusSettings.minDepositForBonus = parseFloat(document.getElementById('minDepositForBonus').value) || 0;
    bonusSettings.maxBonusAmount = parseFloat(document.getElementById('maxBonusAmount').value) || 0;
    bonusSettings.wageringRequirement = parseFloat(document.getElementById('wageringRequirement').value) || 0;
    bonusSettings.welcomeBonusEnabled = document.getElementById('toggleWelcomeBonus').classList.contains('on');
    bonusSettings.depositBonusEnabled = document.getElementById('toggleDepositBonus').classList.contains('on');
    try { localStorage.setItem('bonusSettings', JSON.stringify(bonusSettings)); } catch (e) {}
    document.getElementById('bonusSaveStatus').textContent = '✅ Bonus settings saved!';
    showToast('Bonus settings saved', 'success');
}

// ===== LOAD GLOBAL SETTINGS =====
function loadGlobalSettings() {
    if (!db) return;
    if (unsubscribeSettingsDoc) unsubscribeSettingsDoc();
    unsubscribeSettingsDoc = db.collection('settings').doc('global').onSnapshot((snap) => {
        if (snap.exists) {
            const data = snap.data();
            if (data.allowDeposits !== undefined) state.adminSettings.allowDeposits = data.allowDeposits;
            if (data.allowWithdraws !== undefined) state.adminSettings.allowWithdraws = data.allowWithdraws;
            if (data.referralEnabled !== undefined) state.adminSettings.referralEnabled = data.referralEnabled;
            if (data.referralBonusPercent !== undefined) state.adminSettings.referralBonusPercent = data.referralBonusPercent;
            if (data.minBet !== undefined) state.adminSettings.minBet = data.minBet;
            if (data.supportNote !== undefined) state.adminSettings.supportNote = data.supportNote;
            if (data.welcomeBonusEnabled !== undefined) bonusSettings.welcomeBonusEnabled = data.welcomeBonusEnabled;
            if (data.welcomeBonusAmount !== undefined) bonusSettings.welcomeBonusAmount = data.welcomeBonusAmount;
            if (data.depositBonusEnabled !== undefined) bonusSettings.depositBonusEnabled = data.depositBonusEnabled;
            if (data.depositBonusPercent !== undefined) bonusSettings.depositBonusPercent = data.depositBonusPercent;
            if (data.minDepositForBonus !== undefined) bonusSettings.minDepositForBonus = data.minDepositForBonus;
            if (data.maxBonusAmount !== undefined) bonusSettings.maxBonusAmount = data.maxBonusAmount;
            if (data.wageringRequirement !== undefined) bonusSettings.wageringRequirement = data.wageringRequirement;
            if (data.rateLimitEnabled !== undefined) rateLimitState.enabled = data.rateLimitEnabled;
            if (data.rateLimitPerMinute !== undefined) rateLimitState.perMinute = data.rateLimitPerMinute;
            if (data.rateLimitCooldown !== undefined) rateLimitState.cooldown = data.rateLimitCooldown;
            if (document.getElementById('hostModal')?.classList.contains('show')) {
                renderSiteSettingsForm();
                renderBonusSettingsForm();
                renderRateLimitForm();
            }
            updateBonusUI();
        }
    }, (err) => console.warn('Settings listener error:', err));
}

// ===== FIREBASE INIT =====
function initFirebase() {
    if (typeof firebase === 'undefined') {
        showToast('Firebase library not loaded. Please check your connection.', 'error');
        return;
    }
    try {
        if (!firebase.apps.length) {
            firebase.initializeApp(firebaseConfig);
        }
        db = firebase.firestore();
        firebaseReady = true;
        console.log('✅ Firebase initialized successfully');
    } catch (e) {
        console.error('Firebase init error:', e);
        showToast('Could not initialize Firebase: ' + e.message, 'error');
        return;
    }

    loadGlobalSettings();

    firebase.auth().onAuthStateChanged((user) => {
        if (unsubscribeUserDoc) { unsubscribeUserDoc(); unsubscribeUserDoc = null; }
        if (unsubscribeNotifications) { unsubscribeNotifications(); unsubscribeNotifications = null; }

        if (!user) {
            currentUser = null;
            state.currentProfileId = null;
            state.profiles = [];
            renderLobby();
            refreshHeader();
            return;
        }

        currentUser = user;
        unsubscribeUserDoc = db.collection('users').doc(user.uid).onSnapshot((snap) => {
            if (!snap.exists) {
                showToast('Profile not found. Please register again.', 'error');
                firebase.auth().signOut();
                return;
            }
            const profile = snap.data();
            if (profile.status?.banned) {
                showToast('Account banned: ' + (profile.status.banReason || ''), 'error');
                firebase.auth().signOut();
                return;
            }
            if (profile.status?.frozen) {
                showToast('Account frozen: ' + (profile.status.freezeReason || ''), 'error');
            }
            state.profiles = [profile];
            state.currentProfileId = profile.id;
            renderLobby();
            refreshHeader();
            loadMyRequests();
            maybeShowVerifyBanner();
            updateBonusUI();

            if (unsubscribeNotifications) unsubscribeNotifications();
            unsubscribeNotifications = db.collection('notifications').where('uid', '==', profile.uid)
                .limit(20)
                .onSnapshot((snap2) => {
                    let raw = snap2.docs.map(d => ({ id: d.id, ...d.data() }));
                    raw.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
                    userNotifications = raw;
                    renderNotifications();
                    updateNotifBadge();
                }, (err) => { showToast('Notifications error', 'error'); });

            if (profile.role === 'admin') {
                loadAllUsersForAdmin();
                loadRequestsForAdmin();
                populateUserSelect();
            }
        }, (err) => {
            showToast('Error loading account: ' + err.message, 'error');
        });
    });
}

// ===== BALANCE MANAGEMENT =====
function setActiveBalance(type) {
    activeBalance = type;
    document.getElementById('mainBalBtn').classList.toggle('active', type === 'main');
    document.getElementById('bonusBalBtn').classList.toggle('active', type === 'bonus');
    refreshHeader();
}

function getDisplayBalance() {
    const p = currentProfile();
    if (!p) return 0;
    if (activeBalance === 'main') return p.balance || 0;
    return p.bonusBalance || 0;
}

function currentProfile() { return state.profiles.find(p => p.id === state.currentProfileId) || null; }

function fmt(n) { return (n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

function slugify(text) { return (text || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''); }

function showToast(msg, type = 'info') {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.className = `toast show ${type}`;
    clearTimeout(window.toastTimer);
    window.toastTimer = setTimeout(() => { t.className = 'toast'; }, 3000);
}

function refreshHeader() {
    const p = currentProfile();
    if (!p) {
        document.getElementById('whoName').textContent = 'Guest';
        document.getElementById('whoAv').textContent = '🙂';
        document.getElementById('balance').textContent = '0.00 ৳';
        return;
    }
    document.getElementById('whoName').textContent = p.name;
    document.getElementById('whoAv').textContent = p.avatar;
    const displayBal = getDisplayBalance();
    document.getElementById('balance').textContent = fmt(displayBal) + ' ৳' + (activeBalance === 'bonus' ? ' (Bonus)' : '');
}
