// ============================================================
// affiliate.js – Affiliate Dashboard (Enhanced)
// ============================================================

const firebaseConfig = {
    apiKey: 'AIzaSyBYgC9_4_Sv2Ikqw5I2gKUWYJ-lhAybNRE',
    authDomain: 'kmhiu-2693c.firebaseapp.com',
    projectId: 'kmhiu-2693c',
    storageBucket: 'kmhiu-2693c.firebasestorage.app',
    messagingSenderId: '642375941060',
    appId: '1:642375941060:web:214540d0a9c1e25bbcc291'
};
firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();

let currentUser = null;
let affiliateData = null;
let withdrawalHistory = [];

// DOM refs
const statsEls = {
    totalEarnings: document.getElementById('totalEarnings'),
    availableBalance: document.getElementById('availableBalance'),
    totalReferrals: document.getElementById('totalReferrals'),
    activeReferrals: document.getElementById('activeReferrals')
};
const referralLinkInput = document.getElementById('referralLink');
const trackingLinkExample = document.getElementById('trackingLinkExample');
const recentCommissionsList = document.getElementById('recentCommissionsList');
const referralsList = document.getElementById('referralsList');
const fullHistoryList = document.getElementById('fullCommissionHistory');
const withdrawalHistoryList = document.getElementById('withdrawalHistoryList');

// ===== AUTH =====
firebase.auth().onAuthStateChanged(async (user) => {
    if (!user) {
        window.location.href = '/';
        return;
    }
    currentUser = user;
    const userSnap = await db.collection('users').doc(user.uid).get();
    if (!userSnap.exists) {
        window.location.href = '/';
        return;
    }
    const userData = userSnap.data();
    document.getElementById('affName').textContent = userData.name || user.email;
    document.getElementById('affAv').textContent = userData.avatar || '👤';

    const affSnap = await db.collection('affiliates').doc(user.uid).get();
    if (!affSnap.exists) {
        window.location.href = '/affiliate-register';
        return;
    }
    const affData = affSnap.data();
    if (affData.status !== 'active') {
        window.location.href = '/affiliate-register';
        return;
    }

    const baseUrl = window.location.origin;
    const code = affData.referralCode || '';
    if (code) {
        referralLinkInput.value = `${baseUrl}/?ref=${code}`;
        trackingLinkExample.textContent = `${baseUrl}/L?tag=d_${code}_m_129069c_&site=5023461&ad=129069&r=registration`;
    }

    // Load withdrawal history
    loadWithdrawalHistory();
    // Load stats
    loadAffiliateData();
});

// ===== FETCH AFFILIATE DATA =====
async function loadAffiliateData() {
    try {
        const token = await currentUser.getIdToken();
        const res = await fetch('/api/affiliate-stats', {
            headers: { 'Authorization': 'Bearer ' + token }
        });
        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || 'Failed to load stats');
        }
        const data = await res.json();
        affiliateData = data;
        renderDashboard(data);
        renderCommissionChart(data);
    } catch (e) {
        showToast('Error loading affiliate data: ' + e.message, 'error');
        if (e.message.includes('not active')) {
            window.location.href = '/affiliate-register';
        }
    }
}

// ===== LOAD WITHDRAWAL HISTORY =====
async function loadWithdrawalHistory() {
    try {
        const token = await currentUser.getIdToken();
        const res = await fetch('/api/affiliate-withdrawals-history', {
            headers: { 'Authorization': 'Bearer ' + token }
        });
        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || 'Failed to load withdrawal history');
        }
        const data = await res.json();
        withdrawalHistory = data;
        renderWithdrawalHistory(data);
    } catch (e) {
        console.warn('Could not load withdrawal history:', e);
        // Don't show error to user; just leave empty
        withdrawalHistory = [];
        renderWithdrawalHistory([]);
    }
}

// ===== RENDER DASHBOARD =====
function renderDashboard(data) {
    statsEls.totalEarnings.textContent = (data.totalEarnings || 0).toFixed(2) + ' ৳';
    statsEls.availableBalance.textContent = (data.availableBalance || 0).toFixed(2) + ' ৳';
    statsEls.totalReferrals.textContent = data.referredUsers ? data.referredUsers.length : 0;
    const active = data.referredUsers ? data.referredUsers.filter(u => u.depositCount && u.depositCount > 0) : [];
    statsEls.activeReferrals.textContent = active.length;

    const commissions = data.commissions || [];
    if (commissions.length === 0) {
        recentCommissionsList.innerHTML = '<div class="aff-empty">No commissions yet.</div>';
    } else {
        const recent = commissions.slice(0, 5);
        recentCommissionsList.innerHTML = recent.map(c => `
            <div class="aff-commission-item">
                <span><strong>${c.userName || 'User'}</strong> deposited ${c.depositAmount.toFixed(2)} ৳</span>
                <span>+${c.commission.toFixed(2)} ৳ <span class="type">${c.type === 'first' ? 'First' : 'Recurring'}</span></span>
            </div>
        `).join('');
    }

    const refs = data.referredUsers || [];
    if (refs.length === 0) {
        referralsList.innerHTML = '<div class="aff-empty">You haven\'t referred anyone yet.</div>';
    } else {
        referralsList.innerHTML = refs.map(u => `
            <div class="aff-referral-item">
                <span><strong>${u.name || 'User'}</strong> (${u.email || ''})</span>
                <span>Deposits: ${u.depositCount || 0} | Total: ${u.totalDeposit || 0} ৳</span>
                <span>Commission earned: ${u.commissionEarned || 0} ৳</span>
            </div>
        `).join('');
    }

    if (commissions.length === 0) {
        fullHistoryList.innerHTML = '<div class="aff-empty">No commission history.</div>';
    } else {
        fullHistoryList.innerHTML = commissions.map(c => `
            <div class="aff-commission-item">
                <span><strong>${c.userName || 'User'}</strong> deposited ${c.depositAmount.toFixed(2)} ৳</span>
                <span>+${c.commission.toFixed(2)} ৳ <span class="type">${c.type === 'first' ? 'First' : 'Recurring'}</span></span>
                <span style="font-size:11px;color:var(--text-muted);">${new Date(c.timestamp).toLocaleString()}</span>
            </div>
        `).join('');
    }
}

// ===== RENDER WITHDRAWAL HISTORY =====
function renderWithdrawalHistory(history) {
    if (!history || history.length === 0) {
        withdrawalHistoryList.innerHTML = '<div class="aff-empty">No withdrawal requests yet.</div>';
        return;
    }
    withdrawalHistoryList.innerHTML = history.map(w => {
        const statusColor = w.status === 'approved' ? 'var(--green)' : w.status === 'rejected' ? 'var(--neon-red)' : 'var(--gold)';
        return `
            <div class="aff-commission-item">
                <span><strong>${w.amount} ৳</strong></span>
                <span style="color:${statusColor};font-weight:700;text-transform:capitalize;">${w.status}</span>
                <span style="font-size:11px;color:var(--text-muted);">${new Date(w.createdAt).toLocaleString()}</span>
            </div>
        `;
    }).join('');
}

// ===== COMMISSION CHART (Chart.js) =====
let commissionChart = null;

function renderCommissionChart(data) {
    const ctx = document.getElementById('commissionChart');
    if (!ctx) return;
    const commissions = data.commissions || [];
    // Group by date (last 7 days)
    const today = new Date();
    const days = [];
    for (let i = 6; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        days.push(d.toLocaleDateString());
    }
    const amounts = days.map(day => {
        const total = commissions
            .filter(c => new Date(c.timestamp).toLocaleDateString() === day)
            .reduce((sum, c) => sum + c.commission, 0);
        return total;
    });

    if (commissionChart) {
        commissionChart.destroy();
    }
    commissionChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: days,
            datasets: [{
                label: 'Commission (৳)',
                data: amounts,
                backgroundColor: 'rgba(245,166,35,0.6)',
                borderColor: '#f5a623',
                borderWidth: 1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { labels: { color: '#7c8798' } }
            },
            scales: {
                y: { beginAtZero: true, ticks: { color: '#7c8798' } },
                x: { ticks: { color: '#7c8798' } }
            }
        }
    });
}

// ===== WITHDRAW =====
function openWithdrawModal() {
    const modal = document.getElementById('withdrawModal');
    modal.style.display = 'flex';
    const bal = affiliateData ? affiliateData.availableBalance : 0;
    document.getElementById('withdrawAvailableBalance').textContent = bal.toFixed(2) + ' ৳';
    document.getElementById('withdrawStatus').textContent = '';
    document.getElementById('withdrawAmount').value = '';
    document.getElementById('withdrawBankDetails').value = '';
}

function closeWithdrawModal() {
    document.getElementById('withdrawModal').style.display = 'none';
}

async function submitWithdrawRequest() {
    const amount = parseFloat(document.getElementById('withdrawAmount').value);
    const bankDetails = document.getElementById('withdrawBankDetails').value.trim();
    if (!amount || amount < 100) {
        document.getElementById('withdrawStatus').textContent = '❌ Minimum withdrawal is 100 ৳';
        return;
    }
    const statusEl = document.getElementById('withdrawStatus');
    statusEl.textContent = 'Submitting...';

    try {
        const token = await currentUser.getIdToken();
        const res = await fetch('/api/affiliate-withdraw-request', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + token
            },
            body: JSON.stringify({ amount, bankDetails })
        });
        const data = await res.json();
        if (data.success) {
            statusEl.textContent = '✅ Request submitted! Awaiting admin approval.';
            statusEl.style.color = 'var(--green)';
            setTimeout(() => {
                loadAffiliateData();
                loadWithdrawalHistory();
            }, 3000);
            closeWithdrawModal();
        } else {
            statusEl.textContent = '❌ ' + (data.error || 'Failed to submit');
            statusEl.style.color = 'var(--neon-red)';
        }
    } catch (e) {
        statusEl.textContent = '❌ Error: ' + e.message;
        statusEl.style.color = 'var(--neon-red)';
    }
}

// ===== COPY REFERRAL LINK =====
function copyReferralLink() {
    const input = referralLinkInput;
    input.select();
    try {
        document.execCommand('copy');
        showToast('Referral link copied!', 'success');
    } catch (e) {
        showToast('Failed to copy', 'error');
    }
}

function switchTab(tabId) {
    document.querySelectorAll('.aff-tab').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.aff-sidebar li').forEach(el => el.classList.remove('active'));
    document.getElementById('tab-' + tabId).classList.add('active');
    document.querySelector(`.aff-sidebar li[data-tab="${tabId}"]`).classList.add('active');
    if (tabId === 'withdrawals') {
        loadWithdrawalHistory();
    }
}

function showToast(msg, type = 'info') {
    const toast = document.getElementById('sbToast') || (() => {
        const t = document.createElement('div');
        t.id = 'sbToast';
        t.className = 'toast';
        document.body.appendChild(t);
        return t;
    })();
    toast.textContent = msg;
    toast.className = `toast show ${type}`;
    clearTimeout(toast._hide);
    toast._hide = setTimeout(() => toast.classList.remove('show'), 3500);
}
