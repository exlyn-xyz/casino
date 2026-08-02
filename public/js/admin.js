// ============================================================
//                     public/js/admin.js
//               (Self-contained – does not need main.js)
// ============================================================

// ===== FIREBASE CONFIG =====
const firebaseConfig = {
    apiKey: 'AIzaSyBYgC9_4_Sv2Ikqw5I2gKUWYJ-lhAybNRE',
    authDomain: 'kmhiu-2693c.firebaseapp.com',
    projectId: 'kmhiu-2693c',
    storageBucket: 'kmhiu-2693c.firebasestorage.app',
    messagingSenderId: '642375941060',
    appId: '1:642375941060:web:214540d0a9c1e25bbcc291'
};

// ===== FIREBASE INIT =====
if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}
const db = firebase.firestore();
let firebaseReady = true;

// ===== SHARED STATE =====
let state = {
    allUsers: [],
    requests: [],
    games: [
        { id: 'aviator', title: 'Aviator', desc: 'Cash out before it flies away', icon: '<i class="fa-solid fa-rocket"></i>', enabled: true },
        { id: 'limbo', title: 'Limbo', desc: 'Pick a target, beat the number', icon: '<i class="fa-solid fa-gauge-high"></i>', enabled: true },
        { id: 'wheel', title: 'Spin the Wheel', desc: 'Predict the exact segment', icon: '<i class="fa-solid fa-circle-notch"></i>', enabled: true },
        { id: 'slots', title: 'Slots', desc: 'Match three symbols', icon: '<i class="fa-solid fa-slot-machine"></i>', enabled: true },
        { id: 'hilo', title: 'Hi-Lo', desc: 'Guess higher or lower', icon: '<i class="fa-solid fa-clone"></i>', enabled: true },
        { id: 'roulette', title: 'Roulette', desc: 'European single-zero wheel', icon: '<i class="fa-solid fa-dice"></i>', enabled: true },
        { id: 'coinflip', title: 'Coin Flip', desc: 'Heads or tails for a quick win', icon: '<i class="fa-solid fa-coins"></i>', enabled: true },
        { id: 'vampire', title: 'Vampire Curse', desc: 'Match dark symbols', icon: '<i class="fa-solid fa-bat"></i>', enabled: true },
        { id: 'crystal', title: 'Crystal Burst', desc: 'Shatter a crystal combo', icon: '<i class="fa-solid fa-gem"></i>', enabled: true }
    ],
    adminSettings: { referralEnabled: true, referralBonusPercent: 30, allowDeposits: true, allowWithdraws: true, minBet: 20, supportNote: '' },
    currentProfile: null
};

let bonusSettings = {
    welcomeBonusEnabled: true,
    welcomeBonusAmount: 100,
    depositBonusEnabled: true,
    depositBonusPercent: 50,
    minDepositForBonus: 200,
    maxBonusAmount: 2000,
    wageringRequirement: 5
};

let rateLimitState = {
    enabled: true,
    perMinute: 10,
    cooldown: 3
};

const MIN_BET = 20;
const STORE_KEY = 'bdwin_gameCatalog';

let adminInitialized = false;
let currentUser = null;

// ===== HELPERS =====
function fmt(n) {
    return (n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function slugify(text) {
    return (text || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

function showToast(msg, type = 'info') {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.className = `toast show ${type}`;
    clearTimeout(window.toastTimer);
    window.toastTimer = setTimeout(() => { t.className = 'toast'; }, 3000);
}

// ===== ADMIN LOGIN =====
async function adminLogin() {
    const email = document.getElementById('adminLoginEmail').value.trim();
    const password = document.getElementById('adminLoginPassword').value;
    const errorEl = document.getElementById('adminLoginError');

    if (!email || !password) {
        errorEl.textContent = 'Please enter email and password.';
        return;
    }

    errorEl.textContent = '';
    document.getElementById('loginForm').style.display = 'none';
    document.getElementById('adminLoadingState').style.display = 'block';

    try {
        const cred = await firebase.auth().signInWithEmailAndPassword(email, password);
        const userDoc = await db.collection('users').doc(cred.user.uid).get();
        if (userDoc.exists && userDoc.data().role === 'admin') {
            showToast('Welcome Admin!', 'success');
        } else {
            errorEl.textContent = 'You are not authorized as admin.';
            document.getElementById('loginForm').style.display = 'block';
            document.getElementById('adminLoadingState').style.display = 'none';
            firebase.auth().signOut();
        }
    } catch (err) {
        errorEl.textContent = err.message || 'Login failed.';
        document.getElementById('loginForm').style.display = 'block';
        document.getElementById('adminLoadingState').style.display = 'none';
    }
}

function adminLogout() {
    firebase.auth().signOut().then(() => {
        window.location.reload();
    });
}

// ===== INIT ADMIN PANEL =====
function initAdminPanel() {
    if (adminInitialized) return;
    const user = firebase.auth().currentUser;
    if (!user) {
        document.getElementById('adminLoginScreen').style.display = 'flex';
        document.getElementById('adminMainPanel').style.display = 'none';
        return;
    }
    currentUser = user;
    db.collection('users').doc(user.uid).get().then(doc => {
        if (doc.exists && doc.data().role === 'admin') {
            state.currentProfile = doc.data();
            document.getElementById('adminLoginScreen').style.display = 'none';
            document.getElementById('adminMainPanel').style.display = 'block';
            document.getElementById('adminName').textContent = doc.data().name || 'Admin';

            loadAllUsersForAdmin();
            loadRequestsForAdmin();
            renderAdminGames();
            renderSiteSettingsForm();
            renderBonusSettingsForm();
            renderRateLimitForm();
            populateUserSelect();
            renderAdminOverview();

            adminInitialized = true;
        } else {
            document.getElementById('adminLoginScreen').style.display = 'flex';
            document.getElementById('adminMainPanel').style.display = 'none';
            firebase.auth().signOut();
            showToast('Access denied. Admin only.', 'error');
        }
    }).catch(err => {
        console.error('Admin check error:', err);
        document.getElementById('adminLoginScreen').style.display = 'flex';
        document.getElementById('adminMainPanel').style.display = 'none';
    });
}

// ===== AUTH STATE LISTENER =====
firebase.auth().onAuthStateChanged((user) => {
    if (user) {
        initAdminPanel();
    } else {
        document.getElementById('adminLoginScreen').style.display = 'flex';
        document.getElementById('adminMainPanel').style.display = 'none';
        document.getElementById('loginForm').style.display = 'block';
        document.getElementById('adminLoadingState').style.display = 'none';
        adminInitialized = false;
        currentUser = null;
    }
});

// ===== LOAD USERS =====
function loadAllUsersForAdmin() {
    if (!db) return;
    db.collection('users').get().then(snap => {
        state.allUsers = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        renderHostPlayerList();
        renderAdminOverview();
        populateUserSelect();
    }).catch(err => {
        console.warn('Could not load users:', err);
        state.allUsers = [];
        renderHostPlayerList();
        renderAdminOverview();
    });
}

// ===== RENDER PLAYER LIST =====
function renderHostPlayerList() {
    const el = document.getElementById('hostPlayerList');
    if (!el) return;
    const query = (document.getElementById('playerSearch')?.value || '').trim().toLowerCase();
    let users = state.allUsers || [];
    if (query) users = users.filter(p => (p.name || '').toLowerCase().includes(query) || (p.email || '').toLowerCase().includes(query));
    if (!users.length) { el.innerHTML = '<div class="emptyNote">No matching players.</div>'; return; }
    el.innerHTML = users.map(p => {
        const s = p.status || {};
        const totalBal = (p.balance || 0) + (p.bonusBalance || 0);
        return `
            <div class="plyRow">
                <div class="ply-header">
                    <span class="ply-name">${p.avatar || '🙂'} ${p.name}${p.role==='admin'?' 👑':''}${s.banned?' 🚫 BANNED':''}${s.frozen?' 🔒 FROZEN':''}</span>
                    <span class="ply-balance">${fmt(totalBal)} ৳${p.bonusBalance > 0 ? ' (+'+fmt(p.bonusBalance)+' bonus)' : ''}</span>
                </div>
                <div class="ply-email">${p.email || ''} · ref: ${p.referralCode||'—'}</div>
                <div class="ply-adjust">
                    <input type="number" id="adj-${p.uid}" placeholder="Amount" step="1">
                    <button onclick="hostAdjust('${p.uid}', parseFloat(document.getElementById('adj-${p.uid}').value)||0)"><i class="fas fa-plus"></i></button>
                    <button onclick="hostAdjust('${p.uid}', -(parseFloat(document.getElementById('adj-${p.uid}').value)||0))"><i class="fas fa-minus"></i></button>
                </div>
                <div class="ply-actions">
                    <button onclick="hostAdjust('${p.uid}', 100)">+100</button>
                    <button onclick="hostAdjust('${p.uid}', 500)">+500</button>
                    <button onclick="hostAdjust('${p.uid}', 1000)">+1000</button>
                    <button onclick="hostReset('${p.uid}')">Reset</button>
                    <button onclick="hostAddBonus('${p.uid}', 50)">+50 Bonus</button>
                    <button onclick="hostAddBonus('${p.uid}', 100)">+100 Bonus</button>
                    <button class="${s.depositFrozen?'ok':'danger'}" onclick="toggleDepositFreeze('${p.uid}', ${!!s.depositFrozen})">${s.depositFrozen?'✅ Unfreeze dep':'🚫 Freeze dep'}</button>
                    <button class="${s.withdrawFrozen?'ok':'danger'}" onclick="toggleWithdrawFreeze('${p.uid}', ${!!s.withdrawFrozen})">${s.withdrawFrozen?'✅ Unfreeze wd':'🚫 Freeze wd'}</button>
                    <button class="${s.banned?'ok':'danger'}" onclick="toggleBan('${p.uid}', ${!!s.banned})">${s.banned?'✅ Unban':'🚫 Ban'}</button>
                    <button class="${s.frozen?'ok':'danger'}" onclick="toggleFreeze('${p.uid}', ${!!s.frozen})">${s.frozen?'✅ Unfreeze':'🔒 Freeze'}</button>
                </div>
            </div>`;
    }).join('');
}

// ===== USER ACTIONS =====
function hostAdjust(uid, amt) {
    if (!amt) { showToast('Enter a non-zero amount', 'error'); return; }
    db.collection('users').doc(uid).get().then(snap => {
        if (!snap.exists) return;
        const bal = Math.max(0, (snap.data().balance || 0) + amt);
        return db.collection('users').doc(uid).update({ balance: bal });
    }).then(() => { showToast('Balance updated', 'success'); loadAllUsersForAdmin(); }).catch(err => showToast('Could not adjust', 'error'));
}

function hostAddBonus(uid, amt) {
    if (!amt) { showToast('Enter a non-zero amount', 'error'); return; }
    db.collection('users').doc(uid).get().then(snap => {
        if (!snap.exists) return;
        const bonus = (snap.data().bonusBalance || 0) + amt;
        return db.collection('users').doc(uid).update({ bonusBalance: bonus });
    }).then(() => { showToast('Bonus added', 'success'); loadAllUsersForAdmin(); }).catch(err => showToast('Could not add bonus', 'error'));
}

function hostReset(uid) {
    db.collection('users').doc(uid).update({ balance: 1000, bonusBalance: 0 })
        .then(() => { showToast('Balance reset', 'success'); loadAllUsersForAdmin(); })
        .catch(err => showToast('Could not reset balance', 'error'));
}

function toggleDepositFreeze(uid, current) { adminSetStatus(uid, 'depositFrozen', !current); }
function toggleWithdrawFreeze(uid, current) { adminSetStatus(uid, 'withdrawFrozen', !current); }
function toggleBan(uid, current) { adminSetStatus(uid, 'banned', !current); }
function toggleFreeze(uid, current) { adminSetStatus(uid, 'frozen', !current); }

function adminSetStatus(uid, field, value) {
    const p = state.allUsers?.find(u => u.uid === uid);
    const reason = prompt(`Reason for ${field} ${value?'on':'off'} for ${p?.name||uid}:`, '');
    if (reason === null) return;
    const update = { status: { [field]: value } };
    if (field === 'banned' && value) update.status.banReason = reason;
    if (field === 'frozen' && value) update.status.freezeReason = reason;
    db.collection('users').doc(uid).set(update, { merge: true }).then(() => {
        showToast('Updated.', 'success');
        loadAllUsersForAdmin();
        pushNotification(uid, `Your account status changed: ${field} ${value ? 'enabled' : 'disabled'}`);
    }).catch(err => showToast('Could not update', 'error'));
}

// ===== REQUESTS =====
function loadRequestsForAdmin() {
    if (!db) return;
    db.collection('requests').where('status', '==', 'pending').get().then(snap => {
        state.requests = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        renderHostRequestList();
        renderAdminOverview();
    }).catch(err => {
        state.requests = [];
        renderHostRequestList();
    });
}

function renderHostRequestList() {
    const list = state.requests.filter(r => r.status === 'pending');
    const el = document.getElementById('hostRequestList');
    if (!el) return;
    if (!list.length) { el.innerHTML = '<div class="emptyNote">No pending requests.</div>'; return; }
    el.innerHTML = list.map(r =>
        `<div class="reqRow">
            <div class="req-header">
                <span><b>${r.profileName}</b> wants to ${r.type} <b style="color:var(--gold)">${fmt(r.amount)}</b> ৳</span>
                <span style="font-size:11px;color:var(--text-muted);">${new Date(r.createdAt||Date.now()).toLocaleString()}</span>
            </div>
            <div class="req-meta">Method: ${r.method || 'n/a'}${r.trxId ? ` · TX: ${r.trxId}` : ''}${r.withdrawNumber ? ` · Number: ${r.withdrawNumber}` : ''}</div>
            <div class="req-actions">
                <button class="approve" onclick="resolveRequest('${r.id}', true)">✅ Approve</button>
                <button class="deny" onclick="resolveRequest('${r.id}', false)">❌ Deny</button>
            </div>
        </div>`
    ).join('');
}

function resolveRequest(id, approve) {
    const reqRef = db.collection('requests').doc(id);
    db.runTransaction(async (tx) => {
        const reqSnap = await tx.get(reqRef);
        if (!reqSnap.exists) return;
        const r = reqSnap.data();
        if (r.status !== 'pending') return;
        if (!approve) { tx.update(reqRef, { status: 'denied' }); return; }
        const userRef = db.collection('users').doc(r.uid);
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists) { tx.update(reqRef, { status: 'denied' }); return; }
        const depositor = userSnap.data();
        const bal = depositor.balance || 0;
        if (r.type === 'deposit') {
            let totalCredit = r.amount;
            const isFirstDeposit = !depositor.referralBonusAwarded;
            let bonusCredit = 0;
            if (depositor.emailVerified && bonusSettings.depositBonusEnabled && r.amount >= bonusSettings.minDepositForBonus) {
                let bonusPct = r.amount * (bonusSettings.depositBonusPercent / 100);
                if (bonusPct > bonusSettings.maxBonusAmount) bonusPct = bonusSettings.maxBonusAmount;
                bonusCredit = bonusPct;
            }
            if (state.adminSettings.referralEnabled && !isFirstDeposit && depositor.referredBy) {
                const referrerRef = db.collection('users').doc(depositor.referredBy);
                const referrerSnap = await tx.get(referrerRef);
                if (referrerSnap.exists) {
                    const referrerBonus = r.amount * ((state.adminSettings.referralBonusPercent || 30) / 100);
                    tx.update(referrerRef, { balance: (referrerSnap.data().balance || 0) + referrerBonus });
                }
                tx.update(userRef, { referralBonusAwarded: true });
            }
            if (isFirstDeposit) { tx.update(userRef, { hasClaimedWelcomeBonus: true }); }
            if (bonusCredit > 0) {
                const currentBonus = depositor.bonusBalance || 0;
                tx.update(userRef, { bonusBalance: currentBonus + bonusCredit });
            }
            tx.update(userRef, { balance: bal + totalCredit });
            tx.update(reqRef, { status: 'approved' });
        } else {
            if (bal < r.amount) { tx.update(reqRef, { status: 'denied' }); return; }
            tx.update(userRef, { balance: bal - r.amount });
            tx.update(reqRef, { status: 'approved' });
        }
    }).then(() => {
        showToast('Request resolved.', 'success');
        loadRequestsForAdmin();
        loadAllUsersForAdmin();
    }).catch(err => showToast(err.message || 'Could not resolve', 'error'));
}

// ===== ADMIN OVERVIEW =====
function renderAdminOverview() {
    const el = document.getElementById('adminOverview');
    if (!el) return;
    const users = state.allUsers || [];
    const totalBalance = users.reduce((sum, u) => sum + (u.balance || 0), 0);
    const totalBonus = users.reduce((sum, u) => sum + (u.bonusBalance || 0), 0);
    const banned = users.filter(u => u.status?.banned).length;
    const frozen = users.filter(u => u.status?.frozen).length;
    const pending = (state.requests || []).filter(r => r.status === 'pending').length;
    el.innerHTML = `
        <div class="stat-card"><div class="number">${users.length}</div><div class="label">Players</div></div>
        <div class="stat-card"><div class="number">${fmt(totalBalance)}</div><div class="label">Total ৳</div></div>
        <div class="stat-card"><div class="number">${fmt(totalBonus)}</div><div class="label">Bonus ৳</div></div>
        <div class="stat-card"><div class="number">${pending}</div><div class="label">Pending</div></div>
        <div class="stat-card"><div class="number">${banned}</div><div class="label">Banned</div></div>
        <div class="stat-card"><div class="number">${frozen}</div><div class="label">Frozen</div></div>
    `;
}

// ===== SITE SETTINGS =====
function renderSiteSettingsForm() {
    const s = state.adminSettings;
    document.getElementById('toggleDeposits').classList.toggle('on', s.allowDeposits !== false);
    document.getElementById('toggleWithdraws').classList.toggle('on', s.allowWithdraws !== false);
    document.getElementById('toggleReferral').classList.toggle('on', s.referralEnabled !== false);
    document.getElementById('settingReferralPct').value = s.referralBonusPercent ?? 30;
    document.getElementById('settingMinBet').value = s.minBet ?? MIN_BET;
    document.getElementById('settingSupportNote').value = s.supportNote || '';
}

function toggleSiteSetting(key) {
    state.adminSettings[key] = state.adminSettings[key] === false ? true : (state.adminSettings[key] === true ? false : !state.adminSettings[key]);
    state.adminSettings[key] = !!state.adminSettings[key];
    renderSiteSettingsForm();
}

function saveGlobalSettings() {
    const payload = {
        allowDeposits: document.getElementById('toggleDeposits').classList.contains('on'),
        allowWithdraws: document.getElementById('toggleWithdraws').classList.contains('on'),
        referralEnabled: document.getElementById('toggleReferral').classList.contains('on'),
        referralBonusPercent: parseInt(document.getElementById('settingReferralPct').value || '30', 10),
        minBet: Math.max(1, parseInt(document.getElementById('settingMinBet').value || String(MIN_BET), 10)),
        supportNote: document.getElementById('settingSupportNote').value.trim()
    };
    db.collection('settings').doc('global').set(payload, { merge: true }).then(() => {
        state.adminSettings = { ...state.adminSettings, ...payload };
        document.getElementById('settingsSaveStatus').textContent = '✅ Saved!';
        showToast('Site settings saved', 'success');
    }).catch(err => showToast('Could not save settings', 'error'));
}

// ===== BONUS SETTINGS =====
function renderBonusSettingsForm() {
    const toggleWelcome = document.getElementById('toggleWelcomeBonus');
    const toggleDeposit = document.getElementById('toggleDepositBonus');
    if (toggleWelcome) toggleWelcome.classList.toggle('on', bonusSettings.welcomeBonusEnabled);
    if (toggleDeposit) toggleDeposit.classList.toggle('on', bonusSettings.depositBonusEnabled);
    document.getElementById('welcomeBonusAmount').value = bonusSettings.welcomeBonusAmount;
    document.getElementById('depositBonusPercent').value = bonusSettings.depositBonusPercent;
    document.getElementById('minDepositForBonus').value = bonusSettings.minDepositForBonus;
    document.getElementById('maxBonusAmount').value = bonusSettings.maxBonusAmount;
    document.getElementById('wageringRequirement').value = bonusSettings.wageringRequirement;
}

function toggleBonusSetting(key) {
    bonusSettings[key] = !bonusSettings[key];
    renderBonusSettingsForm();
}

function saveBonusSettings() {
    const payload = {
        welcomeBonusEnabled: document.getElementById('toggleWelcomeBonus').classList.contains('on'),
        welcomeBonusAmount: parseFloat(document.getElementById('welcomeBonusAmount').value) || 0,
        depositBonusEnabled: document.getElementById('toggleDepositBonus').classList.contains('on'),
        depositBonusPercent: parseFloat(document.getElementById('depositBonusPercent').value) || 0,
        minDepositForBonus: parseFloat(document.getElementById('minDepositForBonus').value) || 0,
        maxBonusAmount: parseFloat(document.getElementById('maxBonusAmount').value) || 0,
        wageringRequirement: parseFloat(document.getElementById('wageringRequirement').value) || 0
    };
    db.collection('settings').doc('global').set(payload, { merge: true })
        .then(() => {
            document.getElementById('bonusSaveStatus').textContent = '✅ Bonus settings saved!';
            showToast('Bonus settings saved', 'success');
        })
        .catch(err => {
            document.getElementById('bonusSaveStatus').textContent = '❌ Error: ' + err.message;
            showToast('Could not save bonus settings', 'error');
        });
}

// ===== RATE LIMIT ADMIN =====
function renderRateLimitForm() {
    document.getElementById('toggleRateLimit').classList.toggle('on', rateLimitState.enabled);
    document.getElementById('rateLimitPerMinute').value = rateLimitState.perMinute;
    document.getElementById('rateLimitCooldown').value = rateLimitState.cooldown;
}

function toggleRateLimit() {
    rateLimitState.enabled = !rateLimitState.enabled;
    renderRateLimitForm();
}

function saveRateLimitSettings() {
    rateLimitState.perMinute = parseInt(document.getElementById('rateLimitPerMinute').value) || 10;
    rateLimitState.cooldown = parseInt(document.getElementById('rateLimitCooldown').value) || 3;
    rateLimitState.enabled = document.getElementById('toggleRateLimit').classList.contains('on');
    document.getElementById('rateLimitSaveStatus').textContent = '✅ Rate limit settings saved!';
    showToast('Rate limit settings saved', 'success');
}

// ===== ADMIN GAMES =====
function renderAdminGames() {
    const el = document.getElementById('hostGameList');
    if (!el) return;
    el.innerHTML = (state.games || []).map(g =>
        `<div class="game-item">
            <div class="game-info">
                <span class="icon">${g.icon || '🎮'}</span>
                <span><b>${g.title}</b> <span style="color:var(--text-muted);font-size:12px;">${g.desc || ''}</span></span>
                <span style="font-size:11px;color:${g.enabled===false?'var(--neon-red)':'var(--neon-green)'};">${g.enabled===false?'Disabled':'Enabled'}</span>
            </div>
            <div class="game-actions">
                <button class="${g.enabled===false?'enable':'disable'}" onclick="toggleGame('${g.id}')">${g.enabled===false?'Enable':'Disable'}</button>
                <button onclick="removeGame('${g.id}')" style="background:var(--red-dark);">Remove</button>
            </div>
        </div>`
    ).join('');
}

function addAdminGame() {
    const name = document.getElementById('adminGameName').value.trim();
    const icon = document.getElementById('adminGameIcon').value.trim() || '🎮';
    const desc = document.getElementById('adminGameDesc').value.trim() || 'Custom game';
    if (!name) return;
    const key = slugify(name) || `game-${Date.now()}`;
    state.games.push({ id: key, title: name, desc, icon, enabled: true });
    saveGameCatalogLocally();
    renderAdminGames();
    document.getElementById('adminGameName').value = '';
    document.getElementById('adminGameIcon').value = '';
    document.getElementById('adminGameDesc').value = '';
    showToast(`Added ${name}`, 'success');
}

function toggleGame(id) {
    const game = state.games.find(g => g.id === id);
    if (!game) return;
    game.enabled = !game.enabled;
    saveGameCatalogLocally();
    renderAdminGames();
}

function removeGame(id) {
    state.games = state.games.filter(g => g.id !== id);
    saveGameCatalogLocally();
    renderAdminGames();
}

function saveGameCatalogLocally() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ games: state.games })); } catch (e) {}
}

// ===== BROADCAST =====
function populateUserSelect() {
    const select = document.getElementById('broadcastTargetSelect');
    if (!select) return;
    select.innerHTML = '<option value="all">All players</option>';
    (state.allUsers || []).forEach(u => {
        const opt = document.createElement('option');
        opt.value = u.uid;
        opt.textContent = u.name + ' (' + u.email + ')';
        select.appendChild(opt);
    });
}

function sendBroadcast() {
    const user = firebase.auth().currentUser;
    if (!user) { showToast('Please login as admin', 'error'); return; }
    const select = document.getElementById('broadcastTargetSelect');
    const msg = document.getElementById('broadcastMessageBox').value.trim();
    if (!msg) { showToast('Enter a message', 'error'); return; }
    const target = select.value;
    if (target === 'all') {
        db.collection('users').get().then(snap => {
            const batch = db.batch();
            snap.docs.forEach(doc => {
                const ref = db.collection('notifications').doc();
                batch.set(ref, { uid: doc.id, message: msg, type: 'admin', timestamp: Date.now(), read: false });
            });
            return batch.commit();
        }).then(() => { showToast('Broadcast sent to all players', 'success'); document.getElementById('broadcastMessageBox').value = ''; })
        .catch(err => showToast('Error sending broadcast', 'error'));
    } else {
        db.collection('notifications').add({ uid: target, message: msg, type: 'admin', timestamp: Date.now(), read: false })
            .then(() => { showToast('Notification sent', 'success'); document.getElementById('broadcastMessageBox').value = ''; })
            .catch(err => showToast('Error sending notification', 'error'));
    }
}

function pushNotification(uid, message) {
    if (!db) return;
    db.collection('notifications').add({ uid, message, type: 'system', timestamp: Date.now(), read: false }).catch(() => {});
}

// ===== TAB SWITCHING =====
function showTab(tabId) {
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
    document.getElementById('tab-' + tabId).classList.add('active');
    document.querySelectorAll('.admin-sidebar li').forEach(li => li.classList.remove('active'));
    document.querySelector(`.admin-sidebar li[data-tab="${tabId}"]`)?.classList.add('active');
}

// ===== INIT ON PAGE LOAD =====
document.addEventListener('DOMContentLoaded', function() {
    document.getElementById('adminLoginScreen').style.display = 'flex';
    document.getElementById('adminMainPanel').style.display = 'none';
});
