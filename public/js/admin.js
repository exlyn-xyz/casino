// ============================================================
// admin.js – Full Admin Panel Logic (self-contained)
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

// ===== INIT FIREBASE =====
if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}
const db = firebase.firestore();

// ===== STATE =====
let adminState = {
    users: [],
    requests: [],
    games: [
        { id: 'aviator', title: 'Aviator', desc: 'Cash out before it flies away', icon: '🚀', enabled: true },
        { id: 'limbo', title: 'Limbo', desc: 'Pick a target, beat the number', icon: '🎯', enabled: true },
        { id: 'wheel', title: 'Spin the Wheel', desc: 'Predict the exact segment', icon: '🎡', enabled: true },
        { id: 'slots', title: 'Slots', desc: 'Match three symbols', icon: '🎰', enabled: true },
        { id: 'hilo', title: 'Hi-Lo', desc: 'Guess higher or lower', icon: '🃏', enabled: true },
        { id: 'roulette', title: 'Roulette', desc: 'European single-zero wheel', icon: '🎲', enabled: true },
        { id: 'coinflip', title: 'Coin Flip', desc: 'Heads or tails for a quick win', icon: '🪙', enabled: true },
        { id: 'vampire', title: 'Vampire Curse', desc: 'Match dark symbols', icon: '🧛', enabled: true },
        { id: 'crystal', title: 'Crystal Burst', desc: 'Shatter a crystal combo', icon: '💎', enabled: true }
    ],
    adminSettings: {
        allowDeposits: true,
        allowWithdraws: true,
        referralEnabled: true,
        referralBonusPercent: 30,
        minBet: 20,
        supportNote: ''
    },
    bonusSettings: {
        welcomeBonusEnabled: true,
        welcomeBonusAmount: 100,
        depositBonusEnabled: true,
        depositBonusPercent: 50,
        minDepositForBonus: 200,
        maxBonusAmount: 2000,
        wageringRequirement: 5
    },
    rateLimit: {
        enabled: true,
        perMinute: 10,
        cooldown: 3
    }
};

const MIN_BET = 20;
const STORE_KEY = 'bdwin_gameCatalog';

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

// ===== LOGIN =====
async function adminLogin() {
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;
    const errorEl = document.getElementById('loginError');

    if (!email || !password) {
        errorEl.textContent = 'Please enter email and password.';
        return;
    }

    errorEl.textContent = '';
    document.querySelector('#loginForm').style.display = 'none';
    document.getElementById('loginLoading').style.display = 'block';

    try {
        const cred = await firebase.auth().signInWithEmailAndPassword(email, password);
        const userDoc = await db.collection('users').doc(cred.user.uid).get();
        if (userDoc.exists && userDoc.data().role === 'admin') {
            showToast('Welcome Admin!', 'success');
        } else {
            errorEl.textContent = 'You are not authorised as admin.';
            document.querySelector('#loginForm').style.display = 'block';
            document.getElementById('loginLoading').style.display = 'none';
            firebase.auth().signOut();
        }
    } catch (err) {
        errorEl.textContent = err.message || 'Login failed.';
        document.querySelector('#loginForm').style.display = 'block';
        document.getElementById('loginLoading').style.display = 'none';
    }
}

function adminLogout() {
    firebase.auth().signOut().then(() => {
        window.location.reload();
    });
}

// ===== AUTH STATE =====
firebase.auth().onAuthStateChanged(async (user) => {
    if (user) {
        try {
            const doc = await db.collection('users').doc(user.uid).get();
            if (doc.exists && doc.data().role === 'admin') {
                document.getElementById('loginOverlay').style.display = 'none';
                document.getElementById('adminPanel').style.display = 'block';
                document.getElementById('adminName').textContent = doc.data().name || 'Admin';
                await loadAllData();
                return;
            }
        } catch (e) {}
        // Not admin or error – logout
        firebase.auth().signOut();
    }
    // Show login
    document.getElementById('loginOverlay').style.display = 'flex';
    document.getElementById('adminPanel').style.display = 'none';
    document.querySelector('#loginForm').style.display = 'block';
    document.getElementById('loginLoading').style.display = 'none';
});

// ===== LOAD ALL DATA =====
async function loadAllData() {
    await Promise.all([
        loadUsers(),
        loadRequests(),
        loadSettings(),
        loadBonusSettings(),
        loadRateLimitSettings(),
        loadGamesFromStorage()
    ]);
    renderDashboard();
    renderUserList();
    renderRequestList();
    renderGameList();
    populateBroadcastTargets();
    updateLastUpdated();
}

// ===== USERS =====
async function loadUsers() {
    try {
        const snap = await db.collection('users').get();
        adminState.users = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (e) {
        adminState.users = [];
        showToast('Could not load users', 'error');
    }
}

function renderUserList() {
    const el = document.getElementById('userList');
    if (!el) return;
    const query = document.getElementById('userSearch')?.value.trim().toLowerCase() || '';
    let users = adminState.users;
    if (query) {
        users = users.filter(u =>
            (u.name || '').toLowerCase().includes(query) ||
            (u.email || '').toLowerCase().includes(query)
        );
    }
    if (!users.length) {
        el.innerHTML = '<div class="empty-state">No users found.</div>';
        return;
    }
    el.innerHTML = users.map(u => {
        const s = u.status || {};
        const totalBal = (u.balance || 0) + (u.bonusBalance || 0);
        const badges = [];
        if (s.banned) badges.push('<span class="badge-status badge-banned">BANNED</span>');
        if (s.frozen) badges.push('<span class="badge-status badge-frozen">FROZEN</span>');
        if (u.role === 'admin') badges.push('<span class="badge-status badge-admin">ADMIN</span>');
        return `
            <div class="user-card">
                <div class="row">
                    <span class="name">${u.avatar || '🙂'} ${u.name} ${badges.join('')}</span>
                    <span class="balance">${fmt(totalBal)} ৳ ${u.bonusBalance > 0 ? '(+'+fmt(u.bonusBalance)+' bonus)' : ''}</span>
                </div>
                <div class="email">${u.email || ''} · ref: ${u.referralCode || '—'}</div>
                <div class="adjust-row">
                    <input type="number" id="adj-${u.uid}" placeholder="Amount" step="1" />
                    <button onclick="adjustBalance('${u.uid}', parseFloat(document.getElementById('adj-${u.uid}').value)||0)"><i class="fas fa-plus"></i></button>
                    <button onclick="adjustBalance('${u.uid}', -(parseFloat(document.getElementById('adj-${u.uid}').value)||0))"><i class="fas fa-minus"></i></button>
                </div>
                <div class="actions">
                    <button onclick="adjustBalance('${u.uid}', 100)">+100</button>
                    <button onclick="adjustBalance('${u.uid}', 500)">+500</button>
                    <button onclick="adjustBalance('${u.uid}', 1000)">+1000</button>
                    <button onclick="resetBalance('${u.uid}')">Reset</button>
                    <button onclick="addBonus('${u.uid}', 50)">+50 Bonus</button>
                    <button onclick="addBonus('${u.uid}', 100)">+100 Bonus</button>
                    <button class="${s.depositFrozen?'success':'danger'}" onclick="toggleDepositFreeze('${u.uid}', ${!!s.depositFrozen})">${s.depositFrozen?'✅ Unfreeze dep':'🚫 Freeze dep'}</button>
                    <button class="${s.withdrawFrozen?'success':'danger'}" onclick="toggleWithdrawFreeze('${u.uid}', ${!!s.withdrawFrozen})">${s.withdrawFrozen?'✅ Unfreeze wd':'🚫 Freeze wd'}</button>
                    <button class="${s.banned?'success':'danger'}" onclick="toggleBan('${u.uid}', ${!!s.banned})">${s.banned?'✅ Unban':'🚫 Ban'}</button>
                    <button class="${s.frozen?'success':'danger'}" onclick="toggleFreeze('${u.uid}', ${!!s.frozen})">${s.frozen?'✅ Unfreeze':'🔒 Freeze'}</button>
                </div>
            </div>
        `;
    }).join('');
}

// ===== USER ACTIONS =====
async function adjustBalance(uid, amt) {
    if (!amt) { showToast('Enter a non-zero amount', 'error'); return; }
    try {
        const snap = await db.collection('users').doc(uid).get();
        if (!snap.exists) return;
        const bal = Math.max(0, (snap.data().balance || 0) + amt);
        await db.collection('users').doc(uid).update({ balance: bal });
        showToast('Balance updated', 'success');
        loadUsers();
        renderUserList();
    } catch (e) {
        showToast('Could not adjust', 'error');
    }
}

async function addBonus(uid, amt) {
    if (!amt) { showToast('Enter a non-zero amount', 'error'); return; }
    try {
        const snap = await db.collection('users').doc(uid).get();
        if (!snap.exists) return;
        const bonus = (snap.data().bonusBalance || 0) + amt;
        await db.collection('users').doc(uid).update({ bonusBalance: bonus });
        showToast('Bonus added', 'success');
        loadUsers();
        renderUserList();
    } catch (e) {
        showToast('Could not add bonus', 'error');
    }
}

async function resetBalance(uid) {
    if (!confirm('Reset balance to 1000 ৳ and remove bonus?')) return;
    try {
        await db.collection('users').doc(uid).update({ balance: 1000, bonusBalance: 0 });
        showToast('Balance reset', 'success');
        loadUsers();
        renderUserList();
    } catch (e) {
        showToast('Could not reset', 'error');
    }
}

async function toggleDepositFreeze(uid, current) { await setStatus(uid, 'depositFrozen', !current); }
async function toggleWithdrawFreeze(uid, current) { await setStatus(uid, 'withdrawFrozen', !current); }
async function toggleBan(uid, current) { await setStatus(uid, 'banned', !current); }
async function toggleFreeze(uid, current) { await setStatus(uid, 'frozen', !current); }

async function setStatus(uid, field, value) {
    const u = adminState.users.find(u => u.uid === uid);
    const reason = prompt(`Reason for ${field} ${value?'on':'off'} for ${u?.name||uid}:`, '');
    if (reason === null) return;
    try {
        const update = { status: { [field]: value } };
        if (field === 'banned' && value) update.status.banReason = reason;
        if (field === 'frozen' && value) update.status.freezeReason = reason;
        await db.collection('users').doc(uid).set(update, { merge: true });
        showToast('Status updated', 'success');
        loadUsers();
        renderUserList();
        // Push notification
        await db.collection('notifications').add({
            uid, message: `Your account status changed: ${field} ${value ? 'enabled' : 'disabled'}`,
            type: 'system', timestamp: Date.now(), read: false
        });
    } catch (e) {
        showToast('Could not update', 'error');
    }
}

// ===== REQUESTS =====
async function loadRequests() {
    try {
        const snap = await db.collection('requests').where('status', '==', 'pending').get();
        adminState.requests = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (e) {
        adminState.requests = [];
        showToast('Could not load requests', 'error');
    }
}

function renderRequestList() {
    const el = document.getElementById('requestList');
    if (!el) return;
    if (!adminState.requests.length) {
        el.innerHTML = '<div class="empty-state">No pending requests.</div>';
        return;
    }
    el.innerHTML = adminState.requests.map(r => `
        <div class="request-card">
            <div class="top">
                <span class="user">${r.profileName}</span>
                <span class="amount">${r.type === 'deposit' ? 'Deposit' : 'Withdraw'} ${fmt(r.amount)} ৳</span>
            </div>
            <div class="meta">Method: ${r.method || 'n/a'} ${r.trxId ? '· TX: '+r.trxId : ''} ${r.withdrawNumber ? '· Number: '+r.withdrawNumber : ''}</div>
            <div class="actions">
                <button class="approve" onclick="resolveRequest('${r.id}', true)">✅ Approve</button>
                <button class="deny" onclick="resolveRequest('${r.id}', false)">❌ Deny</button>
            </div>
        </div>
    `).join('');
}

async function resolveRequest(id, approve) {
    const reqRef = db.collection('requests').doc(id);
    try {
        await db.runTransaction(async (tx) => {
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
                if (depositor.emailVerified && adminState.bonusSettings.depositBonusEnabled && r.amount >= adminState.bonusSettings.minDepositForBonus) {
                    let bonusPct = r.amount * (adminState.bonusSettings.depositBonusPercent / 100);
                    if (bonusPct > adminState.bonusSettings.maxBonusAmount) bonusPct = adminState.bonusSettings.maxBonusAmount;
                    bonusCredit = bonusPct;
                }
                if (adminState.adminSettings.referralEnabled && !isFirstDeposit && depositor.referredBy) {
                    const referrerRef = db.collection('users').doc(depositor.referredBy);
                    const referrerSnap = await tx.get(referrerRef);
                    if (referrerSnap.exists) {
                        const referrerBonus = r.amount * ((adminState.adminSettings.referralBonusPercent || 30) / 100);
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
        });
        showToast('Request resolved.', 'success');
        loadRequests();
        renderRequestList();
        renderDashboard();
    } catch (e) {
        showToast('Could not resolve: ' + e.message, 'error');
    }
}

// ===== SETTINGS =====
async function loadSettings() {
    try {
        const doc = await db.collection('settings').doc('global').get();
        if (doc.exists) {
            adminState.adminSettings = { ...adminState.adminSettings, ...doc.data() };
        }
        renderSettingsForm();
    } catch (e) {}
}

function renderSettingsForm() {
    const s = adminState.adminSettings;
    document.getElementById('toggleDeposits').classList.toggle('on', s.allowDeposits !== false);
    document.getElementById('toggleWithdraws').classList.toggle('on', s.allowWithdraws !== false);
    document.getElementById('toggleReferral').classList.toggle('on', s.referralEnabled !== false);
    document.getElementById('settingReferralPct').value = s.referralBonusPercent ?? 30;
    document.getElementById('settingMinBet').value = s.minBet ?? MIN_BET;
    document.getElementById('settingSupportNote').value = s.supportNote || '';
}

function toggleSetting(key) {
    adminState.adminSettings[key] = !adminState.adminSettings[key];
    renderSettingsForm();
}

async function saveSiteSettings() {
    const payload = {
        allowDeposits: document.getElementById('toggleDeposits').classList.contains('on'),
        allowWithdraws: document.getElementById('toggleWithdraws').classList.contains('on'),
        referralEnabled: document.getElementById('toggleReferral').classList.contains('on'),
        referralBonusPercent: parseInt(document.getElementById('settingReferralPct').value || '30', 10),
        minBet: Math.max(1, parseInt(document.getElementById('settingMinBet').value || String(MIN_BET), 10)),
        supportNote: document.getElementById('settingSupportNote').value.trim()
    };
    try {
        await db.collection('settings').doc('global').set(payload, { merge: true });
        adminState.adminSettings = { ...adminState.adminSettings, ...payload };
        document.getElementById('settingsStatus').textContent = '✅ Saved!';
        document.getElementById('settingsStatus').style.color = 'var(--neon-green)';
        showToast('Site settings saved', 'success');
    } catch (e) {
        document.getElementById('settingsStatus').textContent = '❌ Error: ' + e.message;
        document.getElementById('settingsStatus').style.color = 'var(--neon-red)';
        showToast('Could not save', 'error');
    }
}

// ===== BONUS SETTINGS =====
async function loadBonusSettings() {
    try {
        const doc = await db.collection('settings').doc('global').get();
        if (doc.exists) {
            const data = doc.data();
            if (data.welcomeBonusEnabled !== undefined) adminState.bonusSettings.welcomeBonusEnabled = data.welcomeBonusEnabled;
            if (data.welcomeBonusAmount !== undefined) adminState.bonusSettings.welcomeBonusAmount = data.welcomeBonusAmount;
            if (data.depositBonusEnabled !== undefined) adminState.bonusSettings.depositBonusEnabled = data.depositBonusEnabled;
            if (data.depositBonusPercent !== undefined) adminState.bonusSettings.depositBonusPercent = data.depositBonusPercent;
            if (data.minDepositForBonus !== undefined) adminState.bonusSettings.minDepositForBonus = data.minDepositForBonus;
            if (data.maxBonusAmount !== undefined) adminState.bonusSettings.maxBonusAmount = data.maxBonusAmount;
            if (data.wageringRequirement !== undefined) adminState.bonusSettings.wageringRequirement = data.wageringRequirement;
        }
        renderBonusSettingsForm();
    } catch (e) {}
}

function renderBonusSettingsForm() {
    const b = adminState.bonusSettings;
    document.getElementById('toggleWelcomeBonus').classList.toggle('on', b.welcomeBonusEnabled);
    document.getElementById('toggleDepositBonus').classList.toggle('on', b.depositBonusEnabled);
    document.getElementById('welcomeBonusAmount').value = b.welcomeBonusAmount;
    document.getElementById('depositBonusPercent').value = b.depositBonusPercent;
    document.getElementById('minDepositForBonus').value = b.minDepositForBonus;
    document.getElementById('maxBonusAmount').value = b.maxBonusAmount;
    document.getElementById('wageringRequirement').value = b.wageringRequirement;
}

function toggleBonusSetting(key) {
    adminState.bonusSettings[key] = !adminState.bonusSettings[key];
    renderBonusSettingsForm();
}

async function saveBonusSettings() {
    const payload = {
        welcomeBonusEnabled: document.getElementById('toggleWelcomeBonus').classList.contains('on'),
        welcomeBonusAmount: parseFloat(document.getElementById('welcomeBonusAmount').value) || 0,
        depositBonusEnabled: document.getElementById('toggleDepositBonus').classList.contains('on'),
        depositBonusPercent: parseFloat(document.getElementById('depositBonusPercent').value) || 0,
        minDepositForBonus: parseFloat(document.getElementById('minDepositForBonus').value) || 0,
        maxBonusAmount: parseFloat(document.getElementById('maxBonusAmount').value) || 0,
        wageringRequirement: parseFloat(document.getElementById('wageringRequirement').value) || 0
    };
    try {
        await db.collection('settings').doc('global').set(payload, { merge: true });
        adminState.bonusSettings = { ...adminState.bonusSettings, ...payload };
        document.getElementById('bonusStatus').textContent = '✅ Saved!';
        document.getElementById('bonusStatus').style.color = 'var(--neon-green)';
        showToast('Bonus settings saved', 'success');
    } catch (e) {
        document.getElementById('bonusStatus').textContent = '❌ Error: ' + e.message;
        document.getElementById('bonusStatus').style.color = 'var(--neon-red)';
        showToast('Could not save', 'error');
    }
}

// ===== RATE LIMIT =====
async function loadRateLimitSettings() {
    try {
        const doc = await db.collection('settings').doc('global').get();
        if (doc.exists) {
            const data = doc.data();
            if (data.rateLimitEnabled !== undefined) adminState.rateLimit.enabled = data.rateLimitEnabled;
            if (data.rateLimitPerMinute !== undefined) adminState.rateLimit.perMinute = data.rateLimitPerMinute;
            if (data.rateLimitCooldown !== undefined) adminState.rateLimit.cooldown = data.rateLimitCooldown;
        }
        renderRateLimitForm();
    } catch (e) {}
}

function renderRateLimitForm() {
    document.getElementById('toggleRateLimit').classList.toggle('on', adminState.rateLimit.enabled);
    document.getElementById('rateLimitPerMinute').value = adminState.rateLimit.perMinute;
    document.getElementById('rateLimitCooldown').value = adminState.rateLimit.cooldown;
}

function toggleRateLimitSetting() {
    adminState.rateLimit.enabled = !adminState.rateLimit.enabled;
    renderRateLimitForm();
}

async function saveRateLimitSettings() {
    const payload = {
        rateLimitEnabled: document.getElementById('toggleRateLimit').classList.contains('on'),
        rateLimitPerMinute: parseInt(document.getElementById('rateLimitPerMinute').value) || 10,
        rateLimitCooldown: parseInt(document.getElementById('rateLimitCooldown').value) || 3
    };
    try {
        await db.collection('settings').doc('global').set(payload, { merge: true });
        adminState.rateLimit = { ...adminState.rateLimit, ...payload };
        document.getElementById('rateLimitStatus').textContent = '✅ Saved!';
        document.getElementById('rateLimitStatus').style.color = 'var(--neon-green)';
        showToast('Rate limit settings saved', 'success');
    } catch (e) {
        document.getElementById('rateLimitStatus').textContent = '❌ Error: ' + e.message;
        document.getElementById('rateLimitStatus').style.color = 'var(--neon-red)';
        showToast('Could not save', 'error');
    }
}

// ===== GAMES =====
function loadGamesFromStorage() {
    try {
        const raw = localStorage.getItem(STORE_KEY);
        if (raw) {
            const loaded = JSON.parse(raw);
            if (loaded.games) adminState.games = loaded.games;
        }
    } catch (e) {}
}

function saveGamesToStorage() {
    try {
        localStorage.setItem(STORE_KEY, JSON.stringify({ games: adminState.games }));
    } catch (e) {}
}

function renderGameList() {
    const el = document.getElementById('gameList');
    if (!el) return;
    if (!adminState.games.length) {
        el.innerHTML = '<div class="empty-state">No games configured.</div>';
        return;
    }
    el.innerHTML = adminState.games.map(g => `
        <div class="game-item">
            <div class="info">
                <span class="icon">${g.icon || '🎮'}</span>
                <span><b>${g.title}</b> <span style="color:var(--text-muted);font-size:12px;">${g.desc || ''}</span></span>
                <span class="status ${g.enabled?'enabled':'disabled'}">${g.enabled?'✅ Enabled':'❌ Disabled'}</span>
            </div>
            <div class="actions">
                <button class="${g.enabled?'disable':'enable'}" onclick="toggleGame('${g.id}')">${g.enabled?'Disable':'Enable'}</button>
                <button class="remove" onclick="removeGame('${g.id}')">Remove</button>
            </div>
        </div>
    `).join('');
}

function addGame() {
    const name = document.getElementById('gameName').value.trim();
    const icon = document.getElementById('gameIcon').value.trim() || '🎮';
    const desc = document.getElementById('gameDesc').value.trim() || 'Custom game';
    if (!name) return;
    const key = slugify(name) || `game-${Date.now()}`;
    adminState.games.push({ id: key, title: name, desc, icon, enabled: true });
    saveGamesToStorage();
    renderGameList();
    document.getElementById('gameName').value = '';
    document.getElementById('gameIcon').value = '';
    document.getElementById('gameDesc').value = '';
    showToast(`Added ${name}`, 'success');
}

function toggleGame(id) {
    const game = adminState.games.find(g => g.id === id);
    if (!game) return;
    game.enabled = !game.enabled;
    saveGamesToStorage();
    renderGameList();
}

function removeGame(id) {
    if (!confirm('Remove this game?')) return;
    adminState.games = adminState.games.filter(g => g.id !== id);
    saveGamesToStorage();
    renderGameList();
    showToast('Game removed', 'success');
}

// ===== BROADCAST =====
function populateBroadcastTargets() {
    const select = document.getElementById('broadcastTarget');
    if (!select) return;
    select.innerHTML = '<option value="all">All players</option>';
    adminState.users.forEach(u => {
        const opt = document.createElement('option');
        opt.value = u.uid;
        opt.textContent = u.name + ' (' + u.email + ')';
        select.appendChild(opt);
    });
}

async function sendBroadcast() {
    const select = document.getElementById('broadcastTarget');
    const msg = document.getElementById('broadcastMessage').value.trim();
    if (!msg) { showToast('Enter a message', 'error'); return; }
    const target = select.value;
    try {
        if (target === 'all') {
            const snap = await db.collection('users').get();
            const batch = db.batch();
            snap.docs.forEach(doc => {
                const ref = db.collection('notifications').doc();
                batch.set(ref, { uid: doc.id, message: msg, type: 'admin', timestamp: Date.now(), read: false });
            });
            await batch.commit();
            showToast('Broadcast sent to all players', 'success');
        } else {
            await db.collection('notifications').add({
                uid: target, message: msg, type: 'admin', timestamp: Date.now(), read: false
            });
            showToast('Notification sent', 'success');
        }
        document.getElementById('broadcastMessage').value = '';
        // Add to activity feed
        addActivity('Broadcast: ' + msg.substring(0, 40) + (msg.length>40?'…':''), 'admin');
    } catch (e) {
        showToast('Error sending: ' + e.message, 'error');
    }
}

// ===== DASHBOARD =====
function renderDashboard() {
    const users = adminState.users;
    const totalBalance = users.reduce((sum, u) => sum + (u.balance || 0), 0);
    const totalBonus = users.reduce((sum, u) => sum + (u.bonusBalance || 0), 0);
    const banned = users.filter(u => u.status?.banned).length;
    const frozen = users.filter(u => u.status?.frozen).length;
    const pending = adminState.requests.filter(r => r.status === 'pending').length;

    document.getElementById('statsGrid').innerHTML = `
        <div class="stat-card"><div class="number">${users.length}</div><div class="label">Players</div></div>
        <div class="stat-card"><div class="number">${fmt(totalBalance)}</div><div class="label">Total ৳</div></div>
        <div class="stat-card"><div class="number">${fmt(totalBonus)}</div><div class="label">Bonus ৳</div></div>
        <div class="stat-card"><div class="number">${pending}</div><div class="label">Pending Requests</div></div>
        <div class="stat-card"><div class="number">${banned}</div><div class="label">Banned</div></div>
        <div class="stat-card"><div class="number">${frozen}</div><div class="label">Frozen</div></div>
    `;

    // Activity feed (last 10 notifications)
    renderActivityFeed();
}

async function renderActivityFeed() {
    const el = document.getElementById('activityFeed');
    try {
        const snap = await db.collection('notifications')
            .orderBy('timestamp', 'desc')
            .limit(10)
            .get();
        if (snap.empty) {
            el.innerHTML = '<div class="empty-state">No recent activity.</div>';
            return;
        }
        let html = '';
        snap.docs.forEach(doc => {
            const n = doc.data();
            const time = new Date(n.timestamp).toLocaleString();
            const badge = n.type === 'admin' ? 'badge-admin' : 'badge-system';
            html += `
                <div class="activity-item">
                    <span><span class="badge ${badge}">${n.type === 'admin' ? '📢 Admin' : '🔔 System'}</span> ${n.message}</span>
                    <span class="time">${time}</span>
                </div>
            `;
        });
        el.innerHTML = html;
    } catch (e) {
        el.innerHTML = '<div class="empty-state">Could not load activity.</div>';
    }
}

function addActivity(message, type = 'system') {
    // Just a UI helper – actual activity is stored in Firestore
    // But we can push a local entry for instant feedback
    const el = document.getElementById('activityFeed');
    if (!el) return;
    const time = new Date().toLocaleString();
    const badge = type === 'admin' ? 'badge-admin' : 'badge-system';
    const item = document.createElement('div');
    item.className = 'activity-item';
    item.innerHTML = `<span><span class="badge ${badge}">${type === 'admin' ? '📢 Admin' : '🔔 System'}</span> ${message}</span><span class="time">${time}</span>`;
    el.prepend(item);
    if (el.children.length > 12) el.removeChild(el.lastChild);
}

function updateLastUpdated() {
    document.getElementById('lastUpdated').textContent = 'Last updated: ' + new Date().toLocaleString();
}

// ===== SIDEBAR TOGGLE (mobile) =====
function toggleSidebar() {
    document.getElementById('sidebar').classList.toggle('open');
}

// ===== TAB SWITCHING =====
function switchTab(tabId) {
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
    document.getElementById('tab-' + tabId).classList.add('active');
    document.querySelectorAll('.admin-sidebar li').forEach(li => li.classList.remove('active'));
    document.querySelector(`.admin-sidebar li[data-tab="${tabId}"]`)?.classList.add('active');
    // Close sidebar on mobile
    document.getElementById('sidebar').classList.remove('open');
    // Refresh data if needed
    if (tabId === 'dashboard') renderDashboard();
    if (tabId === 'users') renderUserList();
    if (tabId === 'requests') renderRequestList();
}

// ===== AUTO-REFRESH EVERY 30 SECONDS =====
setInterval(() => {
    if (document.getElementById('adminPanel').style.display !== 'none') {
        loadUsers();
        loadRequests();
        renderDashboard();
        renderUserList();
        renderRequestList();
        updateLastUpdated();
    }
}, 30000);

// ===== INIT =====
document.addEventListener('DOMContentLoaded', () => {
    // Sidebar close on outside click (mobile)
    document.addEventListener('click', (e) => {
        const sidebar = document.getElementById('sidebar');
        if (sidebar.classList.contains('open') && !e.target.closest('.admin-sidebar') && !e.target.closest('.menu-toggle')) {
            sidebar.classList.remove('open');
        }
    });
});
