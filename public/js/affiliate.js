// ============================================================
// affiliate.js – Affiliate Dashboard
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

// ===== AUTH =====
firebase.auth().onAuthStateChanged(async (user) => {
    if (!user) {
        window.location.href = '/';
        return;
    }
    currentUser = user;
    // Get user profile
    const userSnap = await db.collection('users').doc(user.uid).get();
    if (!userSnap.exists) {
        window.location.href = '/';
        return;
    }
    const userData = userSnap.data();
    document.getElementById('affName').textContent = userData.name || user.email;
    document.getElementById('affAv').textContent = userData.avatar || '👤';

    // Check if affiliate and approved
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

    // Build referral link
    const baseUrl = window.location.origin;
    const code = affData.referralCode || '';
    if (code) {
        referralLinkInput.value = `${baseUrl}/?ref=${code}`;
        trackingLinkExample.textContent = `${baseUrl}/L?tag=d_${code}_m_129069c_&site=5023461&ad=129069&r=registration`;
    }

    // Load affiliate stats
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
    } catch (e) {
        showToast('Error loading affiliate data: ' + e.message, 'error');
        if (e.message.includes('not active')) {
            window.location.href = '/affiliate-register';
        }
    }
}

// ===== RENDER DASHBOARD =====
function renderDashboard(data) {
    // Stats
    statsEls.totalEarnings.textContent = (data.totalEarnings || 0).toFixed(2) + ' ৳';
    statsEls.availableBalance.textContent = (data.availableBalance || 0).toFixed(2) + ' ৳';
    statsEls.totalReferrals.textContent = data.referredUsers ? data.referredUsers.length : 0;
    const active = data.referredUsers ? data.referredUsers.filter(u => u.depositCount && u.depositCount > 0) : [];
    statsEls.activeReferrals.textContent = active.length;

    // Recent Commissions (last 5)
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

    // Referrals list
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

    // Full history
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

// ===== WITHDRAW =====
function openWithdrawModal() {
    const modal = document.getElementById('withdrawModal');
    modal.style.display = 'flex';
    // Display available balance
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
            // Refresh affiliate data after a delay
            setTimeout(loadAffiliateData, 3000);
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

// ===== TAB SWITCHING =====
function switchTab(tabId) {
    document.querySelectorAll('.aff-tab').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.aff-sidebar li').forEach(el => el.classList.remove('active'));
    document.getElementById('tab-' + tabId).classList.add('active');
    document.querySelector(`.aff-sidebar li[data-tab="${tabId}"]`).classList.add('active');
}

// ===== TOAST =====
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
