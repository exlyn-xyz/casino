/* =========================================================
   Affiliate Management Dashboard
   Vanilla JS · LocalStorage-backed demo
   ========================================================= */

'use strict';

/* ===== CONSTANTS ===== */
const STORAGE_KEY = 'bdwin777_affiliate_demo_v1';
const MIN_WITHDRAWAL = 500;
const SITE_URL = 'https://bdwin777.site';
const CHART_DEFAULTS = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
        y: {
            beginAtZero: true,
            grid: { color: 'rgba(232, 237, 245, 0.06)' },
            ticks: { color: '#8892a3', font: { size: 11 } }
        },
        x: {
            grid: { display: false },
            ticks: { color: '#8892a3', font: { size: 11 } }
        }
    }
};

/* ===== STATE ===== */
let state = null;
let activeView = 'overview';
let charts = { earnings: null, referrals: null, analytics: null };
let promoPage = 1;
const PROMO_PER_PAGE = 8;
let analyticsRange = 30;

/* =========================================================
   DEMO DATA GENERATION
   ========================================================= */

function seedDemoData() {
    const now = Date.now();
    const DAY = 86400000;

    // Referrals — 12 users
    const referralNames = [
        'Rakib Hassan', 'Sadia Islam', 'Tanvir Ahmed', 'Nusrat Jahan',
        'Fahim Rahman', 'Mim Akter', 'Imran Khan', 'Sumaiya Chowdhury',
        'Rifat Hossain', 'Farhana Begum', 'Arif Mahmud', 'Tasnim Rahman'
    ];
    const referrals = referralNames.map((name, i) => {
        const joinedAt = now - Math.floor((90 - i * 7) * DAY) - Math.random() * DAY;
        const depositsCount = i % 4 === 0 ? 0 : Math.floor(Math.random() * 3) + 1;
        const totalDeposits = depositsCount * (500 + Math.floor(Math.random() * 2000));
        const status = depositsCount === 0 ? 'pending' : (i % 7 === 0 ? 'inactive' : 'active');
        return {
            id: 'ref_' + i,
            name,
            email: name.toLowerCase().replace(/\s+/g, '.') + '@example.com',
            joinedAt,
            depositsCount,
            totalDeposits,
            status,
            commissionEarned: Math.floor(totalDeposits * 0.2)
        };
    });

    // Promo codes — 3 initial
    const promos = [
        {
            id: 'promo_' + now + '_1',
            code: 'WELCOME10',
            description: 'Welcome discount for new players',
            type: 'percent',
            value: 10,
            limit: 100,
            used: 34,
            expiry: now + 30 * DAY,
            status: 'active',
            createdAt: now - 40 * DAY,
            stats: { uses: 34, signups: 18, conversions: 9, revenue: 4500 }
        },
        {
            id: 'promo_' + now + '_2',
            code: 'SUMMER25',
            description: 'Summer promotion — 25% off',
            type: 'percent',
            value: 25,
            limit: 50,
            used: 12,
            expiry: now + 15 * DAY,
            status: 'active',
            createdAt: now - 20 * DAY,
            stats: { uses: 12, signups: 7, conversions: 4, revenue: 3200 }
        },
        {
            id: 'promo_' + now + '_3',
            code: 'OLD2024',
            description: 'Expired winter promotion',
            type: 'flat',
            value: 100,
            limit: 200,
            used: 156,
            expiry: now - 10 * DAY,
            status: 'expired',
            createdAt: now - 80 * DAY,
            stats: { uses: 156, signups: 62, conversions: 41, revenue: 18500 }
        }
    ];

    // Commissions — 15 records spread over last 60 days
    const commissions = [];
    const baseTime = now - 60 * DAY;
    for (let i = 0; i < 15; i++) {
        const ref = referrals[i % referrals.length];
        const depositAmount = 300 + Math.floor(Math.random() * 3000);
        const isFirst = i < 3;
        const rate = isFirst ? 50 : 20;
        const commission = Math.floor(depositAmount * rate / 100);
        const ts = baseTime + Math.floor(Math.random() * 60 * DAY);
        const status = ts > now - 7 * DAY ? 'pending' : (ts > now - 30 * DAY ? 'approved' : 'paid');
        commissions.push({
            id: 'comm_' + i,
            timestamp: ts,
            type: isFirst ? 'first' : 'recurring',
            refId: ref.id,
            refName: ref.name,
            depositAmount,
            rate,
            commission,
            status
        });
    }
    commissions.sort((a, b) => b.timestamp - a.timestamp);

    // Payouts — 2 historical + 1 pending
    const payouts = [
        {
            id: 'pay_1',
            amount: 2000,
            method: 'Bkash · 01611684309',
            status: 'paid',
            createdAt: now - 45 * DAY,
            resolvedAt: now - 44 * DAY
        },
        {
            id: 'pay_2',
            amount: 1500,
            method: 'Bkash · 01611684309',
            status: 'approved',
            createdAt: now - 12 * DAY,
            resolvedAt: now - 11 * DAY
        }
    ];

    // Daily activity — 90 days for charts
    const dailyStats = [];
    for (let i = 89; i >= 0; i--) {
        const day = now - i * DAY;
        dailyStats.push({
            date: day,
            clicks: Math.floor(Math.random() * 40) + 5,
            signups: Math.floor(Math.random() * 6),
            conversions: Math.floor(Math.random() * 3),
            revenue: Math.floor(Math.random() * 600) + 50
        });
    }

    // Notifications
    const notifications = [
        { id: 'n_1', text: '🎉 You earned 250 ৳ commission from Rakib Hassan', ts: now - 3600000, read: false },
        { id: 'n_2', text: '👤 Sadia Islam signed up using your link', ts: now - 7200000, read: false },
        { id: 'n_3', text: '💸 Your withdrawal of 1500 ৳ was approved', ts: now - 24 * 3600000, read: true }
    ];

    // Totals
    const totalEarnings = commissions.reduce((s, c) => s + c.commission, 0);
    const lifetimePaid = payouts.filter(p => p.status === 'paid' || p.status === 'approved').reduce((s, p) => s + p.amount, 0);
    const availableBalance = Math.max(0, totalEarnings - lifetimePaid);

    return {
        affiliate: {
            id: 'aff_demo',
            name: 'Sadia Islam',
            email: 'sadia@bdwin777.site',
            paymentMethod: 'Bkash',
            paymentNumber: '01611684309',
            message: 'Running a WhatsApp community of 500+ lottery enthusiasts.',
            referralCode: 'SADIA2024',
            status: 'active',
            createdAt: now - 120 * DAY
        },
        referrals,
        promos,
        commissions,
        payouts,
        dailyStats,
        notifications,
        totals: {
            totalEarnings,
            availableBalance,
            pendingCommissions: commissions.filter(c => c.status === 'pending').reduce((s, c) => s + c.commission, 0)
        }
    };
}

/* =========================================================
   STORAGE
   ========================================================= */

function loadState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) return JSON.parse(raw);
    } catch (e) {
        console.warn('Could not read saved state:', e);
    }
    const fresh = seedDemoData();
    saveState(fresh);
    return fresh;
}

function saveState(data) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data || state));
    } catch (e) {
        console.warn('Could not save state:', e);
    }
}

function resetDemo() {
    showConfirm({
        title: 'Reset all demo data?',
        message: 'This will delete all local changes and restore the original demo state. This cannot be undone.',
        confirmLabel: 'Reset',
        onConfirm: () => {
            localStorage.removeItem(STORAGE_KEY);
            state = seedDemoData();
            saveState();
            renderAll();
            showToast('Demo data reset', 'success');
        }
    });
}

/* =========================================================
   UTILITIES
   ========================================================= */

function fmt(n) {
    return Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function fmtMoney(n) {
    return fmt(n) + ' ৳';
}

function fmtDate(ts) {
    if (!ts) return '—';
    return new Date(ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtDateTime(ts) {
    if (!ts) return '—';
    return new Date(ts).toLocaleString('en-GB', {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
    });
}

function timeAgo(ts) {
    const diff = Date.now() - ts;
    if (diff < 60000) return 'just now';
    if (diff < 3600000) return Math.floor(diff / 60000) + 'm ago';
    if (diff < 86400000) return Math.floor(diff / 3600000) + 'h ago';
    if (diff < 30 * 86400000) return Math.floor(diff / 86400000) + 'd ago';
    return fmtDate(ts);
}

function escapeHtml(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function debounce(fn, wait) {
    let t;
    return function (...args) {
        clearTimeout(t);
        t = setTimeout(() => fn.apply(this, args), wait);
    };
}

/* =========================================================
   TOAST
   ========================================================= */

function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
        el.style.opacity = '0';
        el.style.transform = 'translateX(20px)';
        el.style.transition = 'all 200ms ease';
        setTimeout(() => el.remove(), 250);
    }, 3200);
}

/* =========================================================
   CONFIRM MODAL (generic)
   ========================================================= */

let confirmCallback = null;

function showConfirm({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', onConfirm }) {
    document.getElementById('confirmTitle').textContent = title || 'Confirm';
    document.getElementById('confirmMessage').textContent = message || 'Are you sure?';
    document.getElementById('confirmOkBtn').textContent = confirmLabel;
    document.getElementById('confirmCancelBtn').textContent = cancelLabel;
    confirmCallback = onConfirm;
    openModal('confirmModal');
}

function closeConfirm() {
    confirmCallback = null;
    closeModal('confirmModal');
}

/* =========================================================
   MODALS
   ========================================================= */

function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = false;
}

function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = true;
}

// Click outside to close + escape key
document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', e => {
        if (e.target === overlay) {
            if (overlay.id === 'confirmModal') closeConfirm();
            else closeModal(overlay.id);
        }
    });
});

document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
        document.querySelectorAll('.modal-overlay:not([hidden])').forEach(overlay => {
            if (overlay.id === 'confirmModal') closeConfirm();
            else closeModal(overlay.id);
        });
    }
});

/* =========================================================
   NAVIGATION
   ========================================================= */

const VIEW_META = {
    overview: { title: 'Dashboard', subtitle: 'Track your affiliate performance' },
    analytics: { title: 'Analytics', subtitle: 'Detailed performance metrics' },
    promo: { title: 'Promo Codes', subtitle: 'Manage your promotional codes' },
    links: { title: 'Referral Links', subtitle: 'Share these links to earn commissions' },
    referrals: { title: 'Referrals', subtitle: 'Users who signed up through your links' },
    commissions: { title: 'Commissions', subtitle: 'Earnings history' },
    payouts: { title: 'Payouts', subtitle: 'Withdraw your earnings' },
    profile: { title: 'Profile', subtitle: 'Your account information' },
    settings: { title: 'Settings', subtitle: 'Security and preferences' }
};

function navigate(view) {
    if (!VIEW_META[view]) return;
    activeView = view;

    document.querySelectorAll('.view').forEach(v => {
        v.classList.toggle('active', v.dataset.view === view);
    });

    document.querySelectorAll('.nav-item').forEach(n => {
        n.classList.toggle('active', n.dataset.view === view);
    });

    document.getElementById('pageTitle').textContent = VIEW_META[view].title;
    document.getElementById('pageSubtitle').textContent = VIEW_META[view].subtitle;

    // Close mobile sidebar
    document.getElementById('main').closest('.app').classList.remove('sidebar-open');

    // Render view-specific content
    if (view === 'overview') renderOverview();
    if (view === 'analytics') renderAnalytics();
    if (view === 'promo') renderPromoTable();
    if (view === 'links') renderLinks();
    if (view === 'referrals') renderReferralsTable();
    if (view === 'commissions') renderCommissionsTable();
    if (view === 'payouts') renderPayouts();
    if (view === 'profile') renderProfileForm();
    if (view === 'settings') renderSettingsForm();

    // Scroll to top
    document.getElementById('content').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* =========================================================
   CHART HELPERS
   ========================================================= */

function destroyCharts() {
    Object.keys(charts).forEach(k => {
        if (charts[k]) {
            charts[k].destroy();
            charts[k] = null;
        }
    });
}

function createLineChart(canvasId, labels, datasets) {
    const ctx = document.getElementById(canvasId);
    if (!ctx) return null;
    return new Chart(ctx, {
        type: 'line',
        data: { labels, datasets },
        options: {
            ...CHART_DEFAULTS,
            plugins: {
                ...CHART_DEFAULTS.plugins,
                tooltip: {
                    backgroundColor: '#111520',
                    borderColor: '#1e2533',
                    borderWidth: 1,
                    titleColor: '#e8edf5',
                    bodyColor: '#8892a3',
                    padding: 10,
                    displayColors: true
                }
            }
        }
    });
}

/* =========================================================
   OVERVIEW RENDER
   ========================================================= */

function renderOverview() {
    const a = state.affiliate;
    const totals = state.totals;

    // Header
    document.getElementById('sidebarUserName').textContent = a.name;
    document.getElementById('topbarUserName').textContent = a.name;
    document.getElementById('topbarUserEmail').textContent = a.email;
    document.getElementById('sidebarAvatar').textContent = a.name.charAt(0).toUpperCase();
    document.getElementById('topbarAvatar').textContent = a.name.charAt(0).toUpperCase();

    // Stats
    document.getElementById('statTotal').textContent = fmtMoney(totals.totalEarnings);
    document.getElementById('statAvailable').textContent = fmtMoney(totals.availableBalance);
    document.getElementById('statPending').textContent = fmtMoney(totals.pendingCommissions);
    document.getElementById('statReferrals').textContent = state.referrals.length;

    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const newThisMonth = state.referrals.filter(r => r.joinedAt >= monthStart.getTime()).length;
    document.getElementById('statReferralsChange').textContent = `+${newThisMonth} this month`;

    const totalConv = state.referrals.filter(r => r.depositsCount > 0).length;
    const totalClicks = state.dailyStats.reduce((s, d) => s + d.clicks, 0);
    const convRate = totalClicks > 0 ? ((totalConv / totalClicks) * 100).toFixed(1) : '0.0';
    document.getElementById('statConversions').textContent = totalConv;
    document.getElementById('statClicks').textContent = fmt(totalClicks);
    document.getElementById('statConvRate').textContent = convRate + '%';

    const activePromos = state.promos.filter(p => p.status === 'active' && (!p.expiry || p.expiry > Date.now())).length;
    document.getElementById('statActivePromos').textContent = activePromos;

    // Last month comparison
    const last30 = Date.now() - 30 * 86400000;
    const prev30 = Date.now() - 60 * 86400000;
    const thisMonthEarnings = state.commissions.filter(c => c.timestamp >= last30).reduce((s, c) => s + c.commission, 0);
    const prevMonthEarnings = state.commissions.filter(c => c.timestamp >= prev30 && c.timestamp < last30).reduce((s, c) => s + c.commission, 0);
    if (prevMonthEarnings > 0) {
        const pct = ((thisMonthEarnings - prevMonthEarnings) / prevMonthEarnings * 100).toFixed(1);
        const el = document.getElementById('statTotalChange');
        el.textContent = `${pct >= 0 ? '+' : ''}${pct}% vs last month`;
        el.className = 'stat-change ' + (pct >= 0 ? 'up' : 'down');
    } else {
        document.getElementById('statTotalChange').textContent = 'No prior data yet';
    }

    // Charts
    if (charts.earnings) charts.earnings.destroy();
    if (charts.referrals) charts.referrals.destroy();

    const last30Days = state.dailyStats.slice(-30);
    const labels = last30Days.map(d => {
        const date = new Date(d.date);
        return `${date.getDate()}/${date.getMonth() + 1}`;
    });

    charts.earnings = createLineChart('earningsChart', labels, [{
        label: 'Revenue',
        data: last30Days.map(d => d.revenue),
        borderColor: '#f5a623',
        backgroundColor: 'rgba(245, 166, 35, 0.1)',
        tension: 0.3,
        fill: true,
        pointRadius: 0,
        pointHoverRadius: 4,
        borderWidth: 2
    }]);

    charts.referrals = createLineChart('referralsChart', labels, [
        {
            label: 'Signups',
            data: last30Days.map(d => d.signups),
            borderColor: '#3b82f6',
            backgroundColor: 'rgba(59, 130, 246, 0.1)',
            tension: 0.3,
            fill: true,
            pointRadius: 0,
            pointHoverRadius: 4,
            borderWidth: 2
        },
        {
            label: 'Conversions',
            data: last30Days.map(d => d.conversions),
            borderColor: '#16a34a',
            backgroundColor: 'rgba(22, 163, 74, 0.1)',
            tension: 0.3,
            fill: true,
            pointRadius: 0,
            pointHoverRadius: 4,
            borderWidth: 2
        }
    ]);

    // Activity feed
    renderRecentActivity();
}

function renderRecentActivity() {
    const el = document.getElementById('recentActivity');
    if (!el) return;

    const activities = [];

    // Commissions
    state.commissions.slice(0, 5).forEach(c => {
        activities.push({
            type: 'accent',
            icon: '💰',
            text: `Earned ${fmtMoney(c.commission)} from ${c.refName}`,
            meta: timeAgo(c.timestamp),
            ts: c.timestamp
        });
    });

    // Referrals
    state.referrals.slice(0, 5).forEach(r => {
        activities.push({
            type: 'info',
            icon: '👤',
            text: `${r.name} signed up`,
            meta: timeAgo(r.joinedAt),
            ts: r.joinedAt
        });
    });

    // Payouts
    state.payouts.forEach(p => {
        activities.push({
            type: p.status === 'paid' ? 'success' : 'info',
            icon: p.status === 'paid' ? '✓' : '⏳',
            text: `Withdrawal ${fmtMoney(p.amount)} — ${p.status}`,
            meta: timeAgo(p.createdAt),
            ts: p.createdAt
        });
    });

    activities.sort((a, b) => b.ts - a.ts);
    const top = activities.slice(0, 8);

    if (!top.length) {
        el.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:13px;">No recent activity yet</div>';
        return;
    }

    el.innerHTML = top.map(a => `
        <div class="activity-item">
            <div class="activity-left">
                <div class="activity-icon ${a.type}">${a.icon}</div>
                <div class="activity-text">${escapeHtml(a.text)}</div>
            </div>
            <div class="activity-meta">${a.meta}</div>
        </div>
    `).join('');
}

/* =========================================================
   ANALYTICS
   ========================================================= */

function renderAnalytics() {
    const days = analyticsRange;
    const data = state.dailyStats.slice(-days);

    const totalClicks = data.reduce((s, d) => s + d.clicks, 0);
    const totalSignups = data.reduce((s, d) => s + d.signups, 0);
    const totalConversions = data.reduce((s, d) => s + d.conversions, 0);
    const totalRevenue = data.reduce((s, d) => s + d.revenue, 0);

    document.getElementById('anClicks').textContent = fmt(totalClicks);
    document.getElementById('anSignups').textContent = fmt(totalSignups);
    document.getElementById('anConversions').textContent = fmt(totalConversions);
    document.getElementById('anRevenue').textContent = fmtMoney(totalRevenue);

    if (charts.analytics) charts.analytics.destroy();

    const labels = data.map(d => {
        const date = new Date(d.date);
        return `${date.getDate()}/${date.getMonth() + 1}`;
    });

    charts.analytics = createLineChart('analyticsChart', labels, [
        {
            label: 'Clicks',
            data: data.map(d => d.clicks),
            borderColor: '#f5a623',
            backgroundColor: 'rgba(245, 166, 35, 0.1)',
            tension: 0.3,
            fill: true,
            pointRadius: 0,
            pointHoverRadius: 4,
            borderWidth: 2
        },
        {
            label: 'Signups',
            data: data.map(d => d.signups),
            borderColor: '#3b82f6',
            backgroundColor: 'rgba(59, 130, 246, 0.1)',
            tension: 0.3,
            fill: false,
            pointRadius: 0,
            pointHoverRadius: 4,
            borderWidth: 2
        },
        {
            label: 'Conversions',
            data: data.map(d => d.conversions),
            borderColor: '#16a34a',
            backgroundColor: 'rgba(22, 163, 74, 0.1)',
            tension: 0.3,
            fill: false,
            pointRadius: 0,
            pointHoverRadius: 4,
            borderWidth: 2
        }
    ]);

    // Top promo table
    const topPromos = [...state.promos]
        .map(p => ({
            ...p,
            conversionRate: p.stats.uses > 0 ? ((p.stats.conversions / p.stats.uses) * 100).toFixed(1) : '0.0'
        }))
        .sort((a, b) => b.stats.revenue - a.stats.revenue)
        .slice(0, 5);

    const tbody = document.getElementById('topPromoTable');
    if (!topPromos.length) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:20px;">No promo code data yet</td></tr>';
    } else {
        tbody.innerHTML = topPromos.map(p => `
            <tr>
                <td class="code-cell">${escapeHtml(p.code)}</td>
                <td>${p.stats.uses}</td>
                <td>${p.stats.signups}</td>
                <td>${p.conversionRate}%</td>
                <td>${fmtMoney(p.stats.revenue)}</td>
            </tr>
        `).join('');
    }
}

/* =========================================================
   PROMO CODES
   ========================================================= */

function validatePromoCode(code, excludeId = null) {
    if (!code || !code.trim()) return { ok: false, error: 'Code is required' };
    const clean = code.trim().toUpperCase();
    if (clean.length < 3) return { ok: false, error: 'Code must be at least 3 characters' };
    if (clean.length > 20) return { ok: false, error: 'Code must be 20 characters or less' };
    if (!/^[A-Z0-9-]+$/.test(clean)) return { ok: false, error: 'Only A-Z, 0-9, and dashes allowed' };
    const dup = state.promos.find(p => p.code === clean && p.id !== excludeId);
    if (dup) return { ok: false, error: 'A promo code with that name already exists' };
    return { ok: true, value: clean };
}

function generatePromoCode() {
    const prefixes = ['WIN', 'PLAY', 'LUCKY', 'JACK', 'BIG', 'BONUS', 'BD'];
    const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
    const num = Math.floor(100 + Math.random() * 900);
    return prefix + num;
}

function openPromoModal(promoId = null) {
    const form = document.getElementById('promoForm');
    form.reset();
    document.getElementById('promoEditId').value = '';

    if (promoId) {
        const promo = state.promos.find(p => p.id === promoId);
        if (!promo) return;
        document.getElementById('promoModalTitle').textContent = 'Edit promo code';
        document.getElementById('promoEditId').value = promo.id;
        document.getElementById('promoCode').value = promo.code;
        document.getElementById('promoDesc').value = promo.description || '';
        document.getElementById('promoType').value = promo.type;
        document.getElementById('promoValue').value = promo.value;
        document.getElementById('promoLimit').value = promo.limit || 0;
        document.getElementById('promoExpiry').value = promo.expiry ? new Date(promo.expiry).toISOString().slice(0, 10) : '';
        document.getElementById('promoStatus').value = promo.status;
    } else {
        document.getElementById('promoModalTitle').textContent = 'New promo code';
    }

    updatePromoValueLabel();
    openModal('promoModal');
    setTimeout(() => document.getElementById('promoCode').focus(), 100);
}

function updatePromoValueLabel() {
    const type = document.getElementById('promoType').value;
    const label = document.getElementById('promoValueLabel');
    const input = document.getElementById('promoValue');
    if (type === 'percent') {
        label.textContent = 'Discount %';
        input.max = 100;
    } else {
        label.textContent = 'Discount amount (৳)';
        input.removeAttribute('max');
    }
}

function savePromoCode(e) {
    e.preventDefault();
    const editId = document.getElementById('promoEditId').value;
    const rawCode = document.getElementById('promoCode').value;
    const validation = validatePromoCode(rawCode, editId || null);
    if (!validation.ok) {
        showToast(validation.error, 'error');
        return;
    }

    const value = parseFloat(document.getElementById('promoValue').value);
    const type = document.getElementById('promoType').value;

    if (!value || value <= 0) {
        showToast('Discount value must be greater than 0', 'error');
        return;
    }
    if (type === 'percent' && value > 100) {
        showToast('Percentage discount cannot exceed 100%', 'error');
        return;
    }

    const expiryVal = document.getElementById('promoExpiry').value;
    const expiry = expiryVal ? new Date(expiryVal).getTime() : null;
    if (expiry && expiry < Date.now()) {
        showToast('Expiry date must be in the future', 'error');
        return;
    }

    const data = {
        code: validation.value,
        description: document.getElementById('promoDesc').value.trim(),
        type,
        value,
        limit: parseInt(document.getElementById('promoLimit').value) || 0,
        expiry,
        status: document.getElementById('promoStatus').value
    };

    if (editId) {
        const idx = state.promos.findIndex(p => p.id === editId);
        if (idx >= 0) {
            state.promos[idx] = { ...state.promos[idx], ...data };
            showToast('Promo code updated', 'success');
        }
    } else {
        state.promos.unshift({
            id: 'promo_' + Date.now(),
            ...data,
            used: 0,
            createdAt: Date.now(),
            stats: { uses: 0, signups: 0, conversions: 0, revenue: 0 }
        });
        showToast('Promo code created', 'success');
    }

    saveState();
    closeModal('promoModal');
    renderPromoTable();
    if (activeView === 'overview') renderOverview();
}

function deletePromo(id) {
    const promo = state.promos.find(p => p.id === id);
    if (!promo) return;

    showConfirm({
        title: 'Delete promo code?',
        message: `"${promo.code}" will be removed. Historical orders and commission records that used this code are preserved. This cannot be undone.`,
        confirmLabel: 'Delete',
        onConfirm: () => {
            state.promos = state.promos.filter(p => p.id !== id);
            saveState();
            renderPromoTable();
            showToast('Promo code deleted', 'success');
        }
    });
}

function togglePromoStatus(id) {
    const promo = state.promos.find(p => p.id === id);
    if (!promo) return;
    promo.status = promo.status === 'active' ? 'inactive' : 'active';
    saveState();
    renderPromoTable();
    showToast(`Promo ${promo.status === 'active' ? 'activated' : 'deactivated'}`, 'success');
}

function getPromoDisplayStatus(promo) {
    if (promo.expiry && promo.expiry < Date.now()) return 'expired';
    if (promo.status === 'inactive') return 'inactive';
    if (promo.limit > 0 && promo.used >= promo.limit) return 'expired';
    return 'active';
}

function renderPromoTable() {
    const tbody = document.getElementById('promoTableBody');
    const empty = document.getElementById('promoEmpty');
    const pagination = document.getElementById('promoPagination');
    if (!tbody) return;

    const search = (document.getElementById('promoSearch')?.value || '').toLowerCase().trim();
    const statusFilter = document.getElementById('promoStatusFilter')?.value || '';

    let filtered = state.promos.filter(p => {
        if (search && !p.code.toLowerCase().includes(search) && !(p.description || '').toLowerCase().includes(search)) return false;
        if (statusFilter && getPromoDisplayStatus(p) !== statusFilter) return false;
        return true;
    });

    if (!filtered.length) {
        tbody.innerHTML = '';
        if (state.promos.length === 0) {
            empty.hidden = false;
        } else {
            empty.hidden = false;
            empty.querySelector('h4').textContent = 'No promo codes match your filters';
            empty.querySelector('p').textContent = 'Try adjusting your search or clearing the filter.';
            empty.querySelector('button')?.style.display === '';
        }
        pagination.innerHTML = '';
        return;
    }

    empty.hidden = true;

    // Pagination
    const totalPages = Math.ceil(filtered.length / PROMO_PER_PAGE);
    if (promoPage > totalPages) promoPage = 1;
    const start = (promoPage - 1) * PROMO_PER_PAGE;
    const pageItems = filtered.slice(start, start + PROMO_PER_PAGE);

    tbody.innerHTML = pageItems.map(p => {
        const displayStatus = getPromoDisplayStatus(p);
        const discountText = p.type === 'percent' ? `${p.value}%` : fmtMoney(p.value);
        const usageText = p.limit > 0 ? `${p.used} / ${p.limit}` : `${p.used} / ∞`;
        const expiryText = p.expiry ? fmtDate(p.expiry) : 'Never';

        return `
            <tr>
                <td>
                    <div class="code-cell">${escapeHtml(p.code)}</div>
                    ${p.description ? `<div style="font-size:11px;color:var(--text-muted);margin-top:2px;">${escapeHtml(p.description)}</div>` : ''}
                </td>
                <td>${discountText}</td>
                <td>${usageText}</td>
                <td>${expiryText}</td>
                <td><span class="badge ${displayStatus}">${displayStatus}</span></td>
                <td class="actions-cell">
                    <button class="icon-action" title="Edit" onclick="openPromoModal('${p.id}')">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                    </button>
                    <button class="icon-action" title="${displayStatus === 'active' ? 'Deactivate' : 'Activate'}" onclick="togglePromoStatus('${p.id}')">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>
                    </button>
                    <button class="icon-action danger" title="Delete" onclick="deletePromo('${p.id}')">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                    </button>
                </td>
            </tr>
        `;
    }).join('');

    // Pagination controls
    if (totalPages <= 1) {
        pagination.innerHTML = '';
    } else {
        let html = `<button ${promoPage === 1 ? 'disabled' : ''} onclick="setPromoPage(${promoPage - 1})">←</button>`;
        for (let i = 1; i <= totalPages; i++) {
            html += `<button class="${i === promoPage ? 'active' : ''}" onclick="setPromoPage(${i})">${i}</button>`;
        }
        html += `<button ${promoPage === totalPages ? 'disabled' : ''} onclick="setPromoPage(${promoPage + 1})">→</button>`;
        pagination.innerHTML = html;
    }
}

function setPromoPage(page) {
    promoPage = page;
    renderPromoTable();
}

/* =========================================================
   REFERRAL LINKS
   ========================================================= */

function renderLinks() {
    const code = state.affiliate.referralCode;
    const primary = `${SITE_URL}/?ref=${code}`;
    document.getElementById('primaryLink').textContent = primary;

    // QR
    const qrBox = document.getElementById('qrBox');
    qrBox.innerHTML = '';
    try {
        new QRCode(qrBox, {
            text: primary,
            width: 160,
            height: 160,
            colorDark: '#0a0c10',
            colorLight: '#ffffff',
            correctLevel: QRCode.CorrectLevel.M
        });
    } catch (e) {
        qrBox.innerHTML = '<div style="color:#666;font-size:11px;">QR unavailable</div>';
    }

    // Per-promo links
    const linkGrid = document.getElementById('linkGrid');
    const activePromos = state.promos.filter(p => getPromoDisplayStatus(p) === 'active');

    if (!activePromos.length) {
        linkGrid.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:13px;">Create a promo code to generate tracked links</div>';
        return;
    }

    linkGrid.innerHTML = activePromos.map(p => {
        const url = `${SITE_URL}/?ref=${code}&promo=${p.code}`;
        return `
            <div class="link-item">
                <div class="link-item-title">${escapeHtml(p.code)}</div>
                <div class="link-item-code">${escapeHtml(url)}</div>
                <div class="link-item-actions">
                    <button class="btn sm" onclick="copyText('${escapeHtml(url)}')">Copy</button>
                </div>
            </div>
        `;
    }).join('');
}

function copyPrimaryLink() {
    const link = document.getElementById('primaryLink').textContent;
    copyText(link);
}

function copyReferralCode() {
    copyText(state.affiliate.referralCode);
}

function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(() => {
            showToast('Copied to clipboard', 'success');
        }).catch(() => fallbackCopy(text));
    } else {
        fallbackCopy(text);
    }
}

function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
        document.execCommand('copy');
        showToast('Copied to clipboard', 'success');
    } catch (e) {
        showToast('Could not copy — please select and copy manually', 'error');
    }
    document.body.removeChild(ta);
}

function downloadQR() {
    const qrBox = document.getElementById('qrBox');
    const canvas = qrBox.querySelector('canvas');
    const img = qrBox.querySelector('img');
    const url = canvas ? canvas.toDataURL('image/png') : (img ? img.src : null);
    if (!url) {
        showToast('QR not available', 'error');
        return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = `affiliate-qr-${state.affiliate.referralCode}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast('QR downloaded', 'success');
}

/* =========================================================
   REFERRALS TABLE
   ========================================================= */

function renderReferralsTable() {
    const tbody = document.getElementById('referralsTableBody');
    const empty = document.getElementById('referralsEmpty');
    if (!tbody) return;

    const search = (document.getElementById('refSearch')?.value || '').toLowerCase().trim();
    const statusFilter = document.getElementById('refStatusFilter')?.value || '';

    let filtered = state.referrals.filter(r => {
        if (search && !r.name.toLowerCase().includes(search) && !r.email.toLowerCase().includes(search)) return false;
        if (statusFilter && r.status !== statusFilter) return false;
        return true;
    });

    filtered.sort((a, b) => b.joinedAt - a.joinedAt);

    if (!filtered.length) {
        tbody.innerHTML = '';
        empty.hidden = false;
        return;
    }

    empty.hidden = true;

    tbody.innerHTML = filtered.map(r => `
        <tr>
            <td>
                <div style="font-weight:600;">${escapeHtml(r.name)}</div>
                <div style="font-size:11px;color:var(--text-muted);">${escapeHtml(r.email)}</div>
            </td>
            <td>${fmtDate(r.joinedAt)}</td>
            <td><span class="badge ${r.status === 'active' ? 'active' : r.status === 'pending' ? 'pending' : 'inactive'}">${r.status}</span></td>
            <td>${r.depositsCount} · ${fmtMoney(r.totalDeposits)}</td>
            <td class="align-right" style="font-weight:700;color:var(--success);">${fmtMoney(r.commissionEarned)}</td>
        </tr>
    `).join('');
}

/* =========================================================
   COMMISSIONS
   ========================================================= */

function renderCommissionsTable() {
    const tbody = document.getElementById('commissionsTableBody');
    const empty = document.getElementById('commissionsEmpty');
    if (!tbody) return;

    const fromVal = document.getElementById('commFrom')?.value;
    const toVal = document.getElementById('commTo')?.value;
    const statusFilter = document.getElementById('commStatusFilter')?.value || '';

    const fromTs = fromVal ? new Date(fromVal).getTime() : 0;
    const toTs = toVal ? new Date(toVal).getTime() + 86400000 : Infinity;

    let filtered = state.commissions.filter(c => {
        if (c.timestamp < fromTs || c.timestamp > toTs) return false;
        if (statusFilter && c.status !== statusFilter) return false;
        return true;
    });

    filtered.sort((a, b) => b.timestamp - a.timestamp);

    if (!filtered.length) {
        tbody.innerHTML = '';
        empty.hidden = false;
        return;
    }

    empty.hidden = true;

    tbody.innerHTML = filtered.map(c => `
        <tr>
            <td>${fmtDate(c.timestamp)}</td>
            <td>
                <span class="badge ${c.type === 'first' ? 'approved' : 'inactive'}">${c.type === 'first' ? 'First deposit' : 'Recurring'}</span>
            </td>
            <td>${escapeHtml(c.refName)}</td>
            <td>${fmtMoney(c.depositAmount)}</td>
            <td>${c.rate}%</td>
            <td class="align-right" style="font-weight:700;color:var(--success);">${fmtMoney(c.commission)}</td>
            <td><span class="badge ${c.status}">${c.status}</span></td>
        </tr>
    `).join('');
}

/* =========================================================
   PAYOUTS
   ========================================================= */

function renderPayouts() {
    const totals = state.totals;
    const pendingAmount = state.payouts.filter(p => p.status === 'pending').reduce((s, p) => s + p.amount, 0);
    const lifetimePaid = state.payouts.filter(p => p.status === 'paid' || p.status === 'approved').reduce((s, p) => s + p.amount, 0);

    document.getElementById('payoutAvailable').textContent = fmtMoney(totals.availableBalance);
    document.getElementById('payoutPending').textContent = fmtMoney(pendingAmount);
    document.getElementById('payoutLifetime').textContent = fmtMoney(lifetimePaid);

    const requestBtn = document.getElementById('requestPayoutBtn');
    const canWithdraw = totals.availableBalance >= MIN_WITHDRAWAL;
    requestBtn.disabled = !canWithdraw;
    requestBtn.textContent = canWithdraw ? 'Request withdrawal' : `Min ${MIN_WITHDRAWAL} ৳ to withdraw`;

    const tbody = document.getElementById('payoutsTableBody');
    const empty = document.getElementById('payoutsEmpty');

    if (!state.payouts.length) {
        tbody.innerHTML = '';
        empty.hidden = false;
        return;
    }

    empty.hidden = true;

    const sorted = [...state.payouts].sort((a, b) => b.createdAt - a.createdAt);
    tbody.innerHTML = sorted.map(p => `
        <tr>
            <td>${fmtDate(p.createdAt)}</td>
            <td style="font-weight:700;">${fmtMoney(p.amount)}</td>
            <td>${escapeHtml(p.method)}</td>
            <td><span class="badge ${p.status}">${p.status}</span></td>
            <td>${p.resolvedAt ? fmtDate(p.resolvedAt) : '—'}</td>
        </tr>
    `).join('');
}

function openPayoutModal() {
    const totals = state.totals;
    if (totals.availableBalance < MIN_WITHDRAWAL) {
        showToast(`You need at least ${fmtMoney(MIN_WITHDRAWAL)} to withdraw`, 'error');
        return;
    }
    document.getElementById('payoutAmount').value = totals.availableBalance;
    document.getElementById('payoutAmount').max = totals.availableBalance;
    document.getElementById('payoutAvailableHint').textContent = fmtMoney(totals.availableBalance);
    document.getElementById('payoutDetails').value =
        `${state.affiliate.paymentMethod} ${state.affiliate.paymentNumber}`;
    openModal('payoutModal');
}

function submitPayout(e) {
    e.preventDefault();
    const amount = parseFloat(document.getElementById('payoutAmount').value);
    const details = document.getElementById('payoutDetails').value.trim();

    if (!amount || amount < MIN_WITHDRAWAL) {
        showToast(`Minimum withdrawal is ${fmtMoney(MIN_WITHDRAWAL)}`, 'error');
        return;
    }
    if (amount > state.totals.availableBalance) {
        showToast('Amount exceeds available balance', 'error');
        return;
    }
    if (!details || details.length < 6) {
        showToast('Enter valid payment details', 'error');
        return;
    }

    state.payouts.push({
        id: 'pay_' + Date.now(),
        amount,
        method: details,
        status: 'pending',
        createdAt: Date.now(),
        resolvedAt: null
    });

    state.totals.availableBalance -= amount;

    // Add notification
    state.notifications.unshift({
        id: 'n_' + Date.now(),
        text: `💸 Withdrawal request submitted: ${fmtMoney(amount)}`,
        ts: Date.now(),
        read: false
    });

    saveState();
    closeModal('payoutModal');
    renderPayouts();
    renderNotifications();
    showToast('Withdrawal request submitted', 'success');
}

/* =========================================================
   PROFILE
   ========================================================= */

function renderProfileForm() {
    const a = state.affiliate;
    document.getElementById('profName').value = a.name;
    document.getElementById('profEmail').value = a.email;
    document.getElementById('profMethod').value = a.paymentMethod || 'Bkash';
    document.getElementById('profNumber').value = a.paymentNumber || '';
    document.getElementById('profMessage').value = a.message || '';
    document.getElementById('profReferralCode').textContent = a.referralCode;
}

function saveProfile(e) {
    e.preventDefault();
    const name = document.getElementById('profName').value.trim();
    const method = document.getElementById('profMethod').value;
    const number = document.getElementById('profNumber').value.trim();
    const message = document.getElementById('profMessage').value.trim();

    if (!name || name.length < 2) {
        showToast('Enter your full name', 'error');
        return;
    }
    if (number && !/^\d{11}$/.test(number)) {
        showToast('Payment number must be 11 digits', 'error');
        return;
    }

    Object.assign(state.affiliate, {
        name,
        paymentMethod: method,
        paymentNumber: number,
        message
    });

    saveState();
    renderProfileForm();
    renderOverview();
    showToast('Profile updated', 'success');
}

/* =========================================================
   SETTINGS
   ========================================================= */

function renderSettingsForm() {
    document.getElementById('pwCurrent').value = '';
    document.getElementById('pwNew').value = '';
    document.getElementById('pwConfirm').value = '';
}

function savePassword(e) {
    e.preventDefault();
    const current = document.getElementById('pwCurrent').value;
    const newPw = document.getElementById('pwNew').value;
    const confirm = document.getElementById('pwConfirm').value;

    if (!current) {
        showToast('Enter your current password', 'error');
        return;
    }
    if (!newPw || newPw.length < 8) {
        showToast('New password must be at least 8 characters', 'error');
        return;
    }
    if (newPw !== confirm) {
        showToast('Passwords do not match', 'error');
        return;
    }

    // Demo — no real backend
    showToast('Password updated (demo only — not persisted)', 'success');
    renderSettingsForm();
}

/* =========================================================
   NOTIFICATIONS
   ========================================================= */

function renderNotifications() {
    const list = document.getElementById('notifList');
    const badge = document.getElementById('notifBadge');
    if (!list) return;

    const unread = state.notifications.filter(n => !n.read).length;
    if (unread > 0) {
        badge.style.display = 'flex';
        badge.textContent = unread;
    } else {
        badge.style.display = 'none';
    }

    if (!state.notifications.length) {
        list.innerHTML = '<div class="notif-empty">No notifications</div>';
        return;
    }

    list.innerHTML = state.notifications.slice(0, 15).map(n => `
        <div class="notif-item ${n.read ? '' : 'unread'}" onclick="markNotifRead('${n.id}')">
            <div>${escapeHtml(n.text)}</div>
            <span class="notif-time">${timeAgo(n.ts)}</span>
        </div>
    `).join('');
}

function markNotifRead(id) {
    const notif = state.notifications.find(n => n.id === id);
    if (notif && !notif.read) {
        notif.read = true;
        saveState();
        renderNotifications();
    }
}

function markAllRead() {
    state.notifications.forEach(n => n.read = true);
    saveState();
    renderNotifications();
    showToast('All notifications marked as read', 'success');
}

/* =========================================================
   SIDEBAR / DROPDOWNS
   ========================================================= */

function toggleSidebar() {
    const app = document.getElementById('main').closest('.app');
    if (window.innerWidth <= 900) {
        app.classList.toggle('sidebar-open');
    } else {
        app.classList.toggle('sidebar-collapsed');
    }
}

document.getElementById('sidebarToggle').addEventListener('click', toggleSidebar);

// Nav
document.getElementById('sidebarNav').addEventListener('click', e => {
    const item = e.target.closest('.nav-item');
    if (item && item.dataset.view) navigate(item.dataset.view);
});

// Notifications dropdown
document.getElementById('notifBtn').addEventListener('click', e => {
    e.stopPropagation();
    const dd = document.getElementById('notifDropdown');
    dd.hidden = !dd.hidden;
    document.getElementById('profileDropdown').hidden = true;
});

document.getElementById('markAllReadBtn').addEventListener('click', markAllRead);

// Profile dropdown
document.getElementById('profileBtn').addEventListener('click', e => {
    e.stopPropagation();
    const dd = document.getElementById('profileDropdown');
    dd.hidden = !dd.hidden;
    document.getElementById('notifDropdown').hidden = true;
});

document.getElementById('profileDropdown').addEventListener('click', e => {
    const item = e.target.closest('.dropdown-item');
    if (!item) return;
    document.getElementById('profileDropdown').hidden = true;
    const action = item.dataset.action;
    if (action === 'profile') navigate('profile');
    if (action === 'password') navigate('settings');
    if (action === 'payment') navigate('profile');
    if (action === 'logout') {
        showConfirm({
            title: 'Sign out?',
            message: 'You will be returned to the login screen. In this demo, you can simply reload.',
            confirmLabel: 'Sign out',
            onConfirm: () => {
                showToast('Signed out (demo only)', 'success');
            }
        });
    }
});

// Close dropdowns on outside click
document.addEventListener('click', e => {
    if (!e.target.closest('.notif-wrap') && !e.target.closest('.profile-wrap')) {
        document.getElementById('notifDropdown').hidden = true;
        document.getElementById('profileDropdown').hidden = true;
    }
});

/* =========================================================
   EVENT BINDINGS
   ========================================================= */

// Promo CRUD
document.getElementById('newPromoBtn').addEventListener('click', () => openPromoModal());
document.getElementById('emptyPromoCreate').addEventListener('click', () => openPromoModal());
document.getElementById('promoForm').addEventListener('submit', savePromoCode);
document.getElementById('promoType').addEventListener('change', updatePromoValueLabel);

document.getElementById('generateCodeBtn').addEventListener('click', () => {
    document.getElementById('promoCode').value = generatePromoCode();
});

document.getElementById('promoSearch').addEventListener('input', debounce(() => {
    promoPage = 1;
    renderPromoTable();
}, 200));
document.getElementById('promoStatusFilter').addEventListener('change', () => {
    promoPage = 1;
    renderPromoTable();
});

// Referrals filters
document.getElementById('refSearch').addEventListener('input', debounce(renderReferralsTable, 200));
document.getElementById('refStatusFilter').addEventListener('change', renderReferralsTable);

// Commissions filters
document.getElementById('commFrom').addEventListener('change', renderCommissionsTable);
document.getElementById('commTo').addEventListener('change', renderCommissionsTable);
document.getElementById('commStatusFilter').addEventListener('change', renderCommissionsTable);

// Analytics
document.getElementById('analyticsRange').addEventListener('change', e => {
    analyticsRange = parseInt(e.target.value) || 30;
    renderAnalytics();
});
document.getElementById('analyticsRefresh').addEventListener('click', () => {
    renderAnalytics();
    showToast('Analytics refreshed', 'success');
});

// Payouts
document.getElementById('requestPayoutBtn').addEventListener('click', openPayoutModal);
document.getElementById('payoutForm').addEventListener('submit', submitPayout);
document.getElementById('payoutMaxBtn').addEventListener('click', () => {
    document.getElementById('payoutAmount').value = state.totals.availableBalance;
});

// Profile
document.getElementById('profileForm').addEventListener('submit', saveProfile);

// Settings
document.getElementById('passwordForm').addEventListener('submit', savePassword);
document.getElementById('clearDataBtn').addEventListener('click', resetDemo);

// Toggle preferences — persist locally
['notifPrefCommission', 'notifPrefReferral', 'notifPrefPayout'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', () => {
        const prefs = JSON.parse(localStorage.getItem('bdwin777_prefs') || '{}');
        prefs[id] = el.checked;
        localStorage.setItem('bdwin777_prefs', JSON.stringify(prefs));
        showToast('Preference saved', 'success');
    });
});

// Confirm modal buttons
document.getElementById('confirmCancelBtn').addEventListener('click', closeConfirm);
document.getElementById('confirmOkBtn').addEventListener('click', () => {
    if (typeof confirmCallback === 'function') confirmCallback();
    closeConfirm();
});

/* =========================================================
   INIT
   ========================================================= */

function renderAll() {
    renderOverview();
    renderNotifications();
    if (activeView === 'promo') renderPromoTable();
    if (activeView === 'referrals') renderReferralsTable();
    if (activeView === 'commissions') renderCommissionsTable();
    if (activeView === 'payouts') renderPayouts();
    if (activeView === 'links') renderLinks();
    if (activeView === 'analytics') renderAnalytics();
}

function init() {
    try {
        state = loadState();

        // Restore saved toggle prefs
        const prefs = JSON.parse(localStorage.getItem('bdwin777_prefs') || '{}');
        Object.keys(prefs).forEach(id => {
            const el = document.getElementById(id);
            if (el) el.checked = prefs[id];
        });

        // Simulate brief load
        setTimeout(() => {
            document.getElementById('loadingState').hidden = true;
            document.getElementById('viewsContainer').hidden = false;
            renderOverview();
            renderNotifications();
            navigate('overview');
        }, 300);
    } catch (e) {
        console.error('Init failed:', e);
        document.getElementById('loadingState').hidden = true;
        document.getElementById('errorState').hidden = false;
        document.getElementById('errorMessage').textContent = e.message || 'Unexpected error';
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

/* =========================================================
   EXPOSE GLOBALS
   Used by inline onclick handlers in HTML
   ========================================================= */

window.openPromoModal = openPromoModal;
window.deletePromo = deletePromo;
window.togglePromoStatus = togglePromoStatus;
window.setPromoPage = setPromoPage;
window.copyPrimaryLink = copyPrimaryLink;
window.copyReferralCode = copyReferralCode;
window.copyText = copyText;
window.downloadQR = downloadQR;
window.markNotifRead = markNotifRead;
window.closeModal = closeModal;
window.resetDemo = resetDemo;
