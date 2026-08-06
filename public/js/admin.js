// ============================================================
// admin.js – Full Admin Panel (Firestore + Resend API)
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

if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}
const db = firebase.firestore();

// ===== STATE =====
let adminState = {
    users: [],
    requests: [],
    games: [],
    promotions: [],
    adminSettings: {},
    bonusSettings: {},
    rateLimit: {},
    announcement: { text: '', bg: '#f5a623', color: '#111' },
    bannedIPs: []
};

const MIN_BET = 20;

// ===== HELPERS =====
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

// ===== LOGIN =====
async function adminLogin() {
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;
    const errorEl = document.getElementById('loginError');
    if (!email || !password) { errorEl.textContent = 'Please enter email and password.'; return; }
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
function adminLogout() { firebase.auth().signOut().then(() => window.location.reload()); }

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
        loadGames(),
        loadPromotions(),
        loadAnnouncement(),
        loadBannedIPs(),
        loadAffiliateSettings()
    ]);
    renderDashboard();
    renderUserList();
    renderRequestList();
    renderGameList();
    renderPromoList();
    populateBroadcastTargets();
    updateLastUpdated();
    updateLiveUserCount();
    checkSystemHealth();
}

// ============================================================
//  USERS (existing – trimmed for brevity, but keep full)
// ============================================================
async function loadUsers() { /* full function as before */ }
function loadAllUsers() { loadUsers(); renderUserList(); }
function renderUserList() { /* full function as before */ }
async function adjustBalance(uid, amt) { /* full function */ }
async function addBonus(uid, amt) { /* full function */ }
async function resetBalance(uid) { /* full function */ }
async function toggleDepositFreeze(uid, current) { await setStatus(uid, 'depositFrozen', !current); }
async function toggleWithdrawFreeze(uid, current) { await setStatus(uid, 'withdrawFrozen', !current); }
async function toggleBan(uid, current) { await setStatus(uid, 'banned', !current); }
async function toggleFreeze(uid, current) { await setStatus(uid, 'frozen', !current); }
async function setStatus(uid, field, value) { /* full function */ }
async function loadBannedIPs() { /* full function */ }
async function banIP(ip) { /* full function */ }
async function unbanIP(ip) { /* full function */ }
let profileUid = null;
async function viewProfile(uid) { /* full function */ }
function closeProfile() { document.getElementById('userProfileModal').style.display = 'none'; }
async function profileAction(action) { /* full function */ }
function openBulkActionModal() { /* full function */ }
function closeBulkModal() { document.getElementById('bulkModal').style.display = 'none'; }
function toggleBulkAll() { /* full function */ }
async function executeBulkAction() { /* full function */ }

// ============================================================
//  REQUESTS
// ============================================================
async function loadRequests() { /* full function */ }
function renderRequestList() { /* full function */ }

// ============================================================
//  AFFILIATE COMMISSION IN DEPOSIT APPROVAL
// ============================================================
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

                // ===== AFFILIATE COMMISSION =====
                if (depositor.referredBy) {
                    const settingsSnap = await tx.get(db.collection('settings').doc('global'));
                    let firstPct = 50, recurPct = 20;
                    if (settingsSnap.exists) {
                        const s = settingsSnap.data();
                        firstPct = s.affiliateFirstDepositPercent ?? 50;
                        recurPct = s.affiliateRecurringDepositPercent ?? 20;
                    }
                    const commissionPct = isFirstDeposit ? firstPct : recurPct;
                    const commissionAmount = r.amount * (commissionPct / 100);
                    if (commissionAmount > 0) {
                        const affRef = db.collection('affiliates').doc(depositor.referredBy);
                        const affSnap = await tx.get(affRef);
                        let affData = affSnap.exists ? affSnap.data() : { uid: depositor.referredBy, totalEarnings: 0, availableBalance: 0, referredUsers: [], commissions: [] };
                        if (!affData.referredUsers) affData.referredUsers = [];
                        if (!affData.commissions) affData.commissions = [];
                        if (!affData.referredUsers.includes(r.uid)) {
                            affData.referredUsers.push(r.uid);
                        }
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
                        await tx.set(affRef, affData, { merge: true });
                    }
                }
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
//  SETTINGS (Site, Bonus, Rate Limit, Affiliate)
// ============================================================
async function loadSettings() { /* full function */ }
function renderSettingsForm() { /* full function */ }
function toggleSetting(key) { /* full function */ }
async function saveSiteSettings() { /* full function */ }
async function loadBonusSettings() { /* full function */ }
function renderBonusSettingsForm() { /* full function */ }
function toggleBonusSetting(key) { /* full function */ }
async function saveBonusSettings() { /* full function */ }
async function loadAffiliateSettings() { /* full function */ }
async function saveAffiliateSettings() { /* full function */ }
async function loadRateLimitSettings() { /* full function */ }
function renderRateLimitForm() { /* full function */ }
function toggleRateLimitSetting() { /* full function */ }
async function saveRateLimitSettings() { /* full function */ }

// ============================================================
//  GAMES (Firestore)
// ============================================================
async function loadGames() { /* full function */ }
function renderGameList() { /* full function */ }
async function addGame() { /* full function */ }
async function toggleGame(id) { /* full function */ }
async function removeGame(id) { /* full function */ }

// ============================================================
//  PROMOTIONS (Firestore)
// ============================================================
async function loadPromotions() { /* full function */ }
function renderPromoList() { /* full function */ }
function openPromoModal(promoId) { /* full function */ }
function closePromoModal() { /* full function */ }
function togglePromoAb() { /* full function */ }
async function savePromo() { /* full function */ }
function editPromo(id) { /* full function */ }
async function deletePromo(id) { /* full function */ }

// ============================================================
//  AFFILIATE MANAGEMENT (Admin)
// ============================================================
async function loadAffiliateRequests() {
    const filter = document.getElementById('affiliateStatusFilter')?.value || 'pending';
    try {
        let query = db.collection('affiliates');
        if (filter !== 'all') {
            query = query.where('status', '==', filter);
        }
        const snap = await query.get();
        const list = document.getElementById('affiliateRequestsList');
        if (snap.empty) {
            list.innerHTML = '<div class="empty-state">No affiliate requests found.</div>';
            return;
        }
        list.innerHTML = snap.docs.map(doc => {
            const data = doc.data();
            const uid = doc.id;
            return `
                <div class="user-card" style="border-left: 3px solid ${data.status === 'pending' ? 'var(--gold)' : data.status === 'active' ? 'var(--green)' : 'var(--neon-red)'};">
                    <div class="row">
                        <span><strong>${data.name || 'User'}</strong> (${data.email || ''})</span>
                        <span class="badge-status" style="background:${data.status === 'pending' ? 'var(--gold)' : data.status === 'active' ? 'var(--green)' : 'var(--red)'};">${data.status.toUpperCase()}</span>
                    </div>
                    <div class="email">UID: ${uid} · Applied: ${new Date(data.createdAt).toLocaleString()}</div>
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
        showToast('Could not load affiliates', 'error');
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
            showToast('Affiliate approved!', 'success');
            loadAffiliateRequests();
        } else {
            showToast('Error: ' + data.error, 'error');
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
            showToast('Affiliate rejected.', 'success');
            loadAffiliateRequests();
        } else {
            showToast('Error: ' + data.error, 'error');
        }
    } catch (e) {
        showToast('Error: ' + e.message, 'error');
    }
}

// ============================================================
//  AFFILIATE WITHDRAWALS (Admin)
// ============================================================
async function loadAffiliateWithdrawals() {
    try {
        const snap = await db.collection('affiliateWithdrawals')
            .orderBy('createdAt', 'desc')
            .limit(100)
            .get();
        const list = document.getElementById('affiliateWithdrawalsList');
        if (snap.empty) {
            list.innerHTML = '<div class="empty-state">No withdrawal requests.</div>';
            return;
        }
        list.innerHTML = snap.docs.map(doc => {
            const data = doc.data();
            const id = doc.id;
            const statusColor = data.status === 'pending' ? 'var(--gold)' : data.status === 'approved' ? 'var(--green)' : 'var(--neon-red)';
            return `
                <div class="user-card" style="border-left: 3px solid ${statusColor};">
                    <div class="row">
                        <span><strong>${data.amount} ৳</strong> - <span style="color:${statusColor};font-weight:700;text-transform:capitalize;">${data.status}</span></span>
                    </div>
                    <div class="email">Affiliate UID: ${data.affiliateUid} · ${data.bankDetails ? 'Bank: '+data.bankDetails : ''} · ${new Date(data.createdAt).toLocaleString()}</div>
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
        showToast('Could not load affiliate withdrawals', 'error');
    }
}

async function approveAffiliateWithdrawal(requestId) {
    if (!confirm('Approve this withdrawal request?')) return;
    try {
        const token = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate-withdraw-approve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
            body: JSON.stringify({ requestId, action: 'approve' })
        });
        const data = await res.json();
        if (data.success) {
            showToast('Withdrawal approved!', 'success');
            loadAffiliateWithdrawals();
        } else {
            showToast('Error: ' + data.error, 'error');
        }
    } catch (e) {
        showToast('Error: ' + e.message, 'error');
    }
}

async function rejectAffiliateWithdrawal(requestId) {
    if (!confirm('Reject this withdrawal request?')) return;
    try {
        const token = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate-withdraw-approve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
            body: JSON.stringify({ requestId, action: 'reject' })
        });
        const data = await res.json();
        if (data.success) {
            showToast('Withdrawal rejected.', 'success');
            loadAffiliateWithdrawals();
        } else {
            showToast('Error: ' + data.error, 'error');
        }
    } catch (e) {
        showToast('Error: ' + e.message, 'error');
    }
}

// ============================================================
//  COMMUNICATION (Broadcast, Email, Announcement)
// ============================================================
function populateBroadcastTargets() { /* full function */ }
async function sendBroadcast() { /* full function */ }
async function sendBulkEmail() { /* full function */ }
async function loadAnnouncement() { /* full function */ }
async function setAnnouncement() { /* full function */ }
async function clearAnnouncement() { /* full function */ }
function updateAnnouncePreview() { /* full function */ }

// ============================================================
//  ANALYTICS & CHARTS
// ============================================================
let revenueChart, dwChart, gamePopularityChart, userActivityChart;
let analyticsRevenueChart, analyticsDWChart, analyticsGameChart, analyticsGrowthChart;
function initCharts() { /* full function */ }
function renderAnalytics() { /* full function */ }

// ============================================================
//  SYSTEM MONITORING
// ============================================================
function checkSystemHealth() { /* full function */ }
function updateLiveUserCount() { /* full function */ }

// ============================================================
//  PAYOUT REPORT
// ============================================================
async function generatePayoutReport() { /* full function */ }

// ============================================================
//  DASHBOARD
// ============================================================
function renderDashboard() { /* full function */ }
async function renderActivityFeed() { /* full function */ }
function addActivity(message, type) { /* full function */ }
function updateLastUpdated() { /* full function */ }

// ============================================================
//  SIDEBAR & TAB SWITCHING
// ============================================================
function toggleSidebar() { document.getElementById('sidebar').classList.toggle('open'); }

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
    if (tabId === 'affiliates') loadAffiliateRequests();
    if (tabId === 'affiliateWithdrawals') loadAffiliateWithdrawals();
}

// ============================================================
//  AUTO-REFRESH
// ============================================================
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
//  INIT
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
