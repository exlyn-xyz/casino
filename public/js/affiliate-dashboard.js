// ============================================================
//  public/js/affiliate-dashboard.js
//  Affiliate panel — sidebar layout with promo codes, referrals, withdrawals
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

const MIN_WITHDRAW = 500;
const SITE_URL = 'https://bdwin777.site';

let currentUser = null;
let currentUserProfile = null;
let currentAffiliate = null;
let affUnsubscribe = null;
let withdrawUnsubscribe = null;
let codesUnsubscribe = null;
let myCodes = [];
let qrInstances = {};

// ===== HELPERS =====
function fmt(n) { return Number(n || 0).toFixed(2); }
function esc(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function showToast(msg, type = 'info') {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast show ' + type;
    clearTimeout(el._hide);
    el._hide = setTimeout(() => el.classList.remove('show'), 3500);
}

function openModal(id) { document.getElementById(id).classList.add('show'); }
function closeModal(id) { document.getElementById(id).classList.remove('show'); }

document.querySelectorAll('.modalOverlay').forEach(m => {
    m.addEventListener('click', e => { if (e.target === m) m.classList.remove('show'); });
});

function timeAgo(ts) {
    if (!ts) return '—';
    const diff = Date.now() - ts;
    if (diff < 60000) return 'just now';
    if (diff < 3600000) return Math.floor(diff / 60000) + 'm ago';
    if (diff < 86400000) return Math.floor(diff / 3600000) + 'h ago';
    if (diff < 30 * 86400000) return Math.floor(diff / 86400000) + 'd ago';
    return new Date(ts).toLocaleDateString();
}

function formatDate(ts) {
    if (!ts) return '—';
    return new Date(ts).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function startOfMonth() {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

// ===== AUTH =====
firebase.auth().onAuthStateChanged(async user => {
    currentUser = user;
    if (!user) {
        location.href = '/';
        return;
    }

    const userDoc = await db.collection('users').doc(user.uid).get();
    currentUserProfile = userDoc.exists ? userDoc.data() : null;

    document.getElementById('authGate').style.display = 'none';
    document.getElementById('loadingGate').style.display = 'flex';

    subscribeAffiliate();
});

// ===== AFFILIATE SUBSCRIPTION =====
function subscribeAffiliate() {
    if (affUnsubscribe) affUnsubscribe();

    affUnsubscribe = db.collection('affiliates').doc(currentUser.uid)
        .onSnapshot(snap => {
            document.getElementById('loadingGate').style.display = 'none';
            document.getElementById('authGate').style.display = 'none';

            if (!snap.exists) {
                currentAffiliate = null;
                showGate('notAffiliate');
                return;
            }

            currentAffiliate = { id: snap.id, ...snap.data() };

            if (currentAffiliate.status === 'pending') {
                document.getElementById('pendingDate').textContent = formatDate(currentAffiliate.createdAt);
                showGate('pendingState');
                return;
            }
            if (currentAffiliate.status === 'rejected') {
                showGate('rejectedState');
                return;
            }
            if (currentAffiliate.status !== 'active') {
                showGate('notAffiliate');
                return;
            }

            showGate(null); // show main panel
            renderAll();
        }, err => {
            console.error('affiliate snapshot error:', err);
            showGate('notAffiliate');
        });
}

function showGate(which) {
    ['authGate', 'loadingGate', 'notAffiliate', 'pendingState', 'rejectedState'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
    const panel = document.getElementById('affPanel');
    if (which === null) {
        panel.style.display = 'block';
        document.body.style.overflow = '';
        return;
    }
    panel.style.display = 'none';
    const el = document.getElementById(which);
    if (el) el.style.display = 'flex';
}

// ===== RENDER ALL =====
function renderAll() {
    renderHeader();
    renderOverview();
    loadMyCodes();
    renderReferrals();
    renderCommissions();
    subscribeWithdrawals();
    renderSettings();
}

function renderHeader() {
    const a = currentAffiliate;
    document.getElementById('headerName').textContent = a.name || currentUserProfile?.name || 'Affiliate';
    document.getElementById('welcomeName').textContent = a.name || 'Affiliate';
}

// ===== OVERVIEW =====
function renderOverview() {
    const a = currentAffiliate;
    const referredCount = Array.isArray(a.referredUsers) ? a.referredUsers.length : 0;
    document.getElementById('statReferred').textContent = referredCount;
    document.getElementById('statTotal').textContent = fmt(a.totalEarnings) + ' ৳';
    document.getElementById('statAvailable').textContent = fmt(a.availableBalance) + ' ৳';

    const commissions = Array.isArray(a.commissions) ? a.commissions : [];
    const monthStart = startOfMonth();
    const monthTotal = commissions
        .filter(c => (c.timestamp || 0) >= monthStart)
        .reduce((s, c) => s + (c.commission || 0), 0);
    document.getElementById('statMonth').textContent = fmt(monthTotal) + ' ৳';

    // Primary referral code
    const primaryCode = (currentUserProfile?.referralCode || a.referralCode || '').toUpperCase();
    document.getElementById('primaryCode').textContent = primaryCode || '—';
    const link = primaryCode ? `${SITE_URL}/?ref=${primaryCode}` : '';
    document.getElementById('primaryUrl').value = link;
    renderQR('primaryQR', link);

    // Recent activity
    const recent = [];
    commissions.slice(-8).reverse().forEach(c => {
        recent.push({
            type: 'commission',
            timestamp: c.timestamp,
            text: `${c.type === 'first' ? 'First deposit' : 'Recurring'} commission`,
            amount: `+${fmt(c.commission)} ৳`
        });
    });
    recent.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    const el = document.getElementById('recentActivity');
    if (!recent.length) {
        el.innerHTML = '<div class="aff-empty">No activity yet. Share your code to start earning.</div>';
    } else {
        el.innerHTML = recent.slice(0, 8).map(r => `
            <div class="aff-activity-row">
                <div class="aff-activity-left">
                    <span class="aff-activity-dot"></span>
                    <span>${esc(r.text)}</span>
                </div>
                <div class="aff-activity-right">
                    <span class="aff-activity-amount">${esc(r.amount)}</span>
                    <span class="aff-activity-time">${timeAgo(r.timestamp)}</span>
                </div>
            </div>
        `).join('');
    }
}

function renderQR(containerId, text) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = '';
    if (!text) return;
    try {
        if (qrInstances[containerId]) {
            qrInstances[containerId].clear();
            qrInstances[containerId].makeCode(text);
        } else {
            qrInstances[containerId] = new QRCode(el, {
                text,
                width: 160,
                height: 160,
                colorDark: '#000000',
                colorLight: '#ffffff',
                correctLevel: QRCode.CorrectLevel.M
            });
        }
    } catch (e) {
        console.error('QR render failed:', e);
        el.innerHTML = '<div style="font-size:11px;color:#666;">QR unavailable</div>';
    }
}

// ===== PROMO CODES =====
function loadMyCodes() {
    if (codesUnsubscribe) codesUnsubscribe();
    codesUnsubscribe = db.collection('promoCodes')
        .where('affiliateUid', '==', currentUser.uid)
        .onSnapshot(snap => {
            myCodes = snap.docs.map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            renderCodes();
        }, err => {
            console.warn('codes listener:', err);
            myCodes = [];
            renderCodes();
        });
}

function renderCodes() {
    const el = document.getElementById('codeList');
    if (!el) return;

    const primaryCode = (currentUserProfile?.referralCode || currentAffiliate.referralCode || '').toUpperCase();

    if (!myCodes.length) {
        el.innerHTML = '<div class="aff-empty">No promo codes yet. Click "New code" to create your first one.</div>';
        return;
    }

    el.innerHTML = myCodes.map(c => {
        const isPrimary = c.code === primaryCode;
        const link = `${SITE_URL}/?ref=${c.code}`;
        return `
            <div class="aff-code-row">
                <div class="aff-code-left">
                    <div class="aff-code-tag">
                        <span class="aff-code-value">${esc(c.code)}</span>
                        ${isPrimary ? '<span class="aff-pill gold">Primary</span>' : ''}
                        ${c.active === false ? '<span class="aff-pill red">Inactive</span>' : ''}
                    </div>
                    <div class="aff-code-meta">
                        ${esc(c.label || 'Promo')} · created ${timeAgo(c.createdAt)}
                    </div>
                    <div class="aff-code-url">${esc(link)}</div>
                </div>
                <div class="aff-code-actions">
                    <button class="aff-icon-btn" title="Copy link" onclick="copyCodeLink('${esc(c.code)}')">
                        <i class="fa-solid fa-copy"></i>
                    </button>
                    <button class="aff-icon-btn" title="Share on WhatsApp" onclick="shareCodeWhatsApp('${esc(c.code)}')">
                        <i class="fa-brands fa-whatsapp"></i>
                    </button>
                    <button class="aff-icon-btn" title="Share on Telegram" onclick="shareCodeTelegram('${esc(c.code)}')">
                        <i class="fa-brands fa-telegram"></i>
                    </button>
                    ${!isPrimary ? `
                        <button class="aff-icon-btn danger" title="Delete code" onclick="deleteCode('${esc(c.code)}')">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    ` : ''}
                </div>
            </div>
        `;
    }).join('');
}

function openCodeModal() {
    document.getElementById('newCodeInput').value = '';
    document.getElementById('newCodeLabel').value = '';
    document.getElementById('codeModalStatus').textContent = '';
    const btn = document.getElementById('codeCreateBtn');
    btn.disabled = false;
    btn.innerHTML = 'Create code';
    openModal('codeModal');
}

function generateRandomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 8; i++) code += chars[Math.floor(Math.random() * chars.length)];
    document.getElementById('newCodeInput').value = code;
}

async function createCode() {
    const code = document.getElementById('newCodeInput').value.trim().toUpperCase();
    const label = document.getElementById('newCodeLabel').value.trim();
    const status = document.getElementById('codeModalStatus');

    if (!code || code.length < 4) {
        status.textContent = 'Code must be at least 4 characters';
        status.style.color = 'var(--red)';
        return;
    }
    if (!/^[A-Z0-9_-]+$/.test(code)) {
        status.textContent = 'Only A-Z, 0-9, _ and - allowed';
        status.style.color = 'var(--red)';
        return;
    }

    const btn = document.getElementById('codeCreateBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Creating…';

    try {
        const idToken = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + idToken },
            body: JSON.stringify({ action: 'createCode', code, label })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Failed');

        closeModal('codeModal');
        showToast(`Code "${code}" created`, 'success');
    } catch (e) {
        status.textContent = e.message || 'Failed to create code';
        status.style.color = 'var(--red)';
        btn.disabled = false;
        btn.innerHTML = 'Create code';
    }
}

async function deleteCode(code) {
    if (!confirm(`Delete code "${code}"? This cannot be undone.`)) return;

    try {
        const idToken = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + idToken },
            body: JSON.stringify({ action: 'deleteCode', code })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Failed');
        showToast(`Code "${code}" deleted`, 'success');
    } catch (e) {
        showToast(e.message || 'Could not delete code', 'error');
    }
}

function copyCodeLink(code) {
    const link = `${SITE_URL}/?ref=${code}`;
    navigator.clipboard?.writeText(link)
        .then(() => showToast('Link copied', 'success'))
        .catch(() => showToast('Could not copy', 'error'));
}

function shareCodeWhatsApp(code) {
    const link = `${SITE_URL}/?ref=${code}`;
    const text = `🎰 Join me on BD win777! Play the daily lottery and win big.\nUse code: ${code}\n${link}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
}

function shareCodeTelegram(code) {
    const link = `${SITE_URL}/?ref=${code}`;
    const text = `🎰 Join me on BD win777! Use code ${code}`;
    window.open(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`, '_blank');
}

// ===== REFERRALS =====
function renderReferrals() {
    const a = currentAffiliate;
    const users = Array.isArray(a.referredUsers) ? a.referredUsers : [];
    document.getElementById('referralCount').textContent = users.length + ' user' + (users.length === 1 ? '' : 's');
    const el = document.getElementById('referralList');

    if (!users.length) {
        el.innerHTML = '<div class="aff-empty">No referrals yet. Share your promo code to get started.</div>';
        return;
    }

    const commissions = Array.isArray(a.commissions) ? a.commissions : [];

    // Group commissions by userId so we can show total per referral
    const perUser = {};
    commissions.forEach(c => {
        if (!c.userId) return;
        if (!perUser[c.userId]) perUser[c.userId] = { total: 0, count: 0, lastAt: 0, firstAt: Infinity };
        perUser[c.userId].total += c.commission || 0;
        perUser[c.userId].count++;
        perUser[c.userId].lastAt = Math.max(perUser[c.userId].lastAt, c.timestamp || 0);
        perUser[c.userId].firstAt = Math.min(perUser[c.userId].firstAt, c.timestamp || Infinity);
    });

    // Sort by most recently active
    const ordered = [...users].sort((x, y) => {
        const px = perUser[x]?.lastAt || 0;
        const py = perUser[y]?.lastAt || 0;
        return py - px;
    });

    el.innerHTML = ordered.map((uid, idx) => {
        const stats = perUser[uid] || { total: 0, count: 0 };
        const shortUid = 'User #' + (uid.slice(-4) || idx + 1);
        return `
            <div class="aff-referral-row">
                <div class="aff-referral-left">
                    <div class="aff-referral-avatar">${esc((shortUid).slice(-2))}</div>
                    <div>
                        <div class="aff-referral-name">${esc(shortUid)}</div>
                        <div class="aff-referral-meta">
                            ${stats.count} deposit${stats.count === 1 ? '' : 's'} · last ${timeAgo(stats.lastAt)}
                        </div>
                    </div>
                </div>
                <div class="aff-referral-right">
                    <div class="aff-referral-earned">+${fmt(stats.total)} ৳</div>
                    <div class="aff-referral-label">earned</div>
                </div>
            </div>
        `;
    }).join('');
}

// ===== COMMISSIONS =====
function renderCommissions() {
    const a = currentAffiliate;
    const commissions = Array.isArray(a.commissions) ? a.commissions : [];
    const sorted = [...commissions].sort((x, y) => (y.timestamp || 0) - (x.timestamp || 0));

    document.getElementById('commissionCount').textContent = sorted.length + ' entr' + (sorted.length === 1 ? 'y' : 'ies');
    const el = document.getElementById('commissionList');

    if (!sorted.length) {
        el.innerHTML = '<div class="aff-empty">No commissions yet.</div>';
        return;
    }

    el.innerHTML = sorted.slice(0, 100).map(c => {
        const typeLabel = c.type === 'first' ? 'First deposit' : 'Recurring';
        const cls = c.type === 'first' ? 'first' : 'recurring';
        return `
            <div class="aff-comm-row">
                <div class="aff-comm-left">
                    <span class="aff-comm-tag ${cls}">${typeLabel}</span>
                    <span class="aff-comm-meta">Deposit ${fmt(c.depositAmount)} ৳ · ${formatDate(c.timestamp)}</span>
                </div>
                <div class="aff-comm-right">+${fmt(c.commission)} ৳</div>
            </div>
        `;
    }).join('');

    if (sorted.length > 100) {
        el.innerHTML += `<div class="aff-muted" style="text-align:center;margin-top:10px;font-size:12px;">Showing 100 of ${sorted.length}</div>`;
    }
}

// ===== WITHDRAWALS =====
function subscribeWithdrawals() {
    if (withdrawUnsubscribe) withdrawUnsubscribe();

    withdrawUnsubscribe = db.collection('affiliateWithdrawals')
        .where('affiliateUid', '==', currentUser.uid)
        .orderBy('createdAt', 'desc')
        .limit(50)
        .onSnapshot(snap => {
            renderWithdrawalHistory(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        }, err => {
            console.warn('withdrawals listener:', err);
            renderWithdrawalHistory([]);
        });
}

function renderWithdrawalHistory(list) {
    const el = document.getElementById('withdrawHistoryList');
    if (!el) return;

    if (!list.length) {
        el.innerHTML = '<div class="aff-empty">No withdrawal requests yet.</div>';
        return;
    }

    const colors = { pending: 'gold', approved: 'green', rejected: 'red' };

    el.innerHTML = list.map(w => `
        <div class="aff-withdraw-row">
            <div class="aff-withdraw-left">
                <div class="aff-withdraw-amount">${fmt(w.amount)} ৳</div>
                <div class="aff-withdraw-meta">${esc(w.bankDetails || '—')}</div>
                <div class="aff-withdraw-time">${formatDate(w.createdAt)}</div>
            </div>
            <div class="aff-withdraw-right">
                <span class="aff-pill ${colors[w.status] || 'gold'}">${esc(w.status.toUpperCase())}</span>
            </div>
        </div>
    `).join('');
}

function openWithdrawModal() {
    if (!currentAffiliate || currentAffiliate.status !== 'active') return;
    if ((currentAffiliate.availableBalance || 0) < MIN_WITHDRAW) {
        showToast(`Minimum withdrawal is ${MIN_WITHDRAW} ৳`, 'error');
        return;
    }
    document.getElementById('modalAvail').textContent = fmt(currentAffiliate.availableBalance) + ' ৳';
    document.getElementById('withdrawAmount').value = currentAffiliate.availableBalance;
    document.getElementById('withdrawAmount').max = currentAffiliate.availableBalance;
    document.getElementById('withdrawBank').value = `${currentAffiliate.paymentMethod || ''} ${currentAffiliate.paymentNumber || ''}`.trim();
    openModal('withdrawModal');
}

function fillMaxAmount() {
    if (!currentAffiliate) return;
    document.getElementById('withdrawAmount').value = currentAffiliate.availableBalance;
}

async function submitWithdraw() {
    if (!currentAffiliate) return;
    const amount = parseFloat(document.getElementById('withdrawAmount').value);
    const bank = document.getElementById('withdrawBank').value.trim();

    if (!amount || amount < MIN_WITHDRAW) {
        showToast(`Minimum withdrawal is ${MIN_WITHDRAW} ৳`, 'error');
        return;
    }
    if (amount > (currentAffiliate.availableBalance || 0)) {
        showToast('Amount exceeds available balance', 'error');
        return;
    }
    if (!bank || bank.length < 6) {
        showToast('Enter payment details', 'error');
        return;
    }

    const btn = document.getElementById('withdrawSubmitBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Submitting…';

    try {
        const idToken = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + idToken },
            body: JSON.stringify({ action: 'withdraw', amount, bankDetails: bank })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Withdrawal failed');

        closeModal('withdrawModal');
        showToast('Withdrawal requested — admin will review', 'success');
    } catch (e) {
        showToast(e.message || 'Withdrawal failed', 'error');
        btn.disabled = false;
        btn.innerHTML = 'Submit';
    }
}

// ===== SETTINGS =====
function renderSettings() {
    const a = currentAffiliate;
    document.getElementById('setMethod').value = a.paymentMethod || 'Bkash';
    document.getElementById('setNumber').value = a.paymentNumber || '';
    document.getElementById('infoName').textContent = a.name || '—';
    document.getElementById('infoEmail').textContent = a.email || '—';
    document.getElementById('infoJoined').textContent = formatDate(a.createdAt);

    // Withdrawal tab summary
    document.getElementById('availableForWithdraw').textContent = fmt(a.availableBalance) + ' ৳';
    document.getElementById('savedPaymentMethod').textContent = a.paymentMethod
        ? `${a.paymentMethod} · ${a.paymentNumber || ''}`
        : '—';

    const canWithdraw = (a.availableBalance || 0) >= MIN_WITHDRAW;
    const withdrawBtn = document.getElementById('withdrawTabBtn');
    if (withdrawBtn) {
        withdrawBtn.disabled = !canWithdraw;
        withdrawBtn.innerHTML = canWithdraw
            ? '<i class="fa-solid fa-arrow-up-from-bracket"></i> Request withdrawal'
            : `<i class="fa-solid fa-lock"></i> Min ${MIN_WITHDRAW} ৳ to withdraw`;
    }
}

async function savePaymentSettings() {
    const method = document.getElementById('setMethod').value;
    const number = document.getElementById('setNumber').value.trim();
    const status = document.getElementById('settingsStatus');

    if (!/^\d{11}$/.test(number)) {
        status.textContent = 'Number must be 11 digits';
        status.style.color = 'var(--red)';
        return;
    }

    try {
        const idToken = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + idToken },
            body: JSON.stringify({ action: 'updatePayment', paymentMethod: method, paymentNumber: number })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Failed');

        status.textContent = '✓ Saved';
        status.style.color = 'var(--green)';
        showToast('Payment method updated', 'success');
    } catch (e) {
        status.textContent = e.message || 'Could not save';
        status.style.color = 'var(--red)';
    }
}

// ===== SIDEBAR / TABS =====
function toggleSidebar() {
    document.getElementById('sidebar').classList.toggle('open');
}

function switchTab(tabId) {
    document.querySelectorAll('.aff-tab').forEach(p => p.classList.remove('active'));
    document.getElementById('tab-' + tabId)?.classList.add('active');

    document.querySelectorAll('.aff-sidebar li').forEach(li => li.classList.remove('active'));
    document.querySelector(`.aff-sidebar li[data-tab="${tabId}"]`)?.classList.add('active');

    document.getElementById('sidebar').classList.remove('open');

    // Lazy render for tabs that need fresh data
    if (tabId === 'overview') renderOverview();
    if (tabId === 'codes') renderCodes();
    if (tabId === 'referrals') renderReferrals();
    if (tabId === 'commissions') renderCommissions();
    if (tabId === 'settings') renderSettings();
}

// ===== SHARE ACTIONS (overview) =====
function copyLink(inputId) {
    const input = document.getElementById(inputId);
    input.select();
    try {
        document.execCommand('copy');
        showToast('Link copied', 'success');
    } catch (e) {
        navigator.clipboard?.writeText(input.value)
            .then(() => showToast('Link copied', 'success'))
            .catch(() => showToast('Copy manually', 'error'));
    }
}

function shareWhatsApp(inputId) {
    const link = document.getElementById(inputId).value;
    const text = `🎰 Join me on BD win777! Play the daily lottery and win big.\n${link}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
}

function shareTelegram(inputId) {
    const link = document.getElementById(inputId).value;
    const text = `🎰 Join me on BD win777!`;
    window.open(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`, '_blank');
}

function shareNative(inputId) {
    const link = document.getElementById(inputId).value;
    if (navigator.share) {
        navigator.share({ title: 'BD win777', text: 'Join BD win777', url: link }).catch(() => {});
    } else {
        copyLink(inputId);
    }
}

// ===== INIT =====
document.addEventListener('click', e => {
    const sidebar = document.getElementById('sidebar');
    if (sidebar?.classList.contains('open')
        && !e.target.closest('.aff-sidebar')
        && !e.target.closest('.aff-menu-toggle')) {
        sidebar.classList.remove('open');
    }
});

console.log('💸 Affiliate panel loaded');
