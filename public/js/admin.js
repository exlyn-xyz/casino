// ============================================================
// admin.js — Admin panel (Firestore)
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

// ===== DEFAULT PAYMENT METHODS =====
// Used as a fallback when settings/paymentMethods hasn't been created yet
const DEFAULT_PAYMENT_METHODS = {
    bkash:  { name: 'Bkash',  number: '01611684309', enabled: true },
    nagad:  { name: 'Nagad',  number: '01859421049', enabled: true },
    rocket: { name: 'Rocket', number: '01726533579', enabled: true }
};

// ===== STATE =====
const adminState = {
    users: [],
    requests: [],
    promotions: [],
    lotteries: [],
    adminSettings: {},
    bonusSettings: {},
    rateLimit: {},
    announcement: { text: '', bg: '#f5a623', color: '#111' },
    bannedIPs: [],
    paymentMethods: { ...DEFAULT_PAYMENT_METHODS },
    maintenance: { enabled: false, message: '' }
};

const MIN_BET = 20;
const DAY_MS = 86400000;

// ===== HELPERS =====
function fmt(n) {
    return (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function showToast(msg, type = 'info') {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'toast show ' + type;
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => { t.className = 'toast'; }, 3200);
}

function dayKey(ts) { return new Date(ts).toISOString().slice(0, 10); }

function emptyBuckets(days) {
    const out = {};
    const now = Date.now();
    for (let i = days - 1; i >= 0; i--) {
        out[dayKey(now - i * DAY_MS)] = { deposits: 0, withdrawals: 0, revenue: 0, count: 0 };
    }
    return out;
}

// ===== CRYPTO (used by lottery draw) =====
function randomHex(bytes) {
    const arr = new Uint8Array(bytes);
    crypto.getRandomValues(arr);
    return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
}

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

// Deterministic winner selection — must match the lottery client's logic
async function computeWinners(tickets, prizeCount, serverSeed, lotteryId, nonce) {
    const available = [...tickets].sort((a, b) => a.poolNumber - b.poolNumber);
    const winners = [];
    for (let place = 1; place <= prizeCount; place++) {
        if (!available.length) break;
        const hash = await hmacSha256Hex(serverSeed, `${lotteryId}:${nonce}:${place}`);
        const idx = parseInt(hash.slice(0, 8), 16) % available.length;
        const selected = available.splice(idx, 1)[0];
        winners.push({ ...selected, place });
    }
    return winners;
}

// ===== AUTH =====
async function adminLogin() {
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;
    const errorEl = document.getElementById('loginError');

    if (!email || !password) { errorEl.textContent = 'Enter your email and password.'; return; }

    errorEl.textContent = '';
    document.getElementById('loginForm').style.display = 'none';
    document.getElementById('loginLoading').style.display = 'block';

    try {
        const cred = await firebase.auth().signInWithEmailAndPassword(email, password);
        const userDoc = await db.collection('users').doc(cred.user.uid).get();
        if (!userDoc.exists || userDoc.data().role !== 'admin') {
            errorEl.textContent = 'This account does not have admin access.';
            document.getElementById('loginForm').style.display = 'block';
            document.getElementById('loginLoading').style.display = 'none';
            await firebase.auth().signOut();
        }
    } catch (err) {
        errorEl.textContent = err.message || 'Login failed.';
        document.getElementById('loginForm').style.display = 'block';
        document.getElementById('loginLoading').style.display = 'none';
    }
}

function adminLogout() {
    firebase.auth().signOut().then(() => window.location.reload());
}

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
        } catch (e) { /* fall through to sign-out */ }
        await firebase.auth().signOut();
    }
    document.getElementById('loginOverlay').style.display = 'flex';
    document.getElementById('adminPanel').style.display = 'none';
    document.getElementById('loginForm').style.display = 'block';
    document.getElementById('loginLoading').style.display = 'none';
});

// ===== LOAD EVERYTHING =====
async function loadAllData() {
    await Promise.all([
        loadUsers(),
        loadRequests(),
        loadSettings(),
        loadBonusSettings(),
        loadRateLimitSettings(),
        loadPromotions(),
        loadLotteries(),
        loadAnnouncement(),
        loadBannedIPs(),
        loadAffiliateSettings(),
        loadPaymentMethods(),
        loadMaintenance()
    ]);
    renderDashboard();
    renderUserList();
    renderRequestList();
    renderPromoList();
    renderLotteryList();
    populateBroadcastTargets();
    initCharts();
    refreshChartData();
    updateLastUpdated();
    updateUserCountBadge();
    checkSystemHealth();
}

// ============================================================
//  USERS
// ============================================================
async function loadUsers() {
    try {
        const snap = await db.collection('users').get();
        adminState.users = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (e) {
        adminState.users = [];
        showToast('Could not load users', 'error');
    }
}

function loadAllUsers() { loadUsers().then(() => renderUserList()); }

function renderUserList() {
    const el = document.getElementById('userList');
    if (!el) return;

    const query = (document.getElementById('userSearch')?.value || '').trim().toLowerCase();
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
            if (statusFilter === 'banned') return !!u.status?.banned;
            if (statusFilter === 'frozen') return !!u.status?.frozen;
            return true;
        });
    }
    if (roleFilter) users = users.filter(u => (u.role || 'user') === roleFilter);
    if (dateFrom) {
        const from = new Date(dateFrom).getTime();
        users = users.filter(u => (u.createdAt || 0) >= from);
    }
    if (dateTo) {
        const to = new Date(dateTo).getTime() + DAY_MS;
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

        return `
            <div class="user-card">
                <div class="row">
                    <span><input type="checkbox" class="bulk-check" data-uid="${u.uid}" /> ${u.avatar || '🙂'} ${u.name || 'Unknown'} ${badges.join('')}</span>
                    <span class="balance">${fmt(totalBal)} ৳ ${u.bonusBalance > 0 ? '(+' + fmt(u.bonusBalance) + ' bonus)' : ''}</span>
                </div>
                <div class="email">${u.email || ''} · ref: ${u.referralCode || '—'} · joined: ${u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'} · IP: ${u.ip || '—'}</div>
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
                    <button class="${s.depositFrozen ? 'success' : 'danger'}" onclick="toggleDepositFreeze('${u.uid}', ${!!s.depositFrozen})">${s.depositFrozen ? '✅ Unfreeze dep' : '🚫 Freeze dep'}</button>
                    <button class="${s.withdrawFrozen ? 'success' : 'danger'}" onclick="toggleWithdrawFreeze('${u.uid}', ${!!s.withdrawFrozen})">${s.withdrawFrozen ? '✅ Unfreeze wd' : '🚫 Freeze wd'}</button>
                    <button class="${s.banned ? 'success' : 'danger'}" onclick="toggleBan('${u.uid}', ${!!s.banned})">${s.banned ? '✅ Unban' : '🚫 Ban'}</button>
                    <button class="${s.frozen ? 'success' : 'danger'}" onclick="toggleFreeze('${u.uid}', ${!!s.frozen})">${s.frozen ? '✅ Unfreeze' : '🔒 Freeze'}</button>
                    ${u.ip ? `<button class="danger" onclick="banIP('${u.ip}')">🚫 Ban IP</button>` : ''}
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
        await logAdminAction(`Adjusted balance of ${snap.data().name || uid} by ${amt > 0 ? '+' : ''}${fmt(amt)} ৳`);
        await loadUsers();
        renderUserList();
    } catch (e) {
        showToast('Could not adjust balance', 'error');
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
        await logAdminAction(`Added ${fmt(amt)} ৳ bonus to ${snap.data().name || uid}`);
        await loadUsers();
        renderUserList();
    } catch (e) {
        showToast('Could not add bonus', 'error');
    }
}

async function resetBalance(uid) {
    if (!confirm('Reset this user\'s balance to 1000 ৳ and clear bonus?')) return;
    try {
        await db.collection('users').doc(uid).update({ balance: 1000, bonusBalance: 0 });
        showToast('Balance reset', 'success');
        await logAdminAction(`Reset balance for user ${uid}`);
        await loadUsers();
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
    const u = adminState.users.find(x => x.uid === uid);
    const reason = prompt(`Reason for ${value ? 'enabling' : 'disabling'} "${field}" for ${u?.name || uid}:`, '');
    if (reason === null) return;

    try {
        const update = { status: { [field]: value } };
        if (field === 'banned' && value) update.status.banReason = reason;
        if (field === 'frozen' && value) update.status.freezeReason = reason;

        await db.collection('users').doc(uid).set(update, { merge: true });
        await db.collection('notifications').add({
            uid,
            message: `Your account status changed: ${field} ${value ? 'enabled' : 'disabled'}${reason ? ' — ' + reason : ''}`,
            type: 'system',
            timestamp: Date.now(),
            read: false
        });
        await logAdminAction(`Set ${field}=${value} for ${u?.name || uid} (${reason || 'no reason'})`);
        showToast('Status updated', 'success');
        await loadUsers();
        renderUserList();
    } catch (e) {
        showToast('Could not update status', 'error');
    }
}

// ===== IP BANNING =====
async function loadBannedIPs() {
    try {
        const snap = await db.collection('bannedIPs').get();
        adminState.bannedIPs = snap.docs.map(d => d.data().ip);
    } catch (e) {
        adminState.bannedIPs = [];
    }
}

async function banIP(ip) {
    if (!ip || ip === '—') { showToast('No IP to ban', 'error'); return; }
    if (adminState.bannedIPs.includes(ip)) { showToast('This IP is already banned', 'error'); return; }
    try {
        await db.collection('bannedIPs').add({ ip, timestamp: Date.now() });
        adminState.bannedIPs.push(ip);
        await logAdminAction(`Banned IP ${ip}`);
        showToast(`Banned IP ${ip}`, 'success');
        const targets = adminState.users.filter(u => u.ip === ip);
        for (const u of targets) {
            await setStatus(u.uid, 'banned', true);
        }
        await loadUsers();
        renderUserList();
    } catch (e) {
        showToast('Could not ban IP', 'error');
    }
}

// ===== PROFILE MODAL =====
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
    document.getElementById('pIP').textContent = user.ip || '—';
    document.getElementById('pDevice').textContent = user.device || '—';

    document.getElementById('pTransactions').innerHTML = '<div style="color:var(--text-muted);">Loading…</div>';
    try {
        const snap = await db.collection('requests')
            .where('uid', '==', uid)
            .get();
        const rows = snap.docs.map(d => d.data()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 20);
        document.getElementById('pTransactions').innerHTML = rows.length
            ? rows.map(r => `<div>${r.type === 'deposit' ? '↗ Deposit' : '↘ Withdraw'} ${fmt(r.amount)} ৳ · ${r.status} · ${new Date(r.createdAt || Date.now()).toLocaleString()}</div>`).join('')
            : '<div style="color:var(--text-muted);">No activity yet.</div>';
    } catch (e) {
        document.getElementById('pTransactions').innerHTML = '<div style="color:var(--text-muted);">Could not load history.</div>';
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
        if (amt) await adjustBalance(profileUid, parseFloat(amt) || 0);
    } else if (action === 'ban') {
        await setStatus(profileUid, 'banned', true);
    } else if (action === 'freeze') {
        await setStatus(profileUid, 'frozen', true);
    } else if (action === 'delete') {
        if (!confirm('Permanently delete this user? This cannot be undone.')) return;
        try {
            await db.collection('users').doc(profileUid).delete();
            await logAdminAction(`Deleted user ${profileUid}`);
            showToast('User deleted', 'success');
            closeProfile();
            await loadUsers();
            renderUserList();
        } catch (e) {
            showToast('Could not delete user', 'error');
        }
    }
}

// ===== BULK ACTIONS =====
function openBulkActionModal() {
    document.getElementById('bulkModal').style.display = 'flex';
    document.getElementById('bulkUserList').innerHTML = adminState.users.map(u =>
        `<label style="display:block;padding:3px 0;"><input type="checkbox" class="bulk-item" data-uid="${u.uid}" /> ${u.name || 'Unknown'} (${u.email || '—'})</label>`
    ).join('');
}

function closeBulkModal() {
    document.getElementById('bulkModal').style.display = 'none';
}

function toggleBulkAll() {
    const checked = document.getElementById('bulkSelectAll').checked;
    document.querySelectorAll('.bulk-item').forEach(cb => cb.checked = checked);
}

async function executeBulkAction() {
    const uids = Array.from(document.querySelectorAll('.bulk-item:checked')).map(cb => cb.dataset.uid);
    if (!uids.length) { showToast('Select at least one user', 'error'); return; }

    const action = document.getElementById('bulkAction').value;
    if (!confirm(`Apply "${action}" to ${uids.length} user(s)?`)) return;

    try {
        for (const uid of uids) {
            if (action === 'ban') await setStatus(uid, 'banned', true);
            else if (action === 'unban') await setStatus(uid, 'banned', false);
            else if (action === 'freeze') await setStatus(uid, 'frozen', true);
            else if (action === 'unfreeze') await setStatus(uid, 'frozen', false);
            else if (action === 'delete') await db.collection('users').doc(uid).delete();
        }
        await logAdminAction(`Bulk ${action} on ${uids.length} user(s)`);
        showToast('Bulk action completed', 'success');
        closeBulkModal();
        await loadUsers();
        renderUserList();
    } catch (e) {
        showToast('Bulk action failed: ' + e.message, 'error');
    }
}

// ============================================================
//  REQUESTS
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
                <span class="user">${r.profileName || 'Unknown'}</span>
                <span class="amount">${r.type === 'deposit' ? 'Deposit' : 'Withdraw'} ${fmt(r.amount)} ৳</span>
            </div>
            <div class="meta">Method: ${r.method || 'n/a'}${r.trxId ? ' · TX: ' + r.trxId : ''}${r.withdrawNumber ? ' · Number: ' + r.withdrawNumber : ''} · ${new Date(r.createdAt || Date.now()).toLocaleString()}</div>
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
            // ===================================================
            //  PHASE 1: ALL READS
            // ===================================================
            const reqSnap = await tx.get(reqRef);
            if (!reqSnap.exists) return;
            const r = reqSnap.data();
            if (r.status !== 'pending') return;

            const userRef = db.collection('users').doc(r.uid);
            const userSnap = await tx.get(userRef);
            if (!userSnap.exists) {
                tx.update(reqRef, { status: 'denied', resolvedAt: Date.now() });
                return;
            }
            const depositor = userSnap.data();

            // Pre-read referral/affiliate docs if the deposit path might use them.
            // We read these unconditionally when a deposit has a referredBy so
            // we don't need any tx.get() later in the write phase.
            let settingsSnap = null;
            let refRef = null, refSnap = null;
            let affRef = null, affSnap = null;

            if (approve && r.type === 'deposit' && depositor.referredBy) {
                settingsSnap = await tx.get(db.collection('settings').doc('global'));

                // Referrer (recurring-deposit bonus) — needed when this is NOT
                // the referral's first processed deposit (per the existing flag logic)
                const isFirstDeposit = !depositor.referralBonusAwarded;
                if (adminState.adminSettings.referralEnabled && !isFirstDeposit) {
                    refRef = db.collection('users').doc(depositor.referredBy);
                    refSnap = await tx.get(refRef);
                }

                // Affiliate doc for commission payout
                affRef = db.collection('affiliates').doc(depositor.referredBy);
                affSnap = await tx.get(affRef);
            }

            // ===================================================
            //  PHASE 2: ALL WRITES
            // ===================================================
            if (!approve) {
                tx.update(reqRef, { status: 'denied', resolvedAt: Date.now() });
                return;
            }

            const bal = depositor.balance || 0;

            if (r.type === 'deposit') {
                const isFirstDeposit = !depositor.referralBonusAwarded;
                let bonusCredit = 0;

                if (depositor.emailVerified
                    && adminState.bonusSettings.depositBonusEnabled
                    && r.amount >= (adminState.bonusSettings.minDepositForBonus || 0)) {
                    bonusCredit = Math.min(
                        r.amount * ((adminState.bonusSettings.depositBonusPercent || 0) / 100),
                        adminState.bonusSettings.maxBonusAmount || Infinity
                    );
                }

                // Referral bonus for recurring deposits
                if (refRef && refSnap && refSnap.exists) {
                    const refBonus = r.amount * ((adminState.adminSettings.referralBonusPercent || 30) / 100);
                    tx.update(refRef, { balance: (refSnap.data().balance || 0) + refBonus });
                }
                if (refRef) {
                    tx.update(userRef, { referralBonusAwarded: true });
                }

                if (isFirstDeposit) tx.update(userRef, { hasClaimedWelcomeBonus: true });
                if (bonusCredit > 0) {
                    tx.update(userRef, { bonusBalance: (depositor.bonusBalance || 0) + bonusCredit });
                }
                tx.update(userRef, { balance: bal + r.amount });
                tx.update(reqRef, { status: 'approved', resolvedAt: Date.now() });

                // Affiliate commission — settings + affiliate doc already read in phase 1
                if (affRef && settingsSnap) {
                    let firstPct = 50, recurPct = 20;
                    if (settingsSnap.exists) {
                        const s = settingsSnap.data();
                        firstPct = s.affiliateFirstDepositPercent ?? 50;
                        recurPct = s.affiliateRecurringDepositPercent ?? 20;
                    }
                    const commissionPct = isFirstDeposit ? firstPct : recurPct;
                    const commissionAmount = r.amount * (commissionPct / 100);

                    if (commissionAmount > 0) {
                        const affData = affSnap.exists ? affSnap.data() : {
                            uid: depositor.referredBy,
                            totalEarnings: 0,
                            availableBalance: 0,
                            referredUsers: [],
                            commissions: []
                        };
                        if (!Array.isArray(affData.referredUsers)) affData.referredUsers = [];
                        if (!Array.isArray(affData.commissions)) affData.commissions = [];
                        if (!affData.referredUsers.includes(r.uid)) affData.referredUsers.push(r.uid);

                        affData.commissions.push({
                            userId: r.uid,
                            depositAmount: r.amount,
                            commission: commissionAmount,
                            type: isFirstDeposit ? 'first' : 'recurring',
                            timestamp: Date.now()
                        });
                        affData.totalEarnings = (affData.totalEarnings || 0) + commissionAmount;
                        affData.availableBalance = (affData.availableBalance || 0) + commissionAmount;
                        affData.updatedAt = Date.now();
                        tx.set(affRef, affData, { merge: true });
                    }
                }
            } else {
                // Withdrawal
                if (bal < r.amount) {
                    tx.update(reqRef, { status: 'denied', resolvedAt: Date.now() });
                    return;
                }
                tx.update(userRef, { balance: bal - r.amount });
                tx.update(reqRef, { status: 'approved', resolvedAt: Date.now() });
            }
        });

        showToast('Request resolved', 'success');
        await logAdminAction(`Resolved request ${id} — ${approve ? 'approved' : 'denied'}`);
        await loadRequests();
        renderRequestList();
        renderDashboard();
        refreshChartData();
    } catch (e) {
        showToast('Could not resolve: ' + e.message, 'error');
    }
}
// ============================================================
//  SETTINGS
// ============================================================
async function loadSettings() {
    try {
        const doc = await db.collection('settings').doc('global').get();
        if (doc.exists) adminState.adminSettings = doc.data();
        renderSettingsForm();
    } catch (e) { /* silent */ }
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
        document.getElementById('settingsStatus').textContent = '✅ Saved';
        document.getElementById('settingsStatus').style.color = 'var(--green)';
        showToast('Site settings saved', 'success');
        await logAdminAction('Updated site settings');
    } catch (e) {
        document.getElementById('settingsStatus').textContent = '❌ ' + e.message;
        document.getElementById('settingsStatus').style.color = 'var(--red)';
        showToast('Could not save', 'error');
    }
}

// ===== BONUS =====
async function loadBonusSettings() {
    try {
        const doc = await db.collection('settings').doc('global').get();
        if (doc.exists) {
            const d = doc.data();
            adminState.bonusSettings = {
                welcomeBonusEnabled: d.welcomeBonusEnabled ?? true,
                welcomeBonusAmount: d.welcomeBonusAmount ?? 200,
                depositBonusEnabled: d.depositBonusEnabled ?? false,
                depositBonusPercent: d.depositBonusPercent ?? 0,
                minDepositForBonus: d.minDepositForBonus ?? 0,
                maxBonusAmount: d.maxBonusAmount ?? 0,
                wageringRequirement: d.wageringRequirement ?? 3
            };
        }
        renderBonusSettingsForm();
    } catch (e) { /* silent */ }
}

function renderBonusSettingsForm() {
    const b = adminState.bonusSettings;
    document.getElementById('toggleWelcomeBonus').classList.toggle('on', !!b.welcomeBonusEnabled);
    document.getElementById('toggleDepositBonus').classList.toggle('on', !!b.depositBonusEnabled);
    document.getElementById('welcomeBonusAmount').value = b.welcomeBonusAmount ?? 0;
    document.getElementById('depositBonusPercent').value = b.depositBonusPercent ?? 0;
    document.getElementById('minDepositForBonus').value = b.minDepositForBonus ?? 0;
    document.getElementById('maxBonusAmount').value = b.maxBonusAmount ?? 0;
    document.getElementById('wageringRequirement').value = b.wageringRequirement ?? 0;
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
        document.getElementById('bonusStatus').textContent = '✅ Saved';
        document.getElementById('bonusStatus').style.color = 'var(--green)';
        showToast('Bonus settings saved', 'success');
        await logAdminAction('Updated bonus settings');
    } catch (e) {
        document.getElementById('bonusStatus').textContent = '❌ ' + e.message;
        document.getElementById('bonusStatus').style.color = 'var(--red)';
        showToast('Could not save', 'error');
    }
}

// ===== AFFILIATE SETTINGS =====
async function loadAffiliateSettings() {
    try {
        const doc = await db.collection('settings').doc('global').get();
        if (doc.exists) {
            const d = doc.data();
            document.getElementById('affiliateFirstDepositPct').value = d.affiliateFirstDepositPercent ?? 50;
            document.getElementById('affiliateRecurringDepositPct').value = d.affiliateRecurringDepositPercent ?? 20;
        }
    } catch (e) { /* silent */ }
}

async function saveAffiliateSettings() {
    const firstPct = parseFloat(document.getElementById('affiliateFirstDepositPct').value) || 50;
    const recurPct = parseFloat(document.getElementById('affiliateRecurringDepositPct').value) || 20;
    try {
        await db.collection('settings').doc('global').set({
            affiliateFirstDepositPercent: firstPct,
            affiliateRecurringDepositPercent: recurPct
        }, { merge: true });
        document.getElementById('affiliateSettingsStatus').textContent = '✅ Saved';
        document.getElementById('affiliateSettingsStatus').style.color = 'var(--green)';
        showToast('Affiliate settings saved', 'success');
        await logAdminAction('Updated affiliate commission settings');
    } catch (e) {
        document.getElementById('affiliateSettingsStatus').textContent = '❌ ' + e.message;
        document.getElementById('affiliateSettingsStatus').style.color = 'var(--red)';
        showToast('Could not save', 'error');
    }
}

// ===== RATE LIMIT =====
async function loadRateLimitSettings() {
    try {
        const doc = await db.collection('settings').doc('global').get();
        if (doc.exists) {
            const d = doc.data();
            adminState.rateLimit = {
                enabled: d.rateLimitEnabled ?? false,
                perMinute: d.rateLimitPerMinute ?? 10,
                cooldown: d.rateLimitCooldown ?? 3
            };
        }
        renderRateLimitForm();
    } catch (e) { /* silent */ }
}

function renderRateLimitForm() {
    document.getElementById('toggleRateLimit').classList.toggle('on', !!adminState.rateLimit.enabled);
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
        document.getElementById('rateLimitStatus').textContent = '✅ Saved';
        document.getElementById('rateLimitStatus').style.color = 'var(--green)';
        showToast('Rate limit settings saved', 'success');
        await logAdminAction('Updated rate limit settings');
    } catch (e) {
        document.getElementById('rateLimitStatus').textContent = '❌ ' + e.message;
        document.getElementById('rateLimitStatus').style.color = 'var(--red)';
        showToast('Could not save', 'error');
    }
}

// ===== PAYMENT METHODS =====
async function loadPaymentMethods() {
    try {
        const doc = await db.collection('settings').doc('paymentMethods').get();
        if (doc.exists) {
            const saved = doc.data();
            adminState.paymentMethods = {
                bkash:  { ...DEFAULT_PAYMENT_METHODS.bkash,  ...(saved.bkash  || {}) },
                nagad:  { ...DEFAULT_PAYMENT_METHODS.nagad,  ...(saved.nagad  || {}) },
                rocket: { ...DEFAULT_PAYMENT_METHODS.rocket, ...(saved.rocket || {}) }
            };
        }
        // else keep the defaults already in adminState
    } catch (e) { /* silent — keep defaults */ }
    renderPaymentMethodsForm();
}

function renderPaymentMethodsForm() {
    const wrap = document.getElementById('paymentMethodsForm');
    if (!wrap) return;

    const methods = adminState.paymentMethods || DEFAULT_PAYMENT_METHODS;

    wrap.innerHTML = ['bkash', 'nagad', 'rocket'].map(key => {
        const m = methods[key] || DEFAULT_PAYMENT_METHODS[key];
        return `
            <div class="pmRow">
                <label class="pmToggle">
                    <input type="checkbox" id="pmEnabled-${key}" ${m.enabled !== false ? 'checked' : ''}>
                    <span>${m.name || key}</span>
                </label>
                <input type="text" id="pmName-${key}" placeholder="Display name" value="${m.name || ''}" />
                <input type="text" id="pmNumber-${key}" placeholder="Merchant number" value="${m.number || ''}" />
            </div>
        `;
    }).join('');
}

async function savePaymentMethods() {
    const payload = {};
    let hasError = false;

    ['bkash', 'nagad', 'rocket'].forEach(key => {
        const name = document.getElementById('pmName-' + key)?.value.trim() || key;
        const number = document.getElementById('pmNumber-' + key)?.value.trim() || '';
        const enabled = document.getElementById('pmEnabled-' + key)?.checked || false;

        if (enabled && !number) {
            hasError = true;
            showToast(`${name}: merchant number is required when enabled`, 'error');
        }

        payload[key] = { name, number, enabled };
    });

    if (hasError) return;

    try {
        await db.collection('settings').doc('paymentMethods').set(payload, { merge: true });
        adminState.paymentMethods = payload;
        document.getElementById('paymentMethodsStatus').textContent = '✅ Saved';
        document.getElementById('paymentMethodsStatus').style.color = 'var(--green)';
        showToast('Payment methods saved', 'success');
        await logAdminAction('Updated payment methods');
    } catch (e) {
        document.getElementById('paymentMethodsStatus').textContent = '❌ ' + e.message;
        document.getElementById('paymentMethodsStatus').style.color = 'var(--red)';
        showToast('Could not save payment methods', 'error');
    }
}

// ===== MAINTENANCE MODE =====
async function loadMaintenance() {
    try {
        const doc = await db.collection('settings').doc('maintenance').get();
        if (doc.exists) {
            const d = doc.data();
            adminState.maintenance = {
                enabled: d.enabled === true,
                message: d.message || ''
            };
        }
    } catch (e) { /* silent */ }
    renderMaintenanceForm();
}

function renderMaintenanceForm() {
    const m = adminState.maintenance || {};
    document.getElementById('toggleMaintenance')?.classList.toggle('on', m.enabled === true);
    const msgEl = document.getElementById('maintenanceMessage');
    if (msgEl) msgEl.value = m.message || '';
}

function toggleMaintenanceSetting() {
    adminState.maintenance.enabled = !adminState.maintenance.enabled;
    document.getElementById('toggleMaintenance')?.classList.toggle('on', adminState.maintenance.enabled);
}

async function saveMaintenance() {
    const enabled = document.getElementById('toggleMaintenance')?.classList.contains('on') || false;
    const message = document.getElementById('maintenanceMessage')?.value.trim()
        || 'We are performing scheduled maintenance. Please check back shortly.';

    try {
        await db.collection('settings').doc('maintenance').set({
            enabled,
            message,
            updatedAt: Date.now()
        }, { merge: true });
        adminState.maintenance = { enabled, message };

        const statusEl = document.getElementById('maintenanceStatus');
        if (statusEl) {
            statusEl.textContent = enabled ? '🛠️ Maintenance is LIVE' : '✅ Site is live';
            statusEl.style.color = enabled ? 'var(--gold)' : 'var(--green)';
        }
        showToast(enabled ? 'Maintenance mode enabled' : 'Maintenance mode disabled', 'success');
        await logAdminAction(`Maintenance mode ${enabled ? 'enabled' : 'disabled'}`);
    } catch (e) {
        const statusEl = document.getElementById('maintenanceStatus');
        if (statusEl) {
            statusEl.textContent = '❌ ' + e.message;
            statusEl.style.color = 'var(--red)';
        }
        showToast('Could not save maintenance settings', 'error');
    }
}

// ============================================================
//  PROMOTIONS
// ============================================================
async function loadPromotions() {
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
        el.innerHTML = '<div class="empty-state">No promotions yet.</div>';
        return;
    }
    el.innerHTML = adminState.promotions.map(p => `
        <div class="promo-item">
            <div class="top">
                <span class="title">${p.title}</span>
                <span class="badge">${p.target || 'all'}</span>
            </div>
            <div class="desc">${p.desc || ''} · ${p.bonusPct}% up to ${fmt(p.maxBonus)} ৳ · min ${fmt(p.minDeposit)} ৳</div>
            <div class="meta">${p.start ? new Date(p.start).toLocaleDateString() : '—'} → ${p.end ? new Date(p.end).toLocaleDateString() : '—'}${p.ab ? ' · A/B Test' : ''}</div>
            <div class="actions">
                <button onclick="openPromoModal('${p.id}')"><i class="fas fa-edit"></i> Edit</button>
                <button class="delete" onclick="deletePromo('${p.id}')"><i class="fas fa-trash"></i> Delete</button>
            </div>
        </div>
    `).join('');
}

function openPromoModal(promoId) {
    document.getElementById('promoModal').style.display = 'flex';

    if (promoId) {
        const p = adminState.promotions.find(x => x.id === promoId);
        if (!p) return;
        document.getElementById('promoModalTitle').textContent = 'Edit promotion';
        document.getElementById('promoTitle').value = p.title || '';
        document.getElementById('promoDesc').value = p.desc || '';
        document.getElementById('promoBonusPct').value = p.bonusPct ?? 0;
        document.getElementById('promoMaxBonus').value = p.maxBonus ?? 0;
        document.getElementById('promoMinDeposit').value = p.minDeposit ?? 0;
        document.getElementById('promoTarget').value = p.target || 'all';
        document.getElementById('promoStart').value = p.start ? new Date(p.start).toISOString().slice(0, 16) : '';
        document.getElementById('promoEnd').value = p.end ? new Date(p.end).toISOString().slice(0, 16) : '';
        document.getElementById('promoEditId').value = p.id;
        document.getElementById('promoAbToggle').classList.toggle('on', !!p.ab);
    } else {
        document.getElementById('promoModalTitle').textContent = 'Create promotion';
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

    if (!title || !desc || !start || !end) { showToast('Please fill in all fields', 'error'); return; }

    const data = { title, desc, bonusPct, maxBonus, minDeposit, target, start, end, ab };
    try {
        await db.collection('promotions').doc(id).set(data, { merge: true });
        const existing = adminState.promotions.find(p => p.id === id);
        if (existing) Object.assign(existing, data);
        else adminState.promotions.push({ id, ...data });

        await logAdminAction(`${existing ? 'Updated' : 'Created'} promotion "${title}"`);
        renderPromoList();
        closePromoModal();
        showToast('Promotion saved', 'success');
    } catch (e) {
        showToast('Could not save promotion', 'error');
    }
}

async function deletePromo(id) {
    if (!confirm('Delete this promotion?')) return;
    try {
        await db.collection('promotions').doc(id).delete();
        adminState.promotions = adminState.promotions.filter(p => p.id !== id);
        await logAdminAction(`Deleted promotion ${id}`);
        renderPromoList();
        showToast('Promotion deleted', 'success');
    } catch (e) {
        showToast('Could not delete', 'error');
    }
}

// ============================================================
//  LOTTERY
// ============================================================
async function loadLotteries() {
    try {
        const snap = await db.collection('lotteries').orderBy('drawAt', 'desc').limit(100).get();
        adminState.lotteries = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        renderLotteryList();
    } catch (e) {
        adminState.lotteries = [];
        const el = document.getElementById('lotteryList');
        if (el) el.innerHTML = '<div class="empty-state">Could not load lotteries.</div>';
    }
}

function renderLotteryList() {
    const el = document.getElementById('lotteryList');
    if (!el) return;
    if (!adminState.lotteries.length) {
        el.innerHTML = '<div class="empty-state">No lotteries yet. Click "New lottery" to create one.</div>';
        return;
    }

    el.innerHTML = adminState.lotteries.map(l => {
        const statusColor = l.status === 'open' ? 'var(--green)'
            : l.status === 'drawn' ? 'var(--gold)'
            : l.status === 'cancelled' ? 'var(--red)'
            : 'var(--text-muted)';
        const sold = l.ticketCount || 0;
        const pct = l.poolSize ? Math.min(100, (sold / l.poolSize) * 100) : 0;
        const medals = ['🥇', '🥈', '🥉'];
        const prizes = (l.prizes || []).filter(p => p.amount > 0).map((p, i) =>
            `<span style="color:var(--gold);font-weight:700;">${medals[i] || '#' + (i + 1)} ${fmt(p.amount)}৳</span>`
        ).join(' · ');
        const drawAt = l.drawAt ? new Date(l.drawAt).toLocaleString() : '—';
        const canEdit = l.status === 'open';
        const canDraw = (l.status === 'open' || l.status === 'closed') && Date.now() >= (l.drawAt || 0);

        return `
            <div class="lotteryAdminRow">
                <div class="lar-head">
                    <div>
                        <strong style="font-size:15px;">${l.title}</strong>
                        <span class="badge-status" style="background:${statusColor};color:#fff;margin-left:6px;">${(l.status || '').toUpperCase()}</span>
                        <span class="badge-status" style="background:var(--bg-panel2);color:var(--text-muted);border:1px solid var(--border);">${l.category}</span>
                    </div>
                    <div style="color:var(--gold);font-weight:800;">${fmt(l.entryFee)} ৳ entry</div>
                </div>
                <div class="email">
                    Draw: ${drawAt} · Pool: ${sold}/${l.poolSize} · Min: ${l.minTickets || 0} tickets
                </div>
                <div style="font-size:12px;color:var(--text-muted);margin:4px 0;">Prizes: ${prizes || '—'}</div>
                <div class="progress" style="margin:6px 0;"><div class="progress-fill" style="width:${pct}%"></div></div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
                    ${canEdit ? `<button class="btn-sm" onclick="openLotteryModal('${l.id}')"><i class="fas fa-edit"></i> Edit</button>` : ''}
                    ${canDraw ? `<button class="btn-sm success" onclick="drawLotteryNow('${l.id}')"><i class="fas fa-trophy"></i> Draw now</button>` : ''}
                    ${l.status === 'open' ? `<button class="btn-sm danger" onclick="cancelLottery('${l.id}')"><i class="fas fa-ban"></i> Cancel</button>` : ''}
                    ${l.status !== 'open' ? `<button class="btn-sm danger" onclick="deleteLottery('${l.id}')"><i class="fas fa-trash"></i> Delete</button>` : ''}
                    ${l.winners && l.winners.length ? `<button class="btn-sm" onclick="viewLotteryWinners('${l.id}')"><i class="fas fa-eye"></i> Winners</button>` : ''}
                </div>
            </div>
        `;
    }).join('');
}

function openLotteryModal(lotteryId) {
    const modal = document.getElementById('lotteryModal');
    modal.style.display = 'flex';

    if (lotteryId) {
        const l = adminState.lotteries.find(x => x.id === lotteryId);
        if (!l) return;
        document.getElementById('lotteryModalTitle').textContent = 'Edit lottery';
        document.getElementById('lotTitle').value = l.title || '';
        document.getElementById('lotDesc').value = l.description || '';
        document.getElementById('lotCategory').value = l.category || '100';
        document.getElementById('lotEntryFee').value = l.entryFee || 100;
        document.getElementById('lotPoolSize').value = l.poolSize || 100;
        document.getElementById('lotMinTickets').value = l.minTickets || 10;
        document.getElementById('lotStartAt').value = l.startAt ? toLocalInput(l.startAt) : '';
        document.getElementById('lotDrawAt').value = l.drawAt ? toLocalInput(l.drawAt) : '';
        document.getElementById('lotEditId').value = l.id;
        document.getElementById('prizeRows').innerHTML = '';
        (l.prizes || []).forEach(p => addPrizeRow(p.place, p.amount));
        updatePrizeValidation();
    } else {
        document.getElementById('lotteryModalTitle').textContent = 'Create lottery';
        document.getElementById('lotTitle').value = '';
        document.getElementById('lotDesc').value = '';
        document.getElementById('lotCategory').value = '100';
        document.getElementById('lotEntryFee').value = 100;
        document.getElementById('lotPoolSize').value = 100;
        document.getElementById('lotMinTickets').value = 10;

        const now = new Date();
        const draw = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        document.getElementById('lotStartAt').value = toLocalInput(now.getTime());
        document.getElementById('lotDrawAt').value = toLocalInput(draw.getTime());
        document.getElementById('lotEditId').value = '';

        document.getElementById('prizeRows').innerHTML = '';
        addPrizeRow(1, 5000);
        addPrizeRow(2, 2500);
        addPrizeRow(3, 1000);
        updatePrizeValidation();
    }
}

function toLocalInput(ts) {
    const d = new Date(ts);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function closeLotteryModal() {
    document.getElementById('lotteryModal').style.display = 'none';
}

function addPrizeRow(place, amount) {
    const wrap = document.getElementById('prizeRows');
    const rows = wrap.querySelectorAll('.prizeRow');
    const nextPlace = place || (rows.length + 1);
    const div = document.createElement('div');
    div.className = 'prizeRow';
    div.innerHTML = `
        <span>#${nextPlace}</span>
        <input type="number" class="prizeAmount" value="${amount ?? 0}" min="0" step="100" oninput="updatePrizeValidation()" />
        <span>৳</span>
        <button type="button" onclick="this.parentElement.remove(); renumberPrizes(); updatePrizeValidation();">×</button>
    `;
    wrap.appendChild(div);
    updatePrizeValidation();
}

function renumberPrizes() {
    document.querySelectorAll('#prizeRows .prizeRow').forEach((row, i) => {
        const span = row.querySelector('span');
        if (span) span.textContent = '#' + (i + 1);
    });
}

function getPrizeList() {
    const out = [];
    document.querySelectorAll('#prizeRows .prizeRow').forEach((row, i) => {
        const amt = parseFloat(row.querySelector('.prizeAmount').value) || 0;
        if (amt > 0) out.push({ place: i + 1, amount: amt });
    });
    return out;
}

function updatePrizeValidation() {
    const el = document.getElementById('prizeValidation');
    if (!el) return;
    const entryFee = parseFloat(document.getElementById('lotEntryFee').value) || 0;
    const poolSize = parseFloat(document.getElementById('lotPoolSize').value) || 0;
    const minTickets = parseFloat(document.getElementById('lotMinTickets').value) || 0;
    const prizes = getPrizeList();
    const total = prizes.reduce((s, p) => s + p.amount, 0);
    const maxPool = entryFee * poolSize;
    const minPool = entryFee * minTickets;

    let msg = `Total prizes: ${fmt(total)} ৳ · Max pool: ${fmt(maxPool)} ৳ (${poolSize} × ${entryFee})`;
    let color = 'var(--green)';

    if (total > maxPool) {
        msg += ' ⚠️ Prizes exceed max pool value';
        color = 'var(--red)';
    } else if (total > minPool) {
        msg += ` ⚠️ Prizes exceed min-pool value (${fmt(minPool)} ৳ at ${minTickets} tickets) — draw may cancel if not enough tickets sell`;
        color = 'var(--gold)';
    } else {
        msg += ' ✓';
    }

    el.textContent = msg;
    el.style.color = color;
}

async function saveLottery() {
    const editId = document.getElementById('lotEditId').value;
    const title = document.getElementById('lotTitle').value.trim();
    const description = document.getElementById('lotDesc').value.trim();
    const category = document.getElementById('lotCategory').value;
    const entryFee = parseFloat(document.getElementById('lotEntryFee').value) || 0;
    const poolSize = parseInt(document.getElementById('lotPoolSize').value) || 0;
    const minTickets = parseInt(document.getElementById('lotMinTickets').value) || 0;
    const startAt = new Date(document.getElementById('lotStartAt').value).getTime();
    const drawAt = new Date(document.getElementById('lotDrawAt').value).getTime();
    const prizes = getPrizeList();

    if (!title) return showToast('Enter a title', 'error');
    if (entryFee <= 0) return showToast('Entry fee must be positive', 'error');
    if (poolSize < 2) return showToast('Pool size must be at least 2', 'error');
    if (minTickets < 1 || minTickets > poolSize) return showToast('Min tickets must be 1..pool size', 'error');
    if (!startAt || !drawAt) return showToast('Set start and draw times', 'error');
    if (drawAt <= startAt) return showToast('Draw time must be after start', 'error');
    if (!prizes.length) return showToast('Add at least one prize', 'error');

    const totalPrizes = prizes.reduce((s, p) => s + p.amount, 0);
    if (totalPrizes > entryFee * poolSize) {
        return showToast('Prizes exceed max pool value — reduce prizes or increase pool', 'error');
    }

    const payload = {
        title,
        description,
        category,
        entryFee,
        poolSize,
        minTickets,
        startAt,
        drawAt,
        prizes,
        updatedAt: Date.now()
    };

    try {
        if (editId) {
            await db.collection('lotteries').doc(editId).update(payload);
            showToast('Lottery updated', 'success');
        } else {
            const serverSeed = randomHex(32);
            const serverSeedHash = await sha256Hex(serverSeed);
            payload.serverSeed = serverSeed;
            payload.serverSeedHash = serverSeedHash;
            payload.nonce = 1;
            payload.status = 'open';
            payload.ticketCount = 0;
            payload.winners = [];
            payload.prizePool = 0;
            payload.createdAt = Date.now();
            payload.createdBy = firebase.auth().currentUser?.uid || 'admin';

            await db.collection('lotteries').add(payload);
            showToast('Lottery created', 'success');
        }
        await logAdminAction(`${editId ? 'Updated' : 'Created'} lottery "${title}"`);
        closeLotteryModal();
        await loadLotteries();
    } catch (e) {
        showToast('Could not save: ' + e.message, 'error');
    }
}

async function drawLotteryNow(lotteryId) {
    if (!confirm('Trigger the draw now? Winners will be paid immediately.')) return;
    try {
        const ticketsSnap = await db.collection('lotteryTickets').where('lotteryId', '==', lotteryId).get();
        const tickets = ticketsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        if (!tickets.length) {
            showToast('No tickets sold — nothing to draw', 'error');
            return;
        }

        const ref = db.collection('lotteries').doc(lotteryId);
        const snap = await ref.get();
        const lottery = snap.data();
        if (lottery.status === 'drawn' || lottery.status === 'cancelled') {
            showToast('Already ' + lottery.status, 'error');
            return;
        }

        // ===== CANCEL PATH — not enough tickets =====
        if (tickets.length < (lottery.minTickets || 0)) {
            await db.runTransaction(async tx => {
                // Phase 1: reads
                const lotterySnap = await tx.get(ref);
                if (!lotterySnap.exists) return;
                const d = lotterySnap.data();
                if (d.status === 'drawn' || d.status === 'cancelled') return;

                // Read each unique user doc exactly once
                const uniqueUids = [...new Set(tickets.map(t => t.uid))];
                const userRefs = new Map();
                const userSnaps = new Map();
                for (const uid of uniqueUids) {
                    const uRef = db.collection('users').doc(uid);
                    const uSnap = await tx.get(uRef);
                    userRefs.set(uid, uRef);
                    userSnaps.set(uid, uSnap);
                }

                // Phase 2: writes
                // Sum refunds per user
                const refundsByUid = new Map();
                for (const t of tickets) {
                    refundsByUid.set(t.uid, (refundsByUid.get(t.uid) || 0) + (t.entryFee || 0));
                }
                for (const [uid, totalRefund] of refundsByUid) {
                    const uSnap = userSnaps.get(uid);
                    if (uSnap && uSnap.exists) {
                        tx.update(userRefs.get(uid), {
                            balance: (uSnap.data().balance || 0) + totalRefund
                        });
                    }
                }

                tx.update(ref, {
                    status: 'cancelled',
                    cancelledAt: Date.now(),
                    cancelReason: `Only ${tickets.length} of ${lottery.minTickets} min tickets sold`
                });
            });
            showToast(`Cancelled — only ${tickets.length}/${lottery.minTickets} tickets sold. Refunded.`, 'success');
            await loadLotteries();
            return;
        }

        // ===== DRAW PATH =====
        // Compute winners outside the transaction
        const prizeList = (lottery.prizes || []).filter(p => p.amount > 0);
        const winners = await computeWinners(
            tickets, Math.min(prizeList.length, tickets.length),
            lottery.serverSeed, lotteryId, lottery.nonce || 1
        );
        for (let i = 0; i < winners.length; i++) winners[i].prize = prizeList[i].amount;

        await db.runTransaction(async tx => {
            // Phase 1: reads
            const lotterySnap = await tx.get(ref);
            const d = lotterySnap.data();
            if (d.status === 'drawn' || d.status === 'cancelled') return;

            const uniqueUids = [...new Set(winners.map(w => w.uid))];
            const userRefs = new Map();
            const userSnaps = new Map();
            for (const uid of uniqueUids) {
                const uRef = db.collection('users').doc(uid);
                const uSnap = await tx.get(uRef);
                userRefs.set(uid, uRef);
                userSnaps.set(uid, uSnap);
            }

            // Phase 2: writes
            // Sum all prizes per user — one user can win multiple places
            const prizesByUid = new Map();
            for (const w of winners) {
                prizesByUid.set(w.uid, (prizesByUid.get(w.uid) || 0) + (w.prize || 0));
            }
            for (const [uid, totalPrize] of prizesByUid) {
                const uSnap = userSnaps.get(uid);
                if (uSnap && uSnap.exists) {
                    tx.update(userRefs.get(uid), {
                        balance: (uSnap.data().balance || 0) + totalPrize
                    });
                }
            }

            // One notification per winning ticket
            for (const w of winners) {
                tx.set(db.collection('notifications').doc(), {
                    uid: w.uid,
                    message: `🎉 You won ${fmt(w.prize)} ৳ (place #${w.place}) in "${lottery.title}"!`,
                    type: 'admin', timestamp: Date.now(), read: false
                });
            }

            tx.update(ref, {
                status: 'drawn',
                drawnAt: Date.now(),
                drawnBy: firebase.auth().currentUser?.uid || 'admin',
                winners,
                prizePool: tickets.length * lottery.entryFee
            });
        });

        showToast(`Draw complete — ${winners.length} winners paid`, 'success');
        await logAdminAction(`Manually drew lottery "${lottery.title}" (${winners.length} winners)`);
        await loadLotteries();
    } catch (e) {
        showToast('Draw failed: ' + e.message, 'error');
    }
}
async function cancelLottery(lotteryId) {
    if (!confirm('Cancel this lottery? All ticket holders will be refunded.')) return;
    try {
        const ref = db.collection('lotteries').doc(lotteryId);
        const snap = await ref.get();
        if (!snap.exists) return;
        if (snap.data().status !== 'open') return showToast('Not open', 'error');

        const ticketsSnap = await db.collection('lotteryTickets').where('lotteryId', '==', lotteryId).get();
        const tickets = ticketsSnap.docs.map(d => d.data());

        await db.runTransaction(async tx => {
            // Phase 1: reads
            const lotterySnap = await tx.get(ref);
            if (!lotterySnap.exists) return;
            if (lotterySnap.data().status !== 'open') return;

            const uniqueUids = [...new Set(tickets.map(t => t.uid))];
            const userRefs = new Map();
            const userSnaps = new Map();
            for (const uid of uniqueUids) {
                const uRef = db.collection('users').doc(uid);
                const uSnap = await tx.get(uRef);
                userRefs.set(uid, uRef);
                userSnaps.set(uid, uSnap);
            }

            // Phase 2: writes
            // Sum refunds per user
            const refundsByUid = new Map();
            for (const t of tickets) {
                refundsByUid.set(t.uid, (refundsByUid.get(t.uid) || 0) + (t.entryFee || 0));
            }
            for (const [uid, totalRefund] of refundsByUid) {
                const uSnap = userSnaps.get(uid);
                if (uSnap && uSnap.exists) {
                    tx.update(userRefs.get(uid), {
                        balance: (uSnap.data().balance || 0) + totalRefund
                    });
                }
            }

            tx.update(ref, {
                status: 'cancelled',
                cancelledAt: Date.now(),
                cancelReason: 'Cancelled by admin'
            });
        });

        showToast(`Cancelled — ${tickets.length} tickets refunded`, 'success');
        await logAdminAction(`Cancelled lottery ${lotteryId}`);
        await loadLotteries();
    } catch (e) {
        showToast('Could not cancel: ' + e.message, 'error');
    }
}
async function deleteLottery(lotteryId) {
    if (!confirm('Permanently delete this lottery and its ticket records?')) return;
    try {
        const ticketsSnap = await db.collection('lotteryTickets').where('lotteryId', '==', lotteryId).get();
        const batch = db.batch();
        ticketsSnap.docs.forEach(d => batch.delete(d.ref));
        batch.delete(db.collection('lotteries').doc(lotteryId));
        await batch.commit();
        showToast('Lottery deleted', 'success');
        await logAdminAction(`Deleted lottery ${lotteryId}`);
        await loadLotteries();
    } catch (e) {
        showToast('Delete failed: ' + e.message, 'error');
    }
}

function viewLotteryWinners(lotteryId) {
    const l = adminState.lotteries.find(x => x.id === lotteryId);
    if (!l || !l.winners) return;
    const medals = ['🥇', '🥈', '🥉'];
    alert(`Winners for "${l.title}":\n\n` + l.winners.map(w =>
        `${medals[w.place - 1] || '#' + w.place} ${w.userName} (pool #${w.poolNumber}) — ${fmt(w.prize)} ৳`
    ).join('\n'));
}

// ============================================================
//  AFFILIATES
// ============================================================
async function loadAffiliateRequests() {
    const filter = document.getElementById('affiliateStatusFilter')?.value || 'pending';
    const list = document.getElementById('affiliateRequestsList');
    try {
        let query = db.collection('affiliates');
        if (filter !== 'all') query = query.where('status', '==', filter);

        const snap = await query.get();
        if (snap.empty) {
            list.innerHTML = '<div class="empty-state">No affiliate applications.</div>';
            return;
        }
        list.innerHTML = snap.docs.map(doc => {
            const data = doc.data();
            const uid = doc.id;
            const color = data.status === 'pending' ? 'var(--gold)' : data.status === 'active' ? 'var(--green)' : 'var(--red)';
            return `
                <div class="user-card" style="border-left:3px solid ${color};">
                    <div class="row">
                        <span><strong>${data.name || 'User'}</strong> (${data.email || ''})</span>
                        <span class="badge-status" style="background:${color};">${(data.status || '').toUpperCase()}</span>
                    </div>
                    <div class="email">UID: ${uid} · Applied: ${data.createdAt ? new Date(data.createdAt).toLocaleString() : '—'}</div>
                    ${data.status === 'pending' ? `
                        <div class="actions">
                            <button class="success" onclick="approveAffiliate('${uid}')">✅ Approve</button>
                            <button class="danger" onclick="rejectAffiliate('${uid}')">❌ Reject</button>
                        </div>
                    ` : ''}
                </div>
            `;
        }).join('');
    } catch (e) {
        list.innerHTML = '<div class="empty-state">Could not load affiliates.</div>';
    }
}

async function approveAffiliate(uid) {
    if (!confirm('Approve this affiliate?')) return;
    try {
        const token = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate-approve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
            body: JSON.stringify({ uid, action: 'approve' })
        });
        const data = await res.json();
        if (data.success) {
            showToast('Affiliate approved', 'success');
            await logAdminAction(`Approved affiliate ${uid}`);
            loadAffiliateRequests();
        } else {
            showToast('Error: ' + (data.error || 'Unknown'), 'error');
        }
    } catch (e) {
        showToast('Error: ' + e.message, 'error');
    }
}

async function rejectAffiliate(uid) {
    if (!confirm('Reject this affiliate application?')) return;
    try {
        const token = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate-approve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
            body: JSON.stringify({ uid, action: 'reject' })
        });
        const data = await res.json();
        if (data.success) {
            showToast('Affiliate rejected', 'success');
            await logAdminAction(`Rejected affiliate ${uid}`);
            loadAffiliateRequests();
        } else {
            showToast('Error: ' + (data.error || 'Unknown'), 'error');
        }
    } catch (e) {
        showToast('Error: ' + e.message, 'error');
    }
}

// ===== AFFILIATE WITHDRAWALS =====
async function loadAffiliateWithdrawals() {
    const list = document.getElementById('affiliateWithdrawalsList');
    try {
        const snap = await db.collection('affiliateWithdrawals')
            .orderBy('createdAt', 'desc')
            .limit(100)
            .get();
        if (snap.empty) {
            list.innerHTML = '<div class="empty-state">No withdrawal requests.</div>';
            return;
        }
        list.innerHTML = snap.docs.map(doc => {
            const data = doc.data();
            const id = doc.id;
            const color = data.status === 'pending' ? 'var(--gold)' : data.status === 'approved' ? 'var(--green)' : 'var(--red)';
            return `
                <div class="user-card" style="border-left:3px solid ${color};">
                    <div class="row">
                        <span><strong>${fmt(data.amount)} ৳</strong> · <span style="color:${color};font-weight:700;text-transform:capitalize;">${data.status}</span></span>
                    </div>
                    <div class="email">Affiliate: ${data.affiliateUid}${data.bankDetails ? ' · Bank: ' + data.bankDetails : ''} · ${data.createdAt ? new Date(data.createdAt).toLocaleString() : '—'}</div>
                    ${data.status === 'pending' ? `
                        <div class="actions">
                            <button class="success" onclick="approveAffiliateWithdrawal('${id}')">✅ Approve</button>
                            <button class="danger" onclick="rejectAffiliateWithdrawal('${id}')">❌ Reject</button>
                        </div>
                    ` : ''}
                </div>
            `;
        }).join('');
    } catch (e) {
        list.innerHTML = '<div class="empty-state">Could not load withdrawals.</div>';
    }
}

async function approveAffiliateWithdrawal(id) {
    if (!confirm('Approve this withdrawal request?')) return;
    try {
        const token = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate-withdraw-approve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
            body: JSON.stringify({ requestId: id, action: 'approve' })
        });
        const data = await res.json();
        if (data.success) {
            showToast('Withdrawal approved', 'success');
            await logAdminAction(`Approved affiliate withdrawal ${id}`);
            loadAffiliateWithdrawals();
        } else {
            showToast('Error: ' + (data.error || 'Unknown'), 'error');
        }
    } catch (e) {
        showToast('Error: ' + e.message, 'error');
    }
}

async function rejectAffiliateWithdrawal(id) {
    if (!confirm('Reject this withdrawal request?')) return;
    try {
        const token = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate-withdraw-approve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
            body: JSON.stringify({ requestId: id, action: 'reject' })
        });
        const data = await res.json();
        if (data.success) {
            showToast('Withdrawal rejected', 'success');
            await logAdminAction(`Rejected affiliate withdrawal ${id}`);
            loadAffiliateWithdrawals();
        } else {
            showToast('Error: ' + (data.error || 'Unknown'), 'error');
        }
    } catch (e) {
        showToast('Error: ' + e.message, 'error');
    }
}

// ============================================================
//  COMMUNICATION — broadcast, bulk email, announcement
// ============================================================
function populateBroadcastTargets() {
    const select = document.getElementById('broadcastTarget');
    if (!select) return;
    select.innerHTML = '<option value="all">All players</option>';
    adminState.users.forEach(u => {
        const opt = document.createElement('option');
        opt.value = u.uid;
        opt.textContent = `${u.name || 'Unknown'} (${u.email || '—'})`;
        select.appendChild(opt);
    });

    const emailTarget = document.getElementById('emailTarget');
    if (emailTarget) {
        emailTarget.innerHTML = `
            <option value="all">All players</option>
            <option value="active">Active players</option>
            <option value="inactive">Inactive (30+ days)</option>
        `;
    }
}

async function sendBroadcast() {
    const target = document.getElementById('broadcastTarget').value;
    const msg = document.getElementById('broadcastMessage').value.trim();
    if (!msg) { showToast('Enter a message', 'error'); return; }
    if (!confirm(`Send broadcast to ${target === 'all' ? 'every player' : 'this player'}?`)) return;

    try {
        if (target === 'all') {
            const snap = await db.collection('users').get();
            const batch = db.batch();
            snap.docs.forEach(doc => {
                const ref = db.collection('notifications').doc();
                batch.set(ref, { uid: doc.id, message: msg, type: 'admin', timestamp: Date.now(), read: false });
            });
            await batch.commit();
            showToast(`Broadcast sent to ${snap.size} players`, 'success');
        } else {
            await db.collection('notifications').add({
                uid: target, message: msg, type: 'admin', timestamp: Date.now(), read: false
            });
            showToast('Notification sent', 'success');
        }

        await logAdminAction(`Broadcast: "${msg.slice(0, 60)}${msg.length > 60 ? '…' : ''}" → ${target}`);
        document.getElementById('broadcastMessage').value = '';
    } catch (e) {
        showToast('Error sending broadcast: ' + e.message, 'error');
    }
}

async function sendBulkEmail() {
    const target = document.getElementById('emailTarget').value;
    const subject = document.getElementById('emailSubject').value.trim();
    const body = document.getElementById('emailBody').value.trim();
    if (!subject || !body) { showToast('Fill in subject and body', 'error'); return; }

    let recipients = [];
    if (target === 'all') {
        recipients = adminState.users.map(u => u.email).filter(Boolean);
    } else if (target === 'active') {
        recipients = adminState.users
            .filter(u => !u.status?.banned && !u.status?.frozen)
            .map(u => u.email).filter(Boolean);
    } else if (target === 'inactive') {
        const threshold = Date.now() - 30 * DAY_MS;
        recipients = adminState.users
            .filter(u => (u.lastActive || 0) < threshold)
            .map(u => u.email).filter(Boolean);
    }

    if (!recipients.length) { showToast('No recipients for this group', 'error'); return; }
    if (!confirm(`Send "${subject}" to ${recipients.length} recipient(s)?`)) return;

    try {
        const res = await fetch('/api/email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                action: 'sendBulk',
                to: recipients,
                subject,
                html: wrapEmailHtml(body)
            })
        });

        if (!res.ok) throw new Error('HTTP ' + res.status);
        const result = await res.json();
        if (!result.success) throw new Error(result.error || 'Unknown');

        await logAdminAction(`Bulk email "${subject}" → ${recipients.length} recipients`);
        const sent = result.sent ?? recipients.length;
        const failed = result.failed?.length ?? 0;
        showToast(`Sent ${sent}/${result.total ?? recipients.length}` + (failed ? ` · ${failed} failed` : ''), failed ? 'error' : 'success');
        document.getElementById('emailSubject').value = '';
        document.getElementById('emailBody').value = '';
    } catch (e) {
        showToast('Email failed: ' + e.message, 'error');
    }
}

function wrapEmailHtml(body) {
    const safe = body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
    return `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f4f5f7;font-family:Arial,sans-serif;color:#333;">
        <div style="max-width:600px;margin:0 auto;background:#fff;border-radius:8px;padding:28px;">
            <h2 style="margin:0 0 16px;color:#f0a828;">BD win777</h2>
            <div style="font-size:15px;line-height:1.6;">${safe}</div>
            <hr style="border:none;border-top:1px solid #eee;margin:24px 0;" />
            <p style="margin:0;color:#999;font-size:12px;">You're receiving this because you have an account on BD win777. Play responsibly. 18+ only.</p>
        </div>
    </body></html>`;
}

async function loadAnnouncement() {
    try {
        const doc = await db.collection('settings').doc('announcement').get();
        if (doc.exists) adminState.announcement = doc.data();
        document.getElementById('announceText').value = adminState.announcement.text || '';
        document.getElementById('announceBg').value = adminState.announcement.bg || '#f5a623';
        document.getElementById('announceTextColor').value = adminState.announcement.color || '#111';
        updateAnnouncePreview();
    } catch (e) { /* silent */ }
}

async function setAnnouncement() {
    const text = document.getElementById('announceText').value.trim();
    const bg = document.getElementById('announceBg').value;
    const color = document.getElementById('announceTextColor').value;
    if (!text) { showToast('Enter the announcement text', 'error'); return; }

    const data = { text, bg, color, updatedAt: Date.now() };
    try {
        await db.collection('settings').doc('announcement').set(data);
        adminState.announcement = data;
        updateAnnouncePreview();
        await logAdminAction('Set announcement banner: "' + text.slice(0, 60) + '"');
        showToast('Announcement live for all players', 'success');
    } catch (e) {
        showToast('Could not save announcement', 'error');
    }
}

async function clearAnnouncement() {
    if (!confirm('Clear the announcement banner?')) return;
    try {
        await db.collection('settings').doc('announcement').delete();
        adminState.announcement = { text: '', bg: '#f5a623', color: '#111' };
        document.getElementById('announceText').value = '';
        updateAnnouncePreview();
        await logAdminAction('Cleared announcement banner');
        showToast('Announcement cleared', 'success');
    } catch (e) {
        showToast('Could not clear announcement', 'error');
    }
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
//  CHARTS — real data only
// ============================================================
let revenueChart, dwChart, signupsChart;
let analyticsRevenueChart, analyticsDWChart, analyticsGrowthChart;

async function fetchApprovedRequests(daysBack) {
    const cutoff = Date.now() - daysBack * DAY_MS;
    const snap = await db.collection('requests').where('status', '==', 'approved').get();
    const buckets = emptyBuckets(daysBack);
    snap.docs.forEach(doc => {
        const r = doc.data();
        if (!r.createdAt || r.createdAt < cutoff) return;
        const key = dayKey(r.createdAt);
        if (!buckets[key]) return;
        if (r.type === 'deposit') {
            buckets[key].deposits += r.amount || 0;
            buckets[key].revenue += r.amount || 0;
        } else if (r.type === 'withdraw') {
            buckets[key].withdrawals += r.amount || 0;
            buckets[key].revenue -= r.amount || 0;
        }
        buckets[key].count++;
    });
    return buckets;
}

function fetchSignupsPerDay(daysBack) {
    const cutoff = Date.now() - daysBack * DAY_MS;
    const buckets = emptyBuckets(daysBack);
    adminState.users.forEach(u => {
        if (!u.createdAt || u.createdAt < cutoff) return;
        const key = dayKey(u.createdAt);
        if (buckets[key]) buckets[key].count++;
    });
    return buckets;
}

function chartDefaults(labelColor = '#7d8794') {
    return {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: labelColor } } },
        scales: {
            y: { beginAtZero: true, ticks: { color: labelColor } },
            x: { ticks: { color: labelColor } }
        }
    };
}

function initCharts() {
    const ctx1 = document.getElementById('revenueChart')?.getContext('2d');
    const ctx2 = document.getElementById('dwChart')?.getContext('2d');
    const ctx4 = document.getElementById('userActivityChart')?.getContext('2d');

    if (ctx1 && !revenueChart) {
        revenueChart = new Chart(ctx1, {
            type: 'line',
            data: { labels: [], datasets: [{ label: 'Revenue (৳)', data: [], borderColor: '#f0a828', tension: 0.3, fill: false }] },
            options: chartDefaults()
        });
    }
    if (ctx2 && !dwChart) {
        dwChart = new Chart(ctx2, {
            type: 'bar',
            data: {
                labels: [],
                datasets: [
                    { label: 'Deposits', data: [], backgroundColor: '#16a34a' },
                    { label: 'Withdrawals', data: [], backgroundColor: '#dc2626' }
                ]
            },
            options: chartDefaults()
        });
    }
    if (ctx4 && !signupsChart) {
        signupsChart = new Chart(ctx4, {
            type: 'line',
            data: { labels: [], datasets: [{ label: 'New signups', data: [], borderColor: '#60a5fa', tension: 0.3, fill: false }] },
            options: chartDefaults()
        });
    }

    // Old game charts (if present in old HTML) — hide quietly
    ['gamePopularityChart', 'analyticsGameChart'].forEach(id => {
        const canvas = document.getElementById(id);
        if (!canvas) return;
        const card = canvas.closest('.chart-card');
        if (card) card.style.display = 'none';
    });

    const a1 = document.getElementById('analyticsRevenueChart')?.getContext('2d');
    const a2 = document.getElementById('analyticsDWChart')?.getContext('2d');
    const a4 = document.getElementById('analyticsGrowthChart')?.getContext('2d');

    if (a1 && !analyticsRevenueChart) {
        analyticsRevenueChart = new Chart(a1, {
            type: 'line',
            data: { labels: [], datasets: [{ label: 'Revenue', data: [], borderColor: '#f0a828', tension: 0.3, fill: false }] },
            options: chartDefaults()
        });
    }
    if (a2 && !analyticsDWChart) {
        analyticsDWChart = new Chart(a2, {
            type: 'bar',
            data: {
                labels: [],
                datasets: [
                    { label: 'Deposits', data: [], backgroundColor: '#16a34a' },
                    { label: 'Withdrawals', data: [], backgroundColor: '#dc2626' }
                ]
            },
            options: chartDefaults()
        });
    }
    if (a4 && !analyticsGrowthChart) {
        analyticsGrowthChart = new Chart(a4, {
            type: 'line',
            data: { labels: [], datasets: [{ label: 'Total players', data: [], borderColor: '#16a34a', tension: 0.3, fill: false }] },
            options: chartDefaults()
        });
    }
}

async function refreshChartData() {
    const days = 7;
    try {
        const [buckets, signups] = await Promise.all([
            fetchApprovedRequests(days),
            Promise.resolve(fetchSignupsPerDay(days))
        ]);
        const labels = Object.keys(buckets).map(k => {
            const [, m, d] = k.split('-');
            return `${d}/${m}`;
        });
        const dep = Object.values(buckets).map(b => b.deposits);
        const wd = Object.values(buckets).map(b => b.withdrawals);
        const rev = Object.values(buckets).map(b => b.revenue);
        const newUsers = Object.values(signups).map(b => b.count);

        if (revenueChart) {
            revenueChart.data.labels = labels;
            revenueChart.data.datasets[0].data = rev;
            revenueChart.update();
        }
        if (dwChart) {
            dwChart.data.labels = labels;
            dwChart.data.datasets[0].data = dep;
            dwChart.data.datasets[1].data = wd;
            dwChart.update();
        }
        if (signupsChart) {
            signupsChart.data.labels = labels;
            signupsChart.data.datasets[0].data = newUsers;
            signupsChart.update();
        }
    } catch (e) {
        console.warn('Chart refresh failed:', e);
    }
}

async function renderAnalytics() {
    const range = parseInt(document.getElementById('analyticsRange')?.value) || 30;
    try {
        const [buckets, signups] = await Promise.all([
            fetchApprovedRequests(range),
            Promise.resolve(fetchSignupsPerDay(range))
        ]);
        const labels = Object.keys(buckets).map(k => {
            const [, m, d] = k.split('-');
            return `${d}/${m}`;
        });
        const dep = Object.values(buckets).map(b => b.deposits);
        const wd = Object.values(buckets).map(b => b.withdrawals);
        const rev = Object.values(buckets).map(b => b.revenue);
        const newUsers = Object.values(signups).map(b => b.count);
        const cumulativeGrowth = newUsers.reduce((acc, n) => { acc.push((acc[acc.length - 1] || 0) + n); return acc; }, []);

        if (analyticsRevenueChart) {
            analyticsRevenueChart.data.labels = labels;
            analyticsRevenueChart.data.datasets[0].data = rev;
            analyticsRevenueChart.update();
        }
        if (analyticsDWChart) {
            analyticsDWChart.data.labels = labels;
            analyticsDWChart.data.datasets[0].data = dep;
            analyticsDWChart.data.datasets[1].data = wd;
            analyticsDWChart.update();
        }
        if (analyticsGrowthChart) {
            analyticsGrowthChart.data.labels = labels;
            analyticsGrowthChart.data.datasets[0].data = cumulativeGrowth;
            analyticsGrowthChart.update();
        }

        const totalRevenue = rev.reduce((a, b) => a + b, 0);
        const totalDeposits = dep.reduce((a, b) => a + b, 0);
        const totalWithdrawals = wd.reduce((a, b) => a + b, 0);

        document.getElementById('analyticsStats').innerHTML = `
            <div class="stat-card"><div class="number">${fmt(totalRevenue)}</div><div class="label">Net revenue (৳)</div></div>
            <div class="stat-card"><div class="number">${fmt(totalDeposits)}</div><div class="label">Total deposits (৳)</div></div>
            <div class="stat-card"><div class="number">${fmt(totalWithdrawals)}</div><div class="label">Total withdrawals (৳)</div></div>
            <div class="stat-card"><div class="number">${fmt(totalDeposits - totalWithdrawals)}</div><div class="label">Net cashflow (৳)</div></div>
        `;
    } catch (e) {
        showToast('Could not load analytics: ' + e.message, 'error');
    }
}

// ============================================================
//  SYSTEM MONITORING — real checks only
// ============================================================
async function pingEndpoint(url) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 4000);
    try {
        await fetch(url, { method: 'GET', cache: 'no-store', signal: controller.signal });
        clearTimeout(t);
        return 'up';
    } catch (e) {
        clearTimeout(t);
        return 'down';
    }
}

async function checkSystemHealth() {
    const serverList = document.getElementById('serverStatusList');
    const apiList = document.getElementById('apiHealthList');

    let firestoreOk = 'down';
    try { await db.collection('settings').doc('global').get(); firestoreOk = 'up'; } catch (e) {}

    const authOk = firebase.auth().currentUser ? 'up' : 'down';

    if (serverList) {
        serverList.innerHTML = `
            <div class="system-status-item"><span>Firebase Auth</span><span class="status ${authOk}">${authOk === 'up' ? '✅ Online' : '❌ Offline'}</span></div>
            <div class="system-status-item"><span>Firestore</span><span class="status ${firestoreOk}">${firestoreOk === 'up' ? '✅ Online' : '❌ Offline'}</span></div>
        `;
    }

    if (apiList) {
        apiList.innerHTML = '<div class="empty-state">Checking…</div>';
        const apis = await Promise.all([
            pingEndpoint('/api/chat').then(s => ({ name: 'Chat API', status: s })),
            pingEndpoint('/api/email').then(s => ({ name: 'Email API', status: s })),
            pingEndpoint('/api/verify-captcha').then(s => ({ name: 'CAPTCHA API', status: s })),
            pingEndpoint('/api/lottery').then(s => ({ name: 'Lottery API', status: s }))
        ]);
        apiList.innerHTML = apis.map(a => `
            <div class="api-health">
                <span class="api-name">${a.name}</span>
                <span class="api-status ${a.status}">${a.status === 'up' ? '✅ Reachable' : '❌ Unreachable'}</span>
            </div>
        `).join('');
    }

    try {
        const snap = await db.collection('errorLogs').orderBy('timestamp', 'desc').limit(5).get();
        document.getElementById('errorLogs').innerHTML = snap.empty
            ? '<div class="empty-state">No errors logged.</div>'
            : snap.docs.map(d => {
                const l = d.data();
                return `<div style="padding:4px 0;border-bottom:1px solid var(--border);">${new Date(l.timestamp).toLocaleString()} — ${l.message || '(no message)'}</div>`;
            }).join('');
    } catch (e) {
        document.getElementById('errorLogs').innerHTML = '<div class="empty-state">Could not read error logs.</div>';
    }

    const statsEl = document.getElementById('systemStats');
    if (statsEl) {
        statsEl.innerHTML = `
            <div class="stat-card"><div class="number">${adminState.users.length}</div><div class="label">Total users</div></div>
            <div class="stat-card"><div class="number">${adminState.requests.length}</div><div class="label">Pending requests</div></div>
            <div class="stat-card"><div class="number">${adminState.promotions.length}</div><div class="label">Promotions</div></div>
            <div class="stat-card"><div class="number">${adminState.lotteries.length}</div><div class="label">Lotteries</div></div>
        `;
    }
}

function updateUserCountBadge() {
    const el = document.getElementById('liveUserCount');
    if (!el) return;
    el.innerHTML = `<i class="fas fa-users" style="color:var(--gold);font-size:10px;"></i> <span id="liveCount">${adminState.users.length}</span> players`;
}

// ============================================================
//  PAYOUT REPORT
// ============================================================
async function generatePayoutReport() {
    const statusEl = document.getElementById('payoutReportStatus');
    statusEl.textContent = 'Generating…';
    statusEl.style.color = 'var(--text-muted)';
    try {
        const snap = await db.collection('requests').where('status', '==', 'approved').get();
        let totalDeposits = 0, totalWithdrawals = 0;
        snap.docs.forEach(doc => {
            const r = doc.data();
            if (r.type === 'deposit') totalDeposits += r.amount || 0;
            else if (r.type === 'withdraw') totalWithdrawals += r.amount || 0;
        });
        const net = totalDeposits - totalWithdrawals;
        statusEl.textContent = `Deposits ${fmt(totalDeposits)} ৳ · Withdrawals ${fmt(totalWithdrawals)} ৳ · Net ${fmt(net)} ৳`;
        statusEl.style.color = 'var(--green)';
    } catch (e) {
        statusEl.textContent = 'Could not generate report: ' + e.message;
        statusEl.style.color = 'var(--red)';
    }
}

// ============================================================
//  DASHBOARD + ACTIVITY FEED
// ============================================================
function renderDashboard() {
    const users = adminState.users;
    const totalBalance = users.reduce((sum, u) => sum + (u.balance || 0), 0);
    const totalBonus = users.reduce((sum, u) => sum + (u.bonusBalance || 0), 0);
    const banned = users.filter(u => u.status?.banned).length;
    const frozen = users.filter(u => u.status?.frozen).length;
    const pending = adminState.requests.length;

    const grid = document.getElementById('statsGrid');
    if (grid) {
        grid.innerHTML = `
            <div class="stat-card"><div class="number">${users.length}</div><div class="label">Players</div></div>
            <div class="stat-card"><div class="number">${fmt(totalBalance)}</div><div class="label">Wallet ৳</div></div>
            <div class="stat-card"><div class="number">${fmt(totalBonus)}</div><div class="label">Bonus ৳</div></div>
            <div class="stat-card"><div class="number">${pending}</div><div class="label">Pending requests</div></div>
            <div class="stat-card"><div class="number">${banned}</div><div class="label">Banned</div></div>
            <div class="stat-card"><div class="number">${frozen}</div><div class="label">Frozen</div></div>
        `;
    }
    renderActivityFeed();
    updateUserCountBadge();
}

async function renderActivityFeed() {
    const el = document.getElementById('activityFeed');
    if (!el) return;
    try {
        const [logSnap, reqSnap] = await Promise.all([
            db.collection('auditLog').orderBy('timestamp', 'desc').limit(10).get(),
            db.collection('requests').orderBy('createdAt', 'desc').limit(5).get()
        ]);
        const events = [];
        logSnap.docs.forEach(doc => {
            const n = doc.data();
            events.push({ kind: 'admin', text: n.message, timestamp: n.timestamp });
        });
        reqSnap.docs.forEach(doc => {
            const r = doc.data();
            events.push({
                kind: 'request',
                text: `${r.type === 'deposit' ? '↗ Deposit' : '↘ Withdraw'} ${fmt(r.amount)} ৳ · ${r.profileName || 'user'} · ${r.status}`,
                timestamp: r.createdAt
            });
        });
        events.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        const top = events.slice(0, 12);
        if (!top.length) {
            el.innerHTML = '<div class="empty-state">No recent activity.</div>';
            return;
        }
        el.innerHTML = top.map(e => `
            <div class="activity-item" style="display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--border);font-size:13px;">
                <span><span style="display:inline-block;padding:2px 8px;border-radius:6px;font-size:10px;font-weight:700;background:${e.kind === 'admin' ? 'var(--gold)' : 'var(--bg-panel2)'};color:${e.kind === 'admin' ? '#14171b' : 'var(--text-muted)'};">${e.kind === 'admin' ? 'ADMIN' : 'REQUEST'}</span> ${e.text}</span>
                <span style="color:var(--text-muted);font-size:11px;white-space:nowrap;">${new Date(e.timestamp || Date.now()).toLocaleString()}</span>
            </div>
        `).join('');
    } catch (e) {
        el.innerHTML = '<div class="empty-state">Could not load activity.</div>';
    }
}

async function logAdminAction(message) {
    try {
        await db.collection('auditLog').add({
            message,
            by: firebase.auth().currentUser?.email || 'admin',
            timestamp: Date.now()
        });
        renderActivityFeed();
    } catch (e) { /* non-critical */ }
}

function updateLastUpdated() {
    const el = document.getElementById('lastUpdated');
    if (el) el.textContent = 'Updated ' + new Date().toLocaleTimeString();
}

// ============================================================
//  TABS + SIDEBAR
// ============================================================
function toggleSidebar() {
    document.getElementById('sidebar').classList.toggle('open');
}

function switchTab(tabId) {
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
    document.getElementById('tab-' + tabId)?.classList.add('active');

    document.querySelectorAll('.admin-sidebar li').forEach(li => li.classList.remove('active'));
    document.querySelector(`.admin-sidebar li[data-tab="${tabId}"]`)?.classList.add('active');

    document.getElementById('sidebar').classList.remove('open');

    if (tabId === 'dashboard') { renderDashboard(); refreshChartData(); }
    if (tabId === 'users') renderUserList();
    if (tabId === 'requests') renderRequestList();
    if (tabId === 'lottery') loadLotteries();
    if (tabId === 'analytics') renderAnalytics();
    if (tabId === 'system') checkSystemHealth();
    if (tabId === 'affiliates') loadAffiliateRequests();
    if (tabId === 'affiliateWithdrawals') loadAffiliateWithdrawals();
}

// ============================================================
//  AUTO-REFRESH
// ============================================================
setInterval(() => {
    const panel = document.getElementById('adminPanel');
    if (!panel || panel.style.display === 'none') return;
    loadUsers().then(() => {
        renderDashboard();
        renderUserList();
        updateUserCountBadge();
        updateLastUpdated();
        refreshChartData();
    });
    loadRequests().then(() => {
        renderRequestList();
        renderDashboard();
    });
    // Only refresh lotteries if tab is active — avoid slamming Firestore
    const lotteryTab = document.getElementById('tab-lottery');
    if (lotteryTab?.classList.contains('active')) {
        loadLotteries();
    }
}, 30000);

// ============================================================
//  INIT
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
    document.addEventListener('click', (e) => {
        const sidebar = document.getElementById('sidebar');
        if (sidebar.classList.contains('open')
            && !e.target.closest('.admin-sidebar')
            && !e.target.closest('.menu-toggle')) {
            sidebar.classList.remove('open');
        }
    });

    document.querySelectorAll('.modal').forEach(m => {
        m.addEventListener('click', (e) => {
            if (e.target === m) m.style.display = 'none';
        });
    });
});
