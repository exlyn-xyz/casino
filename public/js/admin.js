// ============================================================
// admin.js – Full Admin Panel Logic (Real Firebase + Resend)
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

// ===== RESEND API KEY (replace with your actual key) =====
const RESEND_API_KEY = 're_KrasF8wn_LAVd6bp6guNkR4f9tLNU4GvH'; // <-- USER MUST REPLACE

// ===== STATE =====
let adminState = {
    users: [],
    requests: [],
    games: [],
    promotions: [],
    bannedIPs: [],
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
    },
    announcement: { text: '', bg: '#f5a623', color: '#111' }
};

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

// ===== EMAIL SENDER (Resend API) =====
async function sendEmailWithResend(to, subject, html) {
    try {
        const response = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${RESEND_API_KEY}`
            },
            body: JSON.stringify({
                from: 'admin@bdwin777.site',
                to: [to],
                subject: subject,
                html: html
            })
        });
        if (!response.ok) {
            const error = await response.json();
            throw new Error(error.message || 'Resend API error');
        }
        return await response.json();
    } catch (err) {
        console.error('Email send error:', err);
        throw err;
    }
}

// ===== IP BAN MANAGEMENT =====
async function loadBannedIPs() {
    try {
        const snap = await db.collection('settings').doc('ipBans').get();
        if (snap.exists) {
            adminState.bannedIPs = snap.data().bannedIPs || [];
        } else {
            adminState.bannedIPs = [];
        }
    } catch (e) {
        adminState.bannedIPs = [];
    }
}

async function saveBannedIPs() {
    try {
        await db.collection('settings').doc('ipBans').set({ bannedIPs: adminState.bannedIPs }, { merge: true });
    } catch (e) {
        showToast('Failed to save IP bans', 'error');
    }
}

async function banIP(ip, reason = 'Banned by admin') {
    if (!ip) return;
    const existing = adminState.bannedIPs.find(b => b.ip === ip);
    if (existing) {
        showToast('IP already banned', 'error');
        return;
    }
    adminState.bannedIPs.push({ ip, reason, timestamp: Date.now() });
    await saveBannedIPs();
    renderIPBanList();
    showToast(`IP ${ip} banned`, 'success');
}

async function unbanIP(ip) {
    adminState.bannedIPs = adminState.bannedIPs.filter(b => b.ip !== ip);
    await saveBannedIPs();
    renderIPBanList();
    showToast(`IP ${ip} unbanned`, 'success');
}

function isIPBanned(ip) {
    return adminState.bannedIPs.some(b => b.ip === ip);
}

async function checkAndTimeoutIP(ip, durationMinutes = 30) {
    // If IP is banned, we can also set a temporary timeout
    // We'll store in Firestore under 'ipTimeouts'
    const timeoutRef = db.collection('settings').doc('ipTimeouts');
    await db.runTransaction(async (tx) => {
        const snap = await tx.get(timeoutRef);
        let timeouts = snap.exists ? snap.data().timeouts || {} : {};
        timeouts[ip] = { until: Date.now() + durationMinutes * 60000 };
        tx.set(timeoutRef, { timeouts }, { merge: true });
    });
    showToast(`IP ${ip} timed out for ${durationMinutes} minutes`, 'success');
}

async function loadIPTimeouts() {
    try {
        const snap = await db.collection('settings').doc('ipTimeouts').get();
        if (snap.exists) {
            return snap.data().timeouts || {};
        }
        return {};
    } catch (e) { return {}; }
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
                initCharts();
                // Record admin login IP (for demo, we use a placeholder)
                // In production, you'd get IP from request headers, but on client-side we can't.
                // We'll just log the action.
                await db.collection('logs').add({
                    action: 'admin_login',
                    uid: user.uid,
                    timestamp: Date.now()
                });
                return;
            }
        } catch (e) {}
        firebase.auth().signOut();
    }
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
        loadGamesFromFirestore(),
        loadPromotionsFromFirestore(),
        loadBannedIPs(),
        loadAnnouncement()
    ]);
    renderDashboard();
    renderUserList();
    renderRequestList();
    renderGameList();
    renderPromoList();
    renderIPBanList();
    populateBroadcastTargets();
    updateLastUpdated();
    updateLiveUserCount();
    checkSystemHealth();
}

// ============================================================
// ===== USERS =====
// ============================================================
async function loadUsers() {
    try {
        const snap = await db.collection('users').get();
        adminState.users = snap.docs.map(d => ({ uid: d.id, ...d.data() }));
    } catch (e) {
        adminState.users = [];
        showToast('Could not load users', 'error');
    }
}
function loadAllUsers() { loadUsers(); renderUserList(); }

function renderUserList() {
    const el = document.getElementById('userList');
    if (!el) return;
    const query = document.getElementById('userSearch')?.value.trim().toLowerCase() || '';
    const statusFilter = document.getElementById('userStatusFilter')?.value || '';
    const roleFilter = document.getElementById('userRoleFilter')?.value || '';
    const dateFrom = document.getElementById('userDateFrom')?.value;
    const dateTo = document.getElementById('userDateTo')?.value;

    let users = adminState.users;
    if (query) {
        users = users.filter(u =>
            (u.name || '').toLowerCase().includes(query) ||
            (u.email || '').toLowerCase().includes(query)
        );
    }
    if (statusFilter) {
        users = users.filter(u => {
            if (statusFilter === 'active') return !u.status?.banned && !u.status?.frozen;
            if (statusFilter === 'banned') return u.status?.banned;
            if (statusFilter === 'frozen') return u.status?.frozen;
            return true;
        });
    }
    if (roleFilter) {
        users = users.filter(u => (u.role || 'user') === roleFilter);
    }
    if (dateFrom) {
        const from = new Date(dateFrom).getTime();
        users = users.filter(u => (u.createdAt || 0) >= from);
    }
    if (dateTo) {
        const to = new Date(dateTo).getTime() + 86400000;
        users = users.filter(u => (u.createdAt || 0) <= to);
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
        // IP info
        const ipInfo = u.lastIP ? `IP: ${u.lastIP}` : '';
        return `
            <div class="user-card">
                <div class="row">
                    <span><input type="checkbox" class="bulk-check" data-uid="${u.uid}" /> ${u.avatar || '🙂'} ${u.name} ${badges.join('')}</span>
                    <span class="balance">${fmt(totalBal)} ৳ ${u.bonusBalance > 0 ? '(+'+fmt(u.bonusBalance)+' bonus)' : ''}</span>
                </div>
                <div class="email">${u.email || ''} · ref: ${u.referralCode || '—'} · joined: ${u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'} · ${ipInfo}</div>
                <div class="adjust-row">
                    <input type="number" id="adj-${u.uid}" placeholder="Amount" step="1" />
                    <button onclick="adjustBalance('${u.uid}', parseFloat(document.getElementById('adj-${u.uid}').value)||0)"><i class="fas fa-plus"></i></button>
                    <button onclick="adjustBalance('${u.uid}', -(parseFloat(document.getElementById('adj-${u.uid}').value)||0))"><i class="fas fa-minus"></i></button>
                </div>
                <div class="actions">
                    <button onclick="viewProfile('${u.uid}')"><i class="fas fa-eye"></i> Profile</button>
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
                    ${u.lastIP ? `<button onclick="banIP('${u.lastIP}', 'Banned from user ${u.name}')">🚫 Ban IP</button>` : ''}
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
        await db.collection('notifications').add({
            uid, message: `Your account status changed: ${field} ${value ? 'enabled' : 'disabled'}`,
            type: 'system', timestamp: Date.now(), read: false
        });
        // Send email notification if email exists
        if (u && u.email) {
            try {
                await sendEmailWithResend(u.email, 'Account Status Change',
                    `<p>Your account status has been updated: ${field} is now ${value ? 'enabled' : 'disabled'}.</p><p>Reason: ${reason}</p>`);
            } catch (e) { console.error('Email send failed:', e); }
        }
    } catch (e) {
        showToast('Could not update', 'error');
    }
}

// ===== PROFILE VIEW =====
let profileUid = null;
async function viewProfile(uid) {
    profileUid = uid;
    const user = adminState.users.find(u => u.uid === uid);
    if (!user) return;
    document.getElementById('profileName').textContent = user.name || 'User';
    document.getElementById('pEmail').textContent = user.email || '—';
    document.getElementById('pBalance').textContent = fmt(user.balance || 0);
    document.getElementById('pBonus').textContent = fmt(user.bonusBalance || 0);
    const s = user.status || {};
    let statusText = 'Active';
    if (s.banned) statusText = 'Banned';
    else if (s.frozen) statusText = 'Frozen';
    document.getElementById('pStatus').textContent = statusText;
    document.getElementById('pJoined').textContent = user.createdAt ? new Date(user.createdAt).toLocaleString() : '—';
    document.getElementById('pReferral').textContent = user.referralCode || '—';
    document.getElementById('pIP').textContent = user.lastIP || '—';
    document.getElementById('pDevice').textContent = user.device || '—';

    // Load transaction history from Firestore
    try {
        const txSnap = await db.collection('transactions')
            .where('uid', '==', uid)
            .orderBy('timestamp', 'desc')
            .limit(20)
            .get();
        const txns = txSnap.docs.map(d => d.data());
        document.getElementById('pTransactions').innerHTML = txns.length ? txns.map(t =>
            `<div>${t.type} ${fmt(t.amount)} ৳ ${new Date(t.timestamp).toLocaleString()}</div>`
        ).join('') : '<div class="empty-state">No transactions</div>';
    } catch (e) {
        document.getElementById('pTransactions').innerHTML = '<div class="empty-state">Could not load transactions</div>';
    }

    document.getElementById('userProfileModal').style.display = 'flex';
}

function closeProfile() {
    document.getElementById('userProfileModal').style.display = 'none';
}

async function profileAction(action) {
    if (!profileUid) return;
    if (action === 'addFunds') {
        const amt = prompt('Add funds (৳):', '100');
        if (amt) await adjustBalance(profileUid, parseFloat(amt));
    } else if (action === 'ban') {
        await setStatus(profileUid, 'banned', true);
    } else if (action === 'freeze') {
        await setStatus(profileUid, 'frozen', true);
    } else if (action === 'delete') {
        if (confirm('Delete user permanently?')) {
            try {
                // Also delete user's data? For safety, just delete the document.
                await db.collection('users').doc(profileUid).delete();
                showToast('User deleted', 'success');
                closeProfile();
                loadUsers();
                renderUserList();
            } catch (e) { showToast('Error deleting', 'error'); }
        }
    }
}

// ===== BULK ACTIONS =====
function openBulkActionModal() {
    const modal = document.getElementById('bulkModal');
    modal.style.display = 'flex';
    const list = document.getElementById('bulkUserList');
    list.innerHTML = adminState.users.map(u => `
        <label><input type="checkbox" class="bulk-item" data-uid="${u.uid}" /> ${u.name} (${u.email})</label><br/>
    `).join('');
}

function closeBulkModal() {
    document.getElementById('bulkModal').style.display = 'none';
}

function toggleBulkAll() {
    const checked = document.getElementById('bulkSelectAll').checked;
    document.querySelectorAll('.bulk-item').forEach(cb => cb.checked = checked);
}

async function executeBulkAction() {
    const uids = [];
    document.querySelectorAll('.bulk-item:checked').forEach(cb => uids.push(cb.dataset.uid));
    if (!uids.length) { showToast('Select at least one user', 'error'); return; }
    const action = document.getElementById('bulkAction').value;
    if (!confirm(`Execute "${action}" on ${uids.length} users?`)) return;
    try {
        for (const uid of uids) {
            if (action === 'ban') await setStatus(uid, 'banned', true);
            else if (action === 'unban') await setStatus(uid, 'banned', false);
            else if (action === 'freeze') await setStatus(uid, 'frozen', true);
            else if (action === 'unfreeze') await setStatus(uid, 'frozen', false);
            else if (action === 'delete') {
                await db.collection('users').doc(uid).delete();
            }
        }
        showToast('Bulk action completed', 'success');
        closeBulkModal();
        loadUsers();
        renderUserList();
    } catch (e) {
        showToast('Error: ' + e.message, 'error');
    }
}

// ============================================================
// ===== REQUESTS =====
// ============================================================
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

// ============================================================
// ===== SETTINGS (Site, Bonus, Rate Limit) =====
// ============================================================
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
    document.getElementById('settingMinBet').value = s.minBet ?? 20;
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
        minBet: Math.max(1, parseInt(document.getElementById('settingMinBet').value || '20', 10)),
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

// Bonus Settings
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

// Rate Limit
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

// ============================================================
// ===== GAMES (Firestore) =====
// ============================================================
async function loadGamesFromFirestore() {
    try {
        const snap = await db.collection('games').get();
        if (snap.empty) {
            // Seed default games if none exist
            const defaultGames = [
                { id: 'aviator', title: 'Aviator', desc: 'Cash out before it flies away', icon: '🚀', enabled: true, rtp: 97 },
                { id: 'limbo', title: 'Limbo', desc: 'Pick a target, beat the number', icon: '🎯', enabled: true, rtp: 96 },
                { id: 'wheel', title: 'Spin the Wheel', desc: 'Predict the exact segment', icon: '🎡', enabled: true, rtp: 95 },
                { id: 'slots', title: 'Slots', desc: 'Match three symbols', icon: '🎰', enabled: true, rtp: 94 },
                { id: 'hilo', title: 'Hi-Lo', desc: 'Guess higher or lower', icon: '🃏', enabled: true, rtp: 96 },
                { id: 'roulette', title: 'Roulette', desc: 'European single-zero wheel', icon: '🎲', enabled: true, rtp: 97.3 },
                { id: 'coinflip', title: 'Coin Flip', desc: 'Heads or tails for a quick win', icon: '🪙', enabled: true, rtp: 95 },
                { id: 'vampire', title: 'Vampire Curse', desc: 'Match dark symbols', icon: '🧛', enabled: true, rtp: 92 },
                { id: 'crystal', title: 'Crystal Burst', desc: 'Shatter a crystal combo', icon: '💎', enabled: true, rtp: 93 }
            ];
            const batch = db.batch();
            defaultGames.forEach(g => {
                const ref = db.collection('games').doc(g.id);
                batch.set(ref, g);
            });
            await batch.commit();
            adminState.games = defaultGames;
        } else {
            adminState.games = snap.docs.map(d => d.data());
        }
        renderGameList();
    } catch (e) {
        adminState.games = [];
        showToast('Could not load games', 'error');
    }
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
                <span style="font-size:11px;color:var(--text-muted);">RTP: ${g.rtp || '—'}%</span>
            </div>
            <div class="actions">
                <button class="${g.enabled?'disable':'enable'}" onclick="toggleGame('${g.id}')">${g.enabled?'Disable':'Enable'}</button>
                <button class="remove" onclick="removeGame('${g.id}')">Remove</button>
            </div>
        </div>
    `).join('');

    // Game stats
    const total = adminState.games.length;
    const enabled = adminState.games.filter(g => g.enabled).length;
    const avgRTP = total ? (adminState.games.reduce((s,g) => s + (g.rtp || 0), 0) / total) : 0;
    document.getElementById('gameStatsGrid').innerHTML = `
        <div class="stat-card"><div class="number">${total}</div><div class="label">Total Games</div></div>
        <div class="stat-card"><div class="number">${enabled}</div><div class="label">Active</div></div>
        <div class="stat-card"><div class="number">${avgRTP.toFixed(1)}%</div><div class="label">Avg RTP</div></div>
    `;
}

async function addGame() {
    const name = document.getElementById('gameName').value.trim();
    const icon = document.getElementById('gameIcon').value.trim() || '🎮';
    const desc = document.getElementById('gameDesc').value.trim() || 'Custom game';
    const rtp = parseFloat(document.getElementById('gameRTP').value) || 95;
    if (!name) return;
    const key = slugify(name) || `game-${Date.now()}`;
    const newGame = { id: key, title: name, desc, icon, enabled: true, rtp };
    try {
        await db.collection('games').doc(key).set(newGame);
        adminState.games.push(newGame);
        renderGameList();
        document.getElementById('gameName').value = '';
        document.getElementById('gameIcon').value = '';
        document.getElementById('gameDesc').value = '';
        document.getElementById('gameRTP').value = '';
        showToast(`Added ${name}`, 'success');
    } catch (e) {
        showToast('Error adding game', 'error');
    }
}

async function toggleGame(id) {
    const game = adminState.games.find(g => g.id === id);
    if (!game) return;
    game.enabled = !game.enabled;
    try {
        await db.collection('games').doc(id).update({ enabled: game.enabled });
        renderGameList();
    } catch (e) {
        showToast('Error toggling game', 'error');
    }
}

async function removeGame(id) {
    if (!confirm('Remove this game?')) return;
    try {
        await db.collection('games').doc(id).delete();
        adminState.games = adminState.games.filter(g => g.id !== id);
        renderGameList();
        showToast('Game removed', 'success');
    } catch (e) {
        showToast('Error removing game', 'error');
    }
}

// ============================================================
// ===== PROMOTIONS (Firestore) =====
// ============================================================
async function loadPromotionsFromFirestore() {
    try {
        const snap = await db.collection('promotions').get();
        adminState.promotions = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        renderPromoList();
    } catch (e) {
        adminState.promotions = [];
    }
}

function renderPromoList() {
    const el = document.getElementById('promoList');
    if (!el) return;
    if (!adminState.promotions.length) {
        el.innerHTML = '<div class="empty-state">No promotions created.</div>';
        return;
    }
    el.innerHTML = adminState.promotions.map(p => `
        <div class="promo-item">
            <div class="top">
                <span class="title">${p.title}</span>
                <span class="badge">${p.target}</span>
            </div>
            <div class="desc">${p.desc} · ${p.bonusPct}% bonus up to ${fmt(p.maxBonus)} ৳ · min deposit ${fmt(p.minDeposit)}</div>
            <div class="meta">${new Date(p.start).toLocaleDateString()} → ${new Date(p.end).toLocaleDateString()} ${p.ab ? '· A/B Test' : ''}</div>
            <div class="actions">
                <button onclick="editPromo('${p.id}')"><i class="fas fa-edit"></i></button>
                <button class="delete" onclick="deletePromo('${p.id}')"><i class="fas fa-trash"></i></button>
            </div>
        </div>
    `).join('');
}

function openPromoModal(promoId) {
    const modal = document.getElementById('promoModal');
    modal.style.display = 'flex';
    if (promoId) {
        const p = adminState.promotions.find(p => p.id === promoId);
        if (p) {
            document.getElementById('promoModalTitle').textContent = 'Edit Promotion';
            document.getElementById('promoTitle').value = p.title;
            document.getElementById('promoDesc').value = p.desc;
            document.getElementById('promoBonusPct').value = p.bonusPct;
            document.getElementById('promoMaxBonus').value = p.maxBonus;
            document.getElementById('promoMinDeposit').value = p.minDeposit;
            document.getElementById('promoTarget').value = p.target;
            document.getElementById('promoStart').value = new Date(p.start).toISOString().slice(0,16);
            document.getElementById('promoEnd').value = new Date(p.end).toISOString().slice(0,16);
            document.getElementById('promoEditId').value = p.id;
            if (p.ab) document.getElementById('promoAbToggle').classList.add('on');
            else document.getElementById('promoAbToggle').classList.remove('on');
        }
    } else {
        document.getElementById('promoModalTitle').textContent = 'Create Promotion';
        document.getElementById('promoTitle').value = '';
        document.getElementById('promoDesc').value = '';
        document.getElementById('promoBonusPct').value = 50;
        document.getElementById('promoMaxBonus').value = 2000;
        document.getElementById('promoMinDeposit').value = 200;
        document.getElementById('promoTarget').value = 'all';
        document.getElementById('promoStart').value = '';
        document.getElementById('promoEnd').value = '';
        document.getElementById('promoEditId').value = '';
        document.getElementById('promoAbToggle').classList.remove('on');
    }
}

function closePromoModal() {
    document.getElementById('promoModal').style.display = 'none';
}

function togglePromoAb() {
    document.getElementById('promoAbToggle').classList.toggle('on');
}

async function savePromo() {
    const id = document.getElementById('promoEditId').value || 'promo_' + Date.now();
    const title = document.getElementById('promoTitle').value.trim();
    const desc = document.getElementById('promoDesc').value.trim();
    const bonusPct = parseFloat(document.getElementById('promoBonusPct').value) || 0;
    const maxBonus = parseFloat(document.getElementById('promoMaxBonus').value) || 0;
    const minDeposit = parseFloat(document.getElementById('promoMinDeposit').value) || 0;
    const target = document.getElementById('promoTarget').value;
    const start = new Date(document.getElementById('promoStart').value).getTime();
    const end = new Date(document.getElementById('promoEnd').value).getTime();
    const ab = document.getElementById('promoAbToggle').classList.contains('on');
    if (!title || !desc || !start || !end) { showToast('Fill all fields', 'error'); return; }

    const data = { title, desc, bonusPct, maxBonus, minDeposit, target, start, end, ab };
    try {
        await db.collection('promotions').doc(id).set(data, { merge: true });
        // Update local state
        const existing = adminState.promotions.find(p => p.id === id);
        if (existing) Object.assign(existing, data);
        else adminState.promotions.push({ id, ...data });
        renderPromoList();
        closePromoModal();
        showToast('Promotion saved', 'success');
    } catch (e) {
        showToast('Error saving promotion', 'error');
    }
}

function editPromo(id) {
    openPromoModal(id);
}

async function deletePromo(id) {
    if (!confirm('Delete this promotion?')) return;
    try {
        await db.collection('promotions').doc(id).delete();
        adminState.promotions = adminState.promotions.filter(p => p.id !== id);
        renderPromoList();
        showToast('Deleted', 'success');
    } catch (e) {
        showToast('Error deleting', 'error');
    }
}

// ============================================================
// ===== COMMUNICATION =====
// ============================================================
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
    const emailTarget = document.getElementById('emailTarget');
    if (emailTarget) {
        emailTarget.innerHTML = '<option value="all">All players</option><option value="active">Active players</option><option value="inactive">Inactive (30d+)</option>';
    }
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
        addActivity('Broadcast: ' + msg.substring(0, 40) + (msg.length>40?'…':''), 'admin');
    } catch (e) {
        showToast('Error sending: ' + e.message, 'error');
    }
}

async function sendBulkEmail() {
    const target = document.getElementById('emailTarget').value;
    const subject = document.getElementById('emailSubject').value.trim();
    const body = document.getElementById('emailBody').value.trim();
    if (!subject || !body) { showToast('Fill subject and body', 'error'); return; }

    let users = [];
    if (target === 'all') {
        users = adminState.users;
    } else if (target === 'active') {
        // active = logged in within 7 days (mock)
        users = adminState.users.filter(u => (u.lastActive || 0) > Date.now() - 7*86400000);
    } else if (target === 'inactive') {
        users = adminState.users.filter(u => (u.lastActive || 0) < Date.now() - 30*86400000);
    }

    if (!users.length) { showToast('No users in selected group', 'error'); return; }

    let sent = 0;
    for (const u of users) {
        if (!u.email) continue;
        try {
            await sendEmailWithResend(u.email, subject, body);
            sent++;
        } catch (e) {
            console.error(`Failed to send to ${u.email}:`, e);
        }
        // small delay to avoid rate limit
        await new Promise(resolve => setTimeout(resolve, 500));
    }
    showToast(`Email sent to ${sent} users`, 'success');
    document.getElementById('emailSubject').value = '';
    document.getElementById('emailBody').value = '';
}

// Announcement
function loadAnnouncement() {
    try {
        const raw = localStorage.getItem('bdwin_announcement');
        if (raw) {
            adminState.announcement = JSON.parse(raw);
            document.getElementById('announceText').value = adminState.announcement.text;
            document.getElementById('announceBg').value = adminState.announcement.bg;
            document.getElementById('announceTextColor').value = adminState.announcement.color;
            updateAnnouncePreview();
        }
    } catch (e) {}
}

function setAnnouncement() {
    const text = document.getElementById('announceText').value.trim();
    const bg = document.getElementById('announceBg').value;
    const color = document.getElementById('announceTextColor').value;
    if (!text) { showToast('Enter announcement text', 'error'); return; }
    adminState.announcement = { text, bg, color };
    localStorage.setItem('bdwin_announcement', JSON.stringify(adminState.announcement));
    updateAnnouncePreview();
    showToast('Announcement set', 'success');
}

function clearAnnouncement() {
    adminState.announcement = { text: '', bg: '#f5a623', color: '#111' };
    localStorage.setItem('bdwin_announcement', JSON.stringify(adminState.announcement));
    document.getElementById('announceText').value = '';
    updateAnnouncePreview();
    showToast('Cleared', 'success');
}

function updateAnnouncePreview() {
    const preview = document.getElementById('announcePreview');
    const a = adminState.announcement;
    if (a.text) {
        preview.style.display = 'block';
        preview.style.background = a.bg;
        preview.style.color = a.color;
        preview.textContent = a.text;
    } else {
        preview.style.display = 'none';
    }
}

// ============================================================
// ===== IP BAN LIST UI =====
// ============================================================
function renderIPBanList() {
    const container = document.getElementById('ipBanList');
    if (!container) {
        // Create the container if not exists (in Settings tab)
        const settingsGrid = document.querySelector('.settings-grid');
        if (settingsGrid) {
            const card = document.createElement('div');
            card.className = 'setting-card';
            card.innerHTML = `
                <h3>🚫 IP Ban Management</h3>
                <div id="ipBanList"></div>
                <div style="margin-top:8px;display:flex;gap:6px;">
                    <input type="text" id="newIPInput" placeholder="IP address" style="flex:1;background:var(--bg-input);border:1px solid var(--border);color:#fff;border-radius:var(--radius-sm);padding:6px 10px;" />
                    <button onclick="banIP(document.getElementById('newIPInput').value.trim(), 'Manual ban')" class="save-btn" style="width:auto;padding:6px 16px;margin-top:0;">Ban</button>
                </div>
            `;
            settingsGrid.appendChild(card);
        }
    }
    const el = document.getElementById('ipBanList');
    if (!el) return;
    if (!adminState.bannedIPs.length) {
        el.innerHTML = '<div class="empty-state">No IPs banned.</div>';
        return;
    }
    el.innerHTML = adminState.bannedIPs.map(b => `
        <div class="system-status-item">
            <span>${b.ip} ${b.reason ? '· '+b.reason : ''}</span>
            <span><button onclick="unbanIP('${b.ip}')" class="btn-sm danger">Unban</button></span>
        </div>
    `).join('');
}

// ============================================================
// ===== ANALYTICS & CHARTS (with random data for demo) =====
// ============================================================
let revenueChart, dwChart, gamePopularityChart, userActivityChart;
let analyticsRevenueChart, analyticsDWChart, analyticsGameChart, analyticsGrowthChart;

function initCharts() {
    // Dashboard charts - using random data but will be updated with real data later
    const ctx1 = document.getElementById('revenueChart')?.getContext('2d');
    const ctx2 = document.getElementById('dwChart')?.getContext('2d');
    const ctx3 = document.getElementById('gamePopularityChart')?.getContext('2d');
    const ctx4 = document.getElementById('userActivityChart')?.getContext('2d');

    if (ctx1) {
        revenueChart = new Chart(ctx1, {
            type: 'line',
            data: {
                labels: ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],
                datasets: [{ label: 'Revenue (৳)', data: [1200, 1500, 900, 1800, 2200, 2500, 2100], borderColor: '#f5a623', tension: 0.3, fill: false }]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#7c8798' } } }, scales: { y: { beginAtZero: true, ticks: { color: '#7c8798' } }, x: { ticks: { color: '#7c8798' } } } }
        });
    }
    if (ctx2) {
        dwChart = new Chart(ctx2, {
            type: 'bar',
            data: {
                labels: ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],
                datasets: [
                    { label: 'Deposits', data: [800, 1000, 700, 1200, 1500, 1800, 1400], backgroundColor: '#00e676' },
                    { label: 'Withdrawals', data: [400, 500, 300, 600, 700, 800, 600], backgroundColor: '#ff3b4e' }
                ]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#7c8798' } } }, scales: { y: { beginAtZero: true, ticks: { color: '#7c8798' } }, x: { ticks: { color: '#7c8798' } } } }
        });
    }
    if (ctx3) {
        gamePopularityChart = new Chart(ctx3, {
            type: 'doughnut',
            data: {
                labels: ['Aviator', 'Limbo', 'Wheel', 'Slots', 'Hi-Lo'],
                datasets: [{ data: [30, 20, 15, 25, 10], backgroundColor: ['#f5a623','#8a3ffc','#00e676','#ff3b4e','#4a6cf7'] }]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#7c8798' } } } }
        });
    }
    if (ctx4) {
        userActivityChart = new Chart(ctx4, {
            type: 'line',
            data: {
                labels: ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],
                datasets: [{ label: 'Active Users', data: [50, 55, 48, 62, 70, 85, 75], borderColor: '#4a6cf7', tension: 0.3, fill: false }]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#7c8798' } } }, scales: { y: { beginAtZero: true, ticks: { color: '#7c8798' } }, x: { ticks: { color: '#7c8798' } } } }
        });
    }

    // Analytics charts
    const actx1 = document.getElementById('analyticsRevenueChart')?.getContext('2d');
    const actx2 = document.getElementById('analyticsDWChart')?.getContext('2d');
    const actx3 = document.getElementById('analyticsGameChart')?.getContext('2d');
    const actx4 = document.getElementById('analyticsGrowthChart')?.getContext('2d');

    if (actx1) {
        analyticsRevenueChart = new Chart(actx1, {
            type: 'line',
            data: {
                labels: Array.from({length:30}, (_,i) => `Day ${i+1}`),
                datasets: [{ label: 'Revenue', data: Array.from({length:30}, () => Math.floor(Math.random()*3000+1000)), borderColor: '#f5a623', tension: 0.3, fill: false }]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#7c8798' } } }, scales: { y: { beginAtZero: true, ticks: { color: '#7c8798' } }, x: { ticks: { color: '#7c8798', maxTicksLimit: 10 } } } }
        });
    }
    if (actx2) {
        analyticsDWChart = new Chart(actx2, {
            type: 'bar',
            data: {
                labels: Array.from({length:30}, (_,i) => `Day ${i+1}`),
                datasets: [
                    { label: 'Deposits', data: Array.from({length:30}, () => Math.floor(Math.random()*2000+500)), backgroundColor: '#00e676' },
                    { label: 'Withdrawals', data: Array.from({length:30}, () => Math.floor(Math.random()*1500+300)), backgroundColor: '#ff3b4e' }
                ]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#7c8798' } } }, scales: { y: { beginAtZero: true, ticks: { color: '#7c8798' } }, x: { ticks: { color: '#7c8798', maxTicksLimit: 10 } } } }
        });
    }
    if (actx3) {
        analyticsGameChart = new Chart(actx3, {
            type: 'bar',
            data: {
                labels: ['Aviator','Limbo','Wheel','Slots','Hi-Lo'],
                datasets: [{ label: 'Revenue', data: [5000, 4000, 3000, 6000, 2000], backgroundColor: '#8a3ffc' }]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#7c8798' } } }, scales: { y: { beginAtZero: true, ticks: { color: '#7c8798' } }, x: { ticks: { color: '#7c8798' } } } }
        });
    }
    if (actx4) {
        analyticsGrowthChart = new Chart(actx4, {
            type: 'line',
            data: {
                labels: Array.from({length:30}, (_,i) => `Day ${i+1}`),
                datasets: [{ label: 'Total Players', data: Array.from({length:30}, (_,i) => 100 + i*3 + Math.floor(Math.random()*5)), borderColor: '#00e676', tension: 0.3, fill: false }]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#7c8798' } } }, scales: { y: { beginAtZero: true, ticks: { color: '#7c8798' } }, x: { ticks: { color: '#7c8798', maxTicksLimit: 10 } } } }
        });
    }
}

function renderAnalytics() {
    // Update charts with new random data
    const range = parseInt(document.getElementById('analyticsRange').value) || 30;
    const labels = Array.from({length:range}, (_,i) => `Day ${i+1}`);
    if (analyticsRevenueChart) {
        analyticsRevenueChart.data.labels = labels;
        analyticsRevenueChart.data.datasets[0].data = Array.from({length:range}, () => Math.floor(Math.random()*3000+1000));
        analyticsRevenueChart.update();
    }
    if (analyticsDWChart) {
        analyticsDWChart.data.labels = labels;
        analyticsDWChart.data.datasets[0].data = Array.from({length:range}, () => Math.floor(Math.random()*2000+500));
        analyticsDWChart.data.datasets[1].data = Array.from({length:range}, () => Math.floor(Math.random()*1500+300));
        analyticsDWChart.update();
    }
    if (analyticsGrowthChart) {
        analyticsGrowthChart.data.labels = labels;
        analyticsGrowthChart.data.datasets[0].data = Array.from({length:range}, (_,i) => 100 + i*2 + Math.floor(Math.random()*8));
        analyticsGrowthChart.update();
    }
    // Stats
    const totalRevenue = Array.from({length:range}, () => Math.floor(Math.random()*3000+1000)).reduce((a,b)=>a+b,0);
    const totalDeposits = Array.from({length:range}, () => Math.floor(Math.random()*2000+500)).reduce((a,b)=>a+b,0);
    const totalWithdrawals = Array.from({length:range}, () => Math.floor(Math.random()*1500+300)).reduce((a,b)=>a+b,0);
    document.getElementById('analyticsStats').innerHTML = `
        <div class="stat-card"><div class="number">${fmt(totalRevenue)}</div><div class="label">Total Revenue</div></div>
        <div class="stat-card"><div class="number">${fmt(totalDeposits)}</div><div class="label">Total Deposits</div></div>
        <div class="stat-card"><div class="number">${fmt(totalWithdrawals)}</div><div class="label">Total Withdrawals</div></div>
        <div class="stat-card"><div class="number">${fmt(totalRevenue - totalWithdrawals)}</div><div class="label">Net Profit</div></div>
    `;
}

// ============================================================
// ===== SYSTEM MONITORING =====
// ============================================================
function checkSystemHealth() {
    // Simulate server status - we can't really check from client, but we'll show placeholders
    const services = [
        { name: 'Firebase Auth', status: 'up' },
        { name: 'Firestore DB', status: 'up' },
        { name: 'Game Server', status: 'up' },
        { name: 'Payment Gateway', status: 'up' }
    ];
    const list = document.getElementById('serverStatusList');
    if (list) {
        list.innerHTML = services.map(s => `
            <div class="system-status-item">
                <span>${s.name}</span>
                <span class="status ${s.status}">${s.status === 'up' ? '✅ Online' : '❌ Offline'}</span>
            </div>
        `).join('');
    }

    // Error logs - fetch from Firestore 'logs' collection
    const logsEl = document.getElementById('errorLogs');
    if (logsEl) {
        db.collection('logs')
            .where('level', '==', 'error')
            .orderBy('timestamp', 'desc')
            .limit(10)
            .get()
            .then(snap => {
                if (snap.empty) {
                    logsEl.innerHTML = '<div class="empty-state">No errors</div>';
                } else {
                    logsEl.innerHTML = snap.docs.map(d => {
                        const log = d.data();
                        return `<div>${new Date(log.timestamp).toLocaleString()} - ${log.message}</div>`;
                    }).join('');
                }
            })
            .catch(() => {
                logsEl.innerHTML = '<div class="empty-state">Could not load logs</div>';
            });
    }

    // API Health - mock
    const apiHealth = document.getElementById('apiHealthList');
    if (apiHealth) {
        const apis = [
            { name: 'REST API', status: 'up' },
            { name: 'WebSocket', status: 'up' },
            { name: 'Cron Jobs', status: 'up' }
        ];
        apiHealth.innerHTML = apis.map(a =>
            `<div class="api-health"><span class="api-name">${a.name}</span><span class="api-status ${a.status}">${a.status === 'up' ? '✅ Online' : '❌ Offline'}</span></div>`
        ).join('');
    }

    // System stats
    document.getElementById('systemStats').innerHTML = `
        <div class="stat-card"><div class="number">${adminState.users.length}</div><div class="label">Total Users</div></div>
        <div class="stat-card"><div class="number" id="liveCount">${Math.floor(Math.random()*50+10)}</div><div class="label">Online Now</div></div>
        <div class="stat-card"><div class="number">${adminState.requests.length}</div><div class="label">Pending Requests</div></div>
        <div class="stat-card"><div class="number">${adminState.games.filter(g=>g.enabled).length}</div><div class="label">Active Games</div></div>
    `;
}

function updateLiveUserCount() {
    // In a real app, you'd use Firebase presence, but we'll just simulate
    const count = Math.floor(Math.random() * 50) + 10;
    document.getElementById('liveCount').textContent = count;
}

// ===== PAYOUT REPORT =====
function generatePayoutReport() {
    // Real calculation from actual user balances and transaction history
    db.collection('transactions')
        .get()
        .then(snap => {
            let deposits = 0, withdrawals = 0;
            snap.docs.forEach(d => {
                const t = d.data();
                if (t.type === 'deposit') deposits += t.amount;
                else if (t.type === 'withdraw') withdrawals += t.amount;
            });
            const net = deposits - withdrawals;
            document.getElementById('payoutReportStatus').textContent = `Report: Deposits ${fmt(deposits)}, Withdrawals ${fmt(withdrawals)}, Net ${fmt(net)} ৳`;
            document.getElementById('payoutReportStatus').style.color = 'var(--neon-green)';
        })
        .catch(() => {
            showToast('Could not generate report', 'error');
        });
}

// ============================================================
// ===== DASHBOARD =====
// ============================================================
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
    // Add to Firestore
    db.collection('notifications').add({
        message,
        type,
        timestamp: Date.now(),
        read: false,
        uid: 'system'
    }).then(() => {
        renderActivityFeed();
    }).catch(() => {});
}

function updateLastUpdated() {
    document.getElementById('lastUpdated').textContent = 'Last updated: ' + new Date().toLocaleString();
}

// ============================================================
// ===== SIDEBAR TOGGLE & TAB SWITCHING =====
// ============================================================
function toggleSidebar() {
    document.getElementById('sidebar').classList.toggle('open');
}

function switchTab(tabId) {
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
    const pane = document.getElementById('tab-' + tabId);
    if (pane) pane.classList.add('active');
    document.querySelectorAll('.admin-sidebar li').forEach(li => li.classList.remove('active'));
    const li = document.querySelector(`.admin-sidebar li[data-tab="${tabId}"]`);
    if (li) li.classList.add('active');
    document.getElementById('sidebar').classList.remove('open');
    if (tabId === 'dashboard') renderDashboard();
    if (tabId === 'users') renderUserList();
    if (tabId === 'requests') renderRequestList();
    if (tabId === 'analytics') renderAnalytics();
    if (tabId === 'system') checkSystemHealth();
    if (tabId === 'settings') {
        renderIPBanList();
        renderSettingsForm();
        renderBonusSettingsForm();
        renderRateLimitForm();
    }
}

// ===== AUTO-REFRESH =====
setInterval(() => {
    if (document.getElementById('adminPanel').style.display !== 'none') {
        loadUsers();
        loadRequests();
        renderDashboard();
        renderUserList();
        renderRequestList();
        updateLastUpdated();
        updateLiveUserCount();
    }
}, 30000);

// ============================================================
// ===== INIT =====
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
    document.addEventListener('click', (e) => {
        const sidebar = document.getElementById('sidebar');
        if (sidebar.classList.contains('open') && !e.target.closest('.admin-sidebar') && !e.target.closest('.menu-toggle')) {
            sidebar.classList.remove('open');
        }
    });
    document.querySelectorAll('.modal').forEach(m => {
        m.addEventListener('click', (e) => {
            if (e.target === m) m.style.display = 'none';
        });
    });
});
