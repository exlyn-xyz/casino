// ============================================================
//  public/js/affiliate-dashboard.js
//  Affiliate panel — sidebar layout, all features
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
const MAX_PROMO_CODES = 10;
const SITE_URL = 'https://bdwin777.site';

let currentUser = null;
let currentUserProfile = null;
let currentAffiliate = null;
let allPromoCodes = [];
let affiliateUnsubscribe = null;
let promoUnsubscribe = null;
let withdrawHistoryUnsubscribe = null;
let earningsChart = null;
let codeChart = null;

const TIERS = [
    { name: 'Bronze',   min: 0,     icon: '🥉', color: '#cd7f32' },
    { name: 'Silver',   min: 1000,  icon: '🥈', color: '#c0c0c0' },
    { name: 'Gold',     min: 5000,  icon: '🥇', color: '#ffd700' },
    { name: 'Platinum', min: 20000, icon: '💎', color: '#e5e4e2' }
];

// ===== HELPERS =====
function fmt(n) { return Number(n || 0).toFixed(2); }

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

function anonymousLabel(uid) {
    let h = 0;
    const s = String(uid || '');
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return 'User #' + Math.abs(h).toString(36).toUpperCase().slice(0, 6).padStart(6, '0');
}

function computeTier(totalEarnings) {
    let current = TIERS[0];
    for (const t of TIERS) {
        if (totalEarnings >= t.min) current = t;
        else break;
    }
    const idx = TIERS.indexOf(current);
    const next = TIERS[idx + 1] || null;
    const progress = next
        ? Math.min(100, ((totalEarnings - current.min) / (next.min - current.min)) * 100)
        : 100;
    return { current, next, progress };
}

// ===== SIDEBAR / TABS =====
function toggleSidebar() {
    document.getElementById('affSidebar').classList.toggle('open');
}

function switchTab(tabId) {
    document.querySelectorAll('.aff-tab-pane').forEach(p => p.classList.remove('active'));
    document.getElementById('tab-' + tabId)?.classList.add('active');

    document.querySelectorAll('.aff-sidebar li').forEach(li => li.classList.remove('active'));
    document.querySelector(`.aff-sidebar li[data-tab="${tabId}"]`)?.classList.add('active');

    document.getElementById('affSidebar')?.classList.remove('open');
    location.hash = tabId;

    if (tabId === 'analytics') renderAnalytics();
    if (tabId === 'commissions') renderCommissionTab();
    if (tabId === 'referrals') renderReferralTab();
    if (tabId === 'withdrawals') loadWithdrawHistory();
    if (tabId === 'settings') renderSettingsTab();
}

// Close sidebar on outside click
document.addEventListener('click', (e) => {
    const sidebar = document.getElementById('affSidebar');
    if (!sidebar) return;
    if (sidebar.classList.contains('open')
        && !e.target.closest('.aff-sidebar')
        && !e.target.closest('.aff-menu-toggle')) {
        sidebar.classList.remove('open');
    }
});

// ===== AUTH =====
firebase.auth().onAuthStateChanged(async user => {
    currentUser = user;
    if (!user) { location.href = '/'; return; }

    const userDoc = await db.collection('users').doc(user.uid).get();
    currentUserProfile = userDoc.exists ? userDoc.data() : null;

    const whoName = document.getElementById('whoName');
    const whoAv = document.getElementById('whoAv');
    if (whoName) whoName.textContent = currentUserProfile?.name || 'Player';
    if (whoAv) whoAv.innerHTML = currentUserProfile?.avatar || '<i class="fa-solid fa-user"></i>';

    subscribeAffiliate();
});

// ===== VIEW SWITCHING =====
function showView(id) {
    ['loadingState', 'notAffiliate', 'pendingState', 'rejectedState', 'activeState'].forEach(v => {
        const el = document.getElementById(v);
        if (el) el.style.display = (v === id) ? 'block' : 'none';
    });
}

// ===== AFFILIATE SUBSCRIPTION =====
function subscribeAffiliate() {
    if (affiliateUnsubscribe) affiliateUnsubscribe();

    affiliateUnsubscribe = db.collection('affiliates').doc(currentUser.uid)
        .onSnapshot(snap => {
            if (!snap.exists) {
                currentAffiliate = null;
                showView('notAffiliate');
                return;
            }

            currentAffiliate = { id: snap.id, ...snap.data() };

            if (currentAffiliate.status === 'pending') {
                document.getElementById('pendingDate').textContent = formatDate(currentAffiliate.createdAt);
                showView('pendingState');
            } else if (currentAffiliate.status === 'rejected') {
                showView('rejectedState');
            } else if (currentAffiliate.status === 'active') {
                showView('activeState');
                renderActiveDashboard();
                ensurePrimaryPromoCode();
                subscribePromoCodes();
                ensureWithdrawListener();

                // Restore tab from URL hash
                const initial = (location.hash || '#overview').replace('#', '');
                if (document.getElementById('tab-' + initial)) switchTab(initial);
            } else {
                showView('notAffiliate');
            }
        }, err => {
            console.error('Affiliate snapshot error:', err);
            showView('notAffiliate');
        });
}

// ===== ENSURE PRIMARY PROMO CODE =====
async function ensurePrimaryPromoCode() {
    if (!currentAffiliate?.referralCode) return;
    const code = currentAffiliate.referralCode;
    const ref = db.collection('promoCodes').doc(code);

    try {
        const snap = await ref.get();
        if (!snap.exists) {
            await ref.set({
                code,
                affiliateUid: currentUser.uid,
                label: 'Primary link',
                active: true,
                clicks: 0,
                signups: 0,
                isPrimary: true,
                createdAt: currentAffiliate.createdAt || Date.now()
            });
        } else if (!snap.data().isPrimary) {
            await ref.update({ isPrimary: true });
        }
        if (snap.exists && snap.data().active === false && currentAffiliate.status === 'active') {
            await ref.update({ active: true });
        }
    } catch (e) {
        console.warn('ensurePrimaryPromoCode:', e.message);
    }
}

// ===== PROMO CODES SUBSCRIPTION =====
function subscribePromoCodes() {
    if (promoUnsubscribe) promoUnsubscribe();

    promoUnsubscribe = db.collection('promoCodes')
        .where('affiliateUid', '==', currentUser.uid)
        .onSnapshot(snap => {
            allPromoCodes = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            allPromoCodes.sort((a, b) => {
                if (a.isPrimary && !b.isPrimary) return -1;
                if (!a.isPrimary && b.isPrimary) return 1;
                return (b.signups || 0) - (a.signups || 0) ||
                       (b.createdAt || 0) - (a.createdAt || 0);
            });
            renderPromoCodes();
            populateCommissionCodeFilter();
            // Re-render overview/commissions if they use code data
            if (document.getElementById('tab-analytics').classList.contains('active')) renderAnalytics();
        }, err => {
            console.warn('Promo codes listener:', err);
            document.getElementById('promoCodeList').innerHTML = '<div class="emptyNote">Could not load codes</div>';
        });
}

// ===== RENDER ACTIVE DASHBOARD =====
function renderActiveDashboard() {
    const a = currentAffiliate;

    document.getElementById('heroGreeting').textContent = `Welcome back, ${a.name || currentUserProfile?.name || 'Affiliate'}`;

    const referredCount = Array.isArray(a.referredUsers) ? a.referredUsers.length : 0;
    document.getElementById('statReferred').textContent = referredCount;
    document.getElementById('statTotal').textContent = fmt(a.totalEarnings) + ' ৳';
    document.getElementById('statAvailable').textContent = fmt(a.availableBalance) + ' ৳';

    const monthStart = startOfMonth();
    const commissions = Array.isArray(a.commissions) ? a.commissions : [];
    const monthTotal = commissions
        .filter(c => (c.timestamp || 0) >= monthStart)
        .reduce((s, c) => s + (c.commission || 0), 0);
    document.getElementById('statMonth').textContent = fmt(monthTotal) + ' ৳';

    // Tier
    const tier = computeTier(a.totalEarnings || 0);
    document.getElementById('tierName').textContent = tier.current.name;
    document.getElementById('tierIcon').textContent = tier.current.icon;
    const badge = document.getElementById('tierBadge');
    badge.style.borderColor = tier.current.color + '55';
    badge.style.background = tier.current.color + '18';
    badge.style.color = tier.current.color;

    if (tier.next) {
        const remaining = tier.next.min - (a.totalEarnings || 0);
        document.getElementById('tierProgressText').textContent = `${fmt(remaining)} ৳ to ${tier.next.name}`;
        document.getElementById('tierProgressFill').style.width = tier.progress + '%';
    } else {
        document.getElementById('tierProgressText').textContent = 'Top tier reached 🎉';
        document.getElementById('tierProgressFill').style.width = '100%';
    }

    // Primary link
    const code = a.referralCode || '';
    const link = `${SITE_URL}/?ref=${code}`;
    document.getElementById('refCode').textContent = code || '—';
    document.getElementById('refUrl').value = link;
    renderQR(link);

    document.getElementById('availableForWithdraw').textContent = fmt(a.availableBalance) + ' ৳';
    document.getElementById('savedPaymentMethod').textContent = a.paymentMethod
        ? `${a.paymentMethod} · ${a.paymentNumber || ''}`
        : '—';

    const canWithdraw = (a.availableBalance || 0) >= MIN_WITHDRAW;
    const withdrawBtn = document.getElementById('withdrawBtn');
    withdrawBtn.disabled = !canWithdraw;
    withdrawBtn.innerHTML = canWithdraw
        ? '<i class="fa-solid fa-arrow-up-from-bracket"></i> Request withdrawal'
        : `<i class="fa-solid fa-lock"></i> Min ${MIN_WITHDRAW} ৳ to withdraw`;

    // Overview recent commissions
    renderOverviewCommissions(commissions);
    // Commission tab (if active)
    if (document.getElementById('tab-commissions').classList.contains('active')) renderCommissionTab();
    // Referrals tab
    if (document.getElementById('tab-referrals').classList.contains('active')) renderReferralTab();
}

function renderQR(text) {
    const container = document.getElementById('refQR');
    if (!container) return;
    container.innerHTML = '';
    try {
        new QRCode(container, {
            text: text,
            width: 160,
            height: 160,
            colorDark: '#000000',
            colorLight: '#ffffff',
            correctLevel: QRCode.CorrectLevel.M
        });
    } catch (e) {
        console.error('QR generation failed:', e);
        container.innerHTML = '<div style="color:var(--text-muted);font-size:12px;">QR unavailable</div>';
    }
}

// ===== OVERVIEW: RECENT COMMISSIONS =====
function renderOverviewCommissions(commissions) {
    const el = document.getElementById('overviewCommissions');
    if (!commissions || !commissions.length) {
        el.innerHTML = '<div class="emptyNote">No commissions yet. Share your link to start earning.</div>';
        return;
    }
    const sorted = [...commissions].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, 5);

    el.innerHTML = sorted.map(c => {
        const typeLabel = c.type === 'first' ? 'First deposit' : 'Recurring';
        const typeClass = c.type === 'first' ? 'first' : 'recurring';
        const codeBadge = c.promoCode
            ? `<span class="aff-comm-code">${c.promoCode}</span>`
            : '';
        return `
            <div class="aff-comm-row">
                <div class="aff-comm-left">
                    <div class="aff-comm-type ${typeClass}">${typeLabel}</div>
                    <div class="aff-comm-meta">
                        Deposit ${fmt(c.depositAmount)} ৳ · ${timeAgo(c.timestamp)} ${codeBadge}
                    </div>
                </div>
                <div class="aff-comm-right">
                    <div class="aff-comm-amount">+${fmt(c.commission)} ৳</div>
                </div>
            </div>
        `;
    }).join('');
}

// ===== LINKS TAB: PROMO CODES =====
function renderPromoCodes() {
    const el = document.getElementById('promoCodeList');
    const countEl = document.getElementById('promoCount');
    if (countEl) countEl.textContent = `(${allPromoCodes.length} / ${MAX_PROMO_CODES})`;

    if (!allPromoCodes.length) {
        el.innerHTML = '<div class="emptyNote">Loading codes…</div>';
        return;
    }

    const commissions = Array.isArray(currentAffiliate?.commissions) ? currentAffiliate.commissions : [];
    const commissionByCode = {};
    commissions.forEach(c => {
        const key = c.promoCode || currentAffiliate.referralCode;
        commissionByCode[key] = (commissionByCode[key] || 0) + (c.commission || 0);
    });

    el.innerHTML = allPromoCodes.map(pc => {
        const code = pc.code;
        const link = `${SITE_URL}/?ref=${code}`;
        const commission = commissionByCode[code] || 0;
        const isPrimary = pc.isPrimary === true;

        return `
            <div class="aff-promo-card${isPrimary ? ' primary' : ''}">
                <div class="aff-promo-head">
                    <div class="aff-promo-code-wrap">
                        <div class="aff-promo-code">${code}</div>
                        ${isPrimary ? '<span class="aff-promo-badge">PRIMARY</span>' : ''}
                        ${pc.active === false ? '<span class="aff-promo-badge inactive">INACTIVE</span>' : ''}
                    </div>
                    <div class="aff-promo-label">${pc.label || code}</div>
                </div>

                <div class="aff-promo-stats">
                    <div class="aff-promo-stat">
                        <div class="n">${pc.signups || 0}</div>
                        <div class="l">Signups</div>
                    </div>
                    <div class="aff-promo-stat">
                        <div class="n">${pc.clicks || 0}</div>
                        <div class="l">Clicks</div>
                    </div>
                    <div class="aff-promo-stat">
                        <div class="n" style="color:var(--green);">${fmt(commission)} ৳</div>
                        <div class="l">Commission</div>
                    </div>
                </div>

                <div class="aff-promo-actions">
                    <input type="text" class="aff-promo-url" value="${link}" readonly onclick="this.select()" />
                    <button class="aff-copy-btn small" onclick="copyText('${link}')" title="Copy link">
                        <i class="fa-solid fa-copy"></i>
                    </button>
                    <button class="aff-copy-btn small" onclick="shareWhatsAppUrl('${link}', '${code}')" title="WhatsApp">
                        <i class="fa-brands fa-whatsapp"></i>
                    </button>
                    <button class="aff-copy-btn small" onclick="shareTelegramUrl('${link}', '${code}')" title="Telegram">
                        <i class="fa-brands fa-telegram"></i>
                    </button>
                    ${!isPrimary ? `
                        <button class="aff-copy-btn small danger" onclick="deletePromoCode('${code}')" title="Delete">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    ` : ''}
                </div>
            </div>
        `;
    }).join('');
}

// ===== COMMISSIONS TAB =====
function populateCommissionCodeFilter() {
    const sel = document.getElementById('commissionCodeFilter');
    if (!sel) return;
    const current = sel.value;
    sel.innerHTML = '<option value="">All codes</option>';
    allPromoCodes.forEach(pc => {
        const opt = document.createElement('option');
        opt.value = pc.code;
        opt.textContent = `${pc.code}${pc.label && pc.label !== pc.code ? ' · ' + pc.label : ''}`;
        sel.appendChild(opt);
    });
    if (current) sel.value = current;
}

function renderCommissionTab() {
    const el = document.getElementById('commissionTabList');
    if (!el || !currentAffiliate) return;

    const commissions = Array.isArray(currentAffiliate.commissions) ? currentAffiliate.commissions : [];
    const typeFilter = document.getElementById('commissionTypeFilter')?.value || '';
    const codeFilter = document.getElementById('commissionCodeFilter')?.value || '';

    let filtered = [...commissions];
    if (typeFilter) filtered = filtered.filter(c => c.type === typeFilter);
    if (codeFilter) filtered = filtered.filter(c => (c.promoCode || currentAffiliate.referralCode) === codeFilter);

    filtered.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    if (!filtered.length) {
        el.innerHTML = '<div class="emptyNote">No commissions match your filter.</div>';
        return;
    }

    const total = filtered.reduce((s, c) => s + (c.commission || 0), 0);
    const summary = `
        <div class="aff-comm-summary">
            <span><strong>${filtered.length}</strong> entries</span>
            <span>Total: <strong style="color:var(--green);">${fmt(total)} ৳</strong></span>
        </div>
    `;

    const rows = filtered.slice(0, 200).map(c => {
        const typeLabel = c.type === 'first' ? 'First deposit' : 'Recurring';
        const typeClass = c.type === 'first' ? 'first' : 'recurring';
        const codeBadge = c.promoCode
            ? `<span class="aff-comm-code">${c.promoCode}</span>`
            : '';
        return `
            <div class="aff-comm-row">
                <div class="aff-comm-left">
                    <div class="aff-comm-type ${typeClass}">${typeLabel}</div>
                    <div class="aff-comm-meta">
                        Deposit ${fmt(c.depositAmount)} ৳ · ${formatDate(c.timestamp)} ${codeBadge}
                    </div>
                </div>
                <div class="aff-comm-right">
                    <div class="aff-comm-amount">+${fmt(c.commission)} ৳</div>
                </div>
            </div>
        `;
    }).join('');

    el.innerHTML = summary + rows + (filtered.length > 200
        ? `<div class="hostNote" style="text-align:center;margin-top:10px;">Showing latest 200 of ${filtered.length}</div>`
        : '');
}

// ===== REFERRALS TAB =====
function renderReferralTab() {
    const el = document.getElementById('referralList');
    if (!el || !currentAffiliate) return;

    const commissions = Array.isArray(currentAffiliate.commissions) ? currentAffiliate.commissions : [];

    // Group by userId
    const byUser = new Map();
    commissions.forEach(c => {
        const uid = c.userId;
        if (!uid) return;
        if (!byUser.has(uid)) {
            byUser.set(uid, {
                uid,
                label: anonymousLabel(uid),
                totalDeposits: 0,
                totalCommission: 0,
                depositCount: 0,
                promoCode: c.promoCode || currentAffiliate.referralCode,
                firstAt: c.timestamp,
                lastAt: c.timestamp
            });
        }
        const u = byUser.get(uid);
        u.totalDeposits += c.depositAmount || 0;
        u.totalCommission += c.commission || 0;
        u.depositCount++;
        u.firstAt = Math.min(u.firstAt || c.timestamp, c.timestamp);
        u.lastAt = Math.max(u.lastAt || c.timestamp, c.timestamp);
    });

    const list = [...byUser.values()].sort((a, b) => b.totalCommission - a.totalCommission);

    if (!list.length) {
        el.innerHTML = '<div class="emptyNote">No referrals yet. Share your link to start earning.</div>';
        return;
    }

    const totalDeposits = list.reduce((s, u) => s + u.totalDeposits, 0);
    const totalCommission = list.reduce((s, u) => s + u.totalCommission, 0);

    const summary = `
        <div class="aff-comm-summary">
            <span><strong>${list.length}</strong> referrals</span>
            <span>Deposits: <strong>${fmt(totalDeposits)} ৳</strong></span>
            <span>Earned: <strong style="color:var(--green);">${fmt(totalCommission)} ৳</strong></span>
        </div>
    `;

    const rows = list.slice(0, 100).map(u => `
        <div class="aff-referral-row">
            <div class="aff-referral-left">
                <div class="aff-referral-label">${u.label}</div>
                <div class="aff-referral-meta">
                    <span><strong>${u.depositCount}</strong> deposit${u.depositCount === 1 ? '' : 's'}</span>
                    <span>·</span>
                    <span>${fmt(u.totalDeposits)} ৳ total</span>
                    ${u.promoCode ? `<span class="aff-comm-code">${u.promoCode}</span>` : ''}
                </div>
                <div class="aff-referral-dates">
                    First: ${formatDate(u.firstAt)} · Last: ${formatDate(u.lastAt)}
                </div>
            </div>
            <div class="aff-referral-right">
                <div class="aff-referral-commission">+${fmt(u.totalCommission)} ৳</div>
                <div class="aff-referral-label-small">your earnings</div>
            </div>
        </div>
    `).join('');

    el.innerHTML = summary + rows + (list.length > 100
        ? `<div class="hostNote" style="text-align:center;margin-top:10px;">Showing top 100 of ${list.length}</div>`
        : '');
}

// ===== WITHDRAWALS TAB =====
function ensureWithdrawListener() {
    if (withdrawHistoryUnsubscribe) return;

    withdrawHistoryUnsubscribe = db.collection('affiliateWithdrawals')
        .where('affiliateUid', '==', currentUser.uid)
        .orderBy('createdAt', 'desc')
        .limit(50)
        .onSnapshot(snap => {
            const list = document.getElementById('withdrawHistoryList');
            if (!list) return;

            if (snap.empty) {
                list.innerHTML = '<div class="emptyNote">No withdrawals yet.</div>';
                return;
            }

            const statusColor = {
                pending: 'var(--gold)',
                approved: 'var(--green)',
                rejected: 'var(--red)'
            };

            list.innerHTML = snap.docs.map(doc => {
                const d = doc.data();
                const color = statusColor[d.status] || 'var(--text-muted)';
                return `
                    <div class="aff-withdraw-row">
                        <div class="aff-withdraw-left">
                            <div class="aff-withdraw-amount">${fmt(d.amount)} ৳</div>
                            <div class="aff-withdraw-meta">${d.bankDetails || '—'}</div>
                            <div class="aff-withdraw-time">${formatDate(d.createdAt)}</div>
                        </div>
                        <div class="aff-withdraw-right">
                            <span class="aff-status-pill" style="background:${color}20;border-color:${color}50;color:${color};text-transform:uppercase;">
                                ${d.status}
                            </span>
                        </div>
                    </div>
                `;
            }).join('');
        }, err => console.warn('Withdrawal history error:', err));
}

function loadWithdrawHistory() {
    ensureWithdrawListener();
}

function openWithdrawModal() {
    const a = currentAffiliate;
    if (!a || a.status !== 'active') return;
    if ((a.availableBalance || 0) < MIN_WITHDRAW) {
        showToast(`Minimum withdrawal is ${MIN_WITHDRAW} ৳`, 'error');
        return;
    }

    document.getElementById('withdrawDetails').innerHTML = `
        <div class="statRow"><span>Available balance</span><strong style="color:var(--green);">${fmt(a.availableBalance)} ৳</strong></div>
        <div class="statRow"><span>Minimum withdrawal</span><strong>${MIN_WITHDRAW} ৳</strong></div>
        <div class="statRow"><span>Payment method</span><strong>${a.paymentMethod || '—'}</strong></div>
    `;

    document.getElementById('withdrawAmount').value = a.availableBalance;
    document.getElementById('withdrawAmount').max = a.availableBalance;
    document.getElementById('withdrawBank').value = `${a.paymentMethod || ''} ${a.paymentNumber || ''}`.trim();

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
        showToast('Withdrawal requested — admin will review shortly', 'success');
    } catch (e) {
        showToast(e.message || 'Withdrawal failed', 'error');
        btn.disabled = false;
        btn.innerHTML = 'Submit request';
    }
}

// ===== ANALYTICS TAB =====
function renderAnalytics() {
    if (!currentAffiliate) return;

    const commissions = Array.isArray(currentAffiliate.commissions) ? currentAffiliate.commissions : [];

    // Summary numbers
    const totalDeposits = commissions.reduce((s, c) => s + (c.depositAmount || 0), 0);
    const totalCommission = commissions.reduce((s, c) => s + (c.commission || 0), 0);
    const uniqueUsers = new Set(commissions.map(c => c.userId).filter(Boolean)).size;
    const avgCommission = uniqueUsers ? totalCommission / uniqueUsers : 0;
    const activeCodes = allPromoCodes.filter(pc => pc.active !== false).length;

    document.getElementById('anaTotalDeposits').textContent = fmt(totalDeposits) + ' ৳';
    document.getElementById('anaTotalCommission').textContent = fmt(totalCommission) + ' ৳';
    document.getElementById('anaAvgCommission').textContent = fmt(avgCommission) + ' ৳';
    document.getElementById('anaActiveCodes').textContent = activeCodes;

    // Monthly chart
    renderEarningsChart(commissions);
    // Top codes chart
    renderCodeChart(commissions);
}

function renderEarningsChart(commissions) {
    const ctx = document.getElementById('earningsChart')?.getContext('2d');
    if (!ctx) return;

    // Build last 12 months buckets
    const now = new Date();
    const buckets = [];
    for (let i = 11; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        buckets.push({
            key,
            label: d.toLocaleString('en', { month: 'short' }),
            earnings: 0
        });
    }
    const byKey = Object.fromEntries(buckets.map(b => [b.key, b]));

    commissions.forEach(c => {
        if (!c.timestamp) return;
        const d = new Date(c.timestamp);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        if (byKey[key]) byKey[key].earnings += c.commission || 0;
    });

    const labels = buckets.map(b => b.label);
    const data = buckets.map(b => b.earnings);

    if (earningsChart) earningsChart.destroy();
    earningsChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels,
            datasets: [{
                label: 'Earnings (৳)',
                data,
                borderColor: '#f0a828',
                backgroundColor: 'rgba(240, 168, 40, 0.1)',
                tension: 0.3,
                fill: true,
                pointBackgroundColor: '#f0a828',
                pointBorderColor: '#fff',
                pointRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { labels: { color: '#7d8794' } }
            },
            scales: {
                y: { beginAtZero: true, ticks: { color: '#7d8794' } },
                x: { ticks: { color: '#7d8794' } }
            }
        }
    });
}

function renderCodeChart(commissions) {
    const ctx = document.getElementById('codeChart')?.getContext('2d');
    if (!ctx) return;

    // Group commissions by code
    const byCode = {};
    commissions.forEach(c => {
        const key = c.promoCode || currentAffiliate?.referralCode || 'unknown';
        byCode[key] = (byCode[key] || 0) + (c.commission || 0);
    });

    const entries = Object.entries(byCode)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8);

    const labels = entries.length ? entries.map(e => e[0]) : ['No data'];
    const data = entries.length ? entries.map(e => e[1]) : [0];

    if (codeChart) codeChart.destroy();
    codeChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels,
            datasets: [{
                label: 'Commission (৳)',
                data,
                backgroundColor: '#f0a828',
                borderRadius: 6,
                borderSkipped: false
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false }
            },
            scales: {
                y: { beginAtZero: true, ticks: { color: '#7d8794' } },
                x: { ticks: { color: '#7d8794' } }
            }
        }
    });
}

// ===== SETTINGS TAB =====
function renderSettingsTab() {
    if (!currentAffiliate) return;
    const a = currentAffiliate;

    document.getElementById('settingsName').value = a.name || '';
    document.getElementById('settingsEmail').value = a.email || currentUser?.email || '';
    document.getElementById('settingsMethod').value = a.paymentMethod || 'Bkash';
    document.getElementById('settingsNumber').value = a.paymentNumber || '';

    document.getElementById('infoRefCode').textContent = a.referralCode || '—';
    document.getElementById('infoStatus').textContent = (a.status || 'Active').toUpperCase();
    document.getElementById('infoStatus').style.color = a.status === 'active' ? 'var(--green)' : 'var(--gold)';
    document.getElementById('infoJoined').textContent = formatDate(a.createdAt);
}

async function saveAffiliateProfile() {
    const name = document.getElementById('settingsName').value.trim();
    const method = document.getElementById('settingsMethod').value;
    const number = document.getElementById('settingsNumber').value.trim();

    if (!name || name.length < 2) {
        showToast('Name must be at least 2 characters', 'error');
        return;
    }
    if (!/^\d{11}$/.test(number)) {
        showToast('Payment number must be 11 digits', 'error');
        return;
    }

    const statusEl = document.getElementById('settingsStatus');
    statusEl.textContent = 'Saving…';
    statusEl.style.color = 'var(--text-muted)';

    try {
        const idToken = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + idToken },
            body: JSON.stringify({
                action: 'updateProfile',
                name,
                paymentMethod: method,
                paymentNumber: number
            })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Update failed');

        statusEl.textContent = '✅ Saved';
        statusEl.style.color = 'var(--green)';
        showToast('Profile updated', 'success');
        // Realtime snapshot will refresh the UI
    } catch (e) {
        statusEl.textContent = '❌ ' + (e.message || 'Failed');
        statusEl.style.color = 'var(--red)';
        showToast(e.message || 'Update failed', 'error');
    }
}

// ===== SHARE ACTIONS =====
function copyText(text) {
    if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text)
            .then(() => showToast('Copied!', 'success'))
            .catch(() => fallbackCopy(text));
    } else {
        fallbackCopy(text);
    }
}

function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showToast('Copied!', 'success'); }
    catch (e) { showToast('Copy manually', 'error'); }
    document.body.removeChild(ta);
}

function copyRefLink(inputId) {
    const input = document.getElementById(inputId);
    if (input) { input.select(); copyText(input.value); }
}

function shareWhatsApp(inputId) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const link = input.value;
    const text = `🎰 Join me on BD win777! Play the daily lottery and win big.\n${link}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
}

function shareTelegram(inputId) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const link = input.value;
    const text = `🎰 Join me on BD win777! Play the daily lottery and win big.`;
    window.open(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`, '_blank');
}

function shareNative(inputId) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const link = input.value;
    if (navigator.share) {
        navigator.share({
            title: 'BD win777',
            text: 'Join me on BD win777 — win big with the daily lottery!',
            url: link
        }).catch(() => {});
    } else {
        copyRefLink(inputId);
    }
}

function shareWhatsAppUrl(link, code) {
    const text = `🎰 Join me on BD win777 with code ${code}! Play the daily lottery and win big.\n${link}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
}

function shareTelegramUrl(link, code) {
    const text = `🎰 Join me on BD win777 with code ${code}!`;
    window.open(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`, '_blank');
}

// ===== PROMO CODE CREATE / DELETE =====
function openPromoModal() {
    if (allPromoCodes.length >= MAX_PROMO_CODES) {
        showToast(`You've reached the limit of ${MAX_PROMO_CODES} codes`, 'error');
        return;
    }
    document.getElementById('promoCodeInput').value = '';
    document.getElementById('promoLabelInput').value = '';
    openModal('promoModal');
}

async function submitPromoCode() {
    const code = document.getElementById('promoCodeInput').value.trim().toUpperCase();
    const label = document.getElementById('promoLabelInput').value.trim();

    if (!/^[A-Z0-9]{4,12}$/.test(code)) {
        showToast('Code must be 4-12 uppercase letters and numbers', 'error');
        return;
    }

    const btn = document.getElementById('promoCreateBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Creating…';

    try {
        const idToken = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + idToken },
            body: JSON.stringify({ action: 'createPromoCode', code, label: label || code })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Could not create code');

        closeModal('promoModal');
        showToast(`Code ${code} created!`, 'success');
    } catch (e) {
        showToast(e.message || 'Could not create code', 'error');
        btn.disabled = false;
        btn.innerHTML = 'Create code';
    }
}

async function deletePromoCode(code) {
    if (!confirm(`Delete promo code ${code}? This cannot be undone.`)) return;

    try {
        const idToken = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + idToken },
            body: JSON.stringify({ action: 'deletePromoCode', code })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Delete failed');
        showToast('Code deleted', 'success');
    } catch (e) {
        showToast(e.message || 'Delete failed', 'error');
    }
}

// ===== CHAT =====
function toggleChat() {
    const box = document.getElementById('chatBox');
    if (!box) return;
    box.classList.toggle('open');
    if (box.classList.contains('open')) document.getElementById('chatInput')?.focus();
}

async function sendChatMessage() {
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
        const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: msg })
        });
        const data = await res.json();
        typingDiv.remove();
        const botDiv = document.createElement('div');
        botDiv.className = 'chat-msg bot';
        botDiv.innerHTML = (data.reply || 'Sorry, I could not process that.') + `<span class="time">${new Date().toLocaleTimeString()}</span>`;
        messages.appendChild(botDiv);
    } catch (e) {
        typingDiv.remove();
        const botDiv = document.createElement('div');
        botDiv.className = 'chat-msg bot';
        botDiv.innerHTML = 'Support is offline — email support@bdwin777.site' + `<span class="time">${new Date().toLocaleTimeString()}</span>`;
        messages.appendChild(botDiv);
    }
    messages.scrollTop = messages.scrollHeight;
    btn.disabled = false;
}

document.getElementById('chatInput')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') sendChatMessage();
});

console.log('💸 Affiliate panel loaded');
