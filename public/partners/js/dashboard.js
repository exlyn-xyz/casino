// ============================================================
//  public/partners/js/dashboard.js — Partner dashboard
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

let currentUser = null;
let affiliate = null;
let affiliateUnsub = null;

function fmt(n) { return Number(n || 0).toFixed(2); }

function showToast(msg, type = 'info') {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast show ' + type;
    clearTimeout(el._hide);
    el._hide = setTimeout(() => el.classList.remove('show'), 3500);
}

function maskId(id) {
    if (!id) return '—';
    return id.slice(0, 3) + '***' + id.slice(-3);
}

function timeAgo(ts) {
    if (!ts) return '—';
    const diff = Date.now() - ts;
    if (diff < 60000) return 'just now';
    if (diff < 3600000) return Math.floor(diff / 60000) + 'm ago';
    if (diff < 86400000) return Math.floor(diff / 3600000) + 'h ago';
    return Math.floor(diff / 86400000) + 'd ago';
}

function showView(id) {
    ['loading', 'notAffiliate', 'pendingBanner', 'dashboard'].forEach(x =>
        document.getElementById(x).style.display = 'none'
    );
    document.getElementById(id).style.display = 'block';
}

async function doLogout() {
    await firebase.auth().signOut();
    window.location.href = '/login';
}

// ===== AUTH =====
firebase.auth().onAuthStateChanged(async (user) => {
    currentUser = user;
    if (!user) { window.location.href = '/login'; return; }

    document.getElementById('whoName').textContent = 'Partner';

    if (affiliateUnsub) { try { affiliateUnsub(); } catch (e) {} }

    affiliateUnsub = db.collection('affiliates').doc(user.uid).onSnapshot(async snap => {
        if (!snap.exists) {
            // No affiliate doc — is this a player account?
            try {
                const userDoc = await db.collection('users').doc(user.uid).get();
                if (userDoc.exists) {
                    showToast('This is a player account. Redirecting to main site…', 'error');
                    setTimeout(() => { window.location.href = 'https://example.com/en'; }, 800);
                    return;
                }
            } catch (e) { /* fall through */ }
            showView('notAffiliate');
            return;
        }

        affiliate = snap.data();
        document.getElementById('whoName').textContent = affiliate.name || 'Partner';

        if (affiliate.status === 'pending') {
            showView('pendingBanner');
            return;
        }
        if (affiliate.status === 'rejected') {
            showView('pendingBanner');
            document.getElementById('pendingBanner').innerHTML = `
                <div style="font-size:48px;margin-bottom:10px;">❌</div>
                <h3 style="margin:0 0 8px;">Application rejected</h3>
                <p style="color:var(--text-muted);margin:0 0 16px;">
                    ${affiliate.rejectionReason || 'Your application was not approved.'}
                </p>
                <button class="betBtn cancel" style="max-width:240px;margin:0 auto;" onclick="doLogout()">Back to login</button>
            `;
            return;
        }

        showView('dashboard');
        renderDashboard();
    });
});

function renderDashboard() {
    if (!affiliate) return;

    document.getElementById('heroName').textContent = affiliate.name || 'Partner';
    const referredCount = (affiliate.referredUsers || []).length;
    document.getElementById('statReferred').textContent = referredCount;
    document.getElementById('statTotalEarned').textContent = fmt(affiliate.totalEarnings) + ' ৳';
    document.getElementById('statAvailable').textContent = fmt(affiliate.availableBalance) + ' ৳';
    document.getElementById('statPaidOut').textContent = fmt(affiliate.paidOut) + ' ৳';

    // Referral link — points to the MAIN site's register page with ref param
    const mainOrigin = window.location.hostname.startsWith('partners.')
        ? 'https://' + window.location.hostname.replace(/^partners\./, '')
        : window.location.origin;
    const refLink = `${mainOrigin}/register?ref=${affiliate.referralCode}`;
    document.getElementById('referralLink').value = refLink;
    document.getElementById('referralCode').textContent = affiliate.referralCode || '—';

    // QR code via free API
    const qrImg = document.getElementById('qrImage');
    const qrLoading = document.getElementById('qrLoading');
    if (affiliate.referralCode) {
        const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(refLink)}`;
        qrImg.src = qrUrl;
        qrImg.onload = () => { qrImg.style.display = 'block'; qrLoading.style.display = 'none'; };
        qrImg.onerror = () => { qrLoading.textContent = 'Could not generate QR'; };
    }

    renderCommissionHistory();
    renderWithdrawalHistory();
    renderReferredUsers();
}

function renderCommissionHistory() {
    const el = document.getElementById('commissionList');
    const list = (affiliate.commissions || []).slice().reverse();
    if (!list.length) {
        el.innerHTML = '<div class="emptyNote">No commissions yet. Start sharing your link!</div>';
        return;
    }
    el.innerHTML = list.slice(0, 50).map(c => `
        <div class="commission-row">
            <div class="cr-left">
                <div class="cr-amount" style="color:var(--green);">+${fmt(c.commission)} ৳</div>
                <div class="cr-meta">
                    ${c.type === 'first' ? '🎉 First deposit' : '🔁 Recurring deposit'}
                    · from a ${fmt(c.depositAmount)} ৳ deposit
                </div>
            </div>
            <div class="cr-right">
                <div class="cr-time">${timeAgo(c.timestamp)}</div>
            </div>
        </div>
    `).join('');
}

function renderWithdrawalHistory() {
    const el = document.getElementById('withdrawalList');
    const list = (affiliate.withdrawals || []).slice().reverse();
    if (!list.length) {
        el.innerHTML = '<div class="emptyNote">No withdrawals yet.</div>';
        return;
    }
    const statusColors = {
        pending: 'var(--gold)',
        approved: 'var(--green)',
        rejected: 'var(--red)'
    };
    el.innerHTML = list.slice(0, 50).map(w => `
        <div class="commission-row">
            <div class="cr-left">
                <div class="cr-amount">${fmt(w.amount)} ৳</div>
                <div class="cr-meta">${w.method || 'bkash'} · ${w.accountNumber || '—'}</div>
            </div>
            <div class="cr-right">
                <span class="status-pill" style="background:${statusColors[w.status] || 'var(--text-muted)'};color:#fff;">
                    ${w.status}
                </span>
                <div class="cr-time">${timeAgo(w.createdAt)}</div>
            </div>
        </div>
    `).join('');
}

function renderReferredUsers() {
    const el = document.getElementById('referredList');
    const uids = affiliate.referredUsers || [];
    if (!uids.length) {
        el.innerHTML = '<div class="emptyNote">No referred users yet. Share your link to start!</div>';
        return;
    }
    el.innerHTML = uids.map((uid, i) => `
        <div class="commission-row">
            <div class="cr-left">
                <div class="cr-amount" style="font-size:13px;">Referral #${i + 1}</div>
                <div class="cr-meta">Referred user</div>
            </div>
            <div class="cr-right">
                <div class="cr-time">${maskId(uid)}</div>
            </div>
        </div>
    `).join('');
}

function copyReferralLink() {
    const input = document.getElementById('referralLink');
    input.select();
    navigator.clipboard?.writeText(input.value)
        .then(() => showToast('Link copied!', 'success'))
        .catch(() => showToast('Copy manually', 'error'));
}

function copyReferralCode() {
    const code = affiliate?.referralCode || '';
    navigator.clipboard?.writeText(code)
        .then(() => showToast('Code copied!', 'success'))
        .catch(() => showToast('Copy manually', 'error'));
}

function shareVia(platform) {
    if (!affiliate) return;
    const mainOrigin = window.location.hostname.startsWith('partners.')
        ? 'https://' + window.location.hostname.replace(/^partners\./, '')
        : window.location.origin;
    const refLink = `${mainOrigin}/register?ref=${affiliate.referralCode}`;
    const text = '🎰 Join me on BD win777 — play lottery, win big!';
    const encodedText = encodeURIComponent(text + ' ' + refLink);
    const encodedLink = encodeURIComponent(refLink);

    let url = '';
    if (platform === 'whatsapp') url = `https://wa.me/?text=${encodedText}`;
    if (platform === 'telegram') url = `https://t.me/share/url?url=${encodedLink}&text=${encodeURIComponent(text)}`;
    if (platform === 'facebook') url = `https://www.facebook.com/sharer/sharer.php?u=${encodedLink}`;
    if (platform === 'twitter') url = `https://twitter.com/intent/tweet?url=${encodedLink}&text=${encodeURIComponent(text)}`;

    if (url) window.open(url, '_blank', 'noopener,noreferrer');
}

async function requestWithdrawal() {
    if (!currentUser || !affiliate) return;

    const amount = parseFloat(document.getElementById('withdrawAmount').value);
    const method = document.getElementById('withdrawMethod').value;
    const number = document.getElementById('withdrawNumber').value.trim();
    const name = document.getElementById('withdrawName').value.trim();

    if (!amount || amount < 100) { showToast('Minimum withdrawal is 100 ৳', 'error'); return; }
    if (amount > (affiliate.availableBalance || 0)) {
        showToast(`Insufficient balance (${fmt(affiliate.availableBalance)} ৳ available)`, 'error');
        return;
    }
    if (!number) { showToast('Enter your account number', 'error'); return; }
    if (!name) { showToast('Enter the account holder name', 'error'); return; }

    const btn = document.getElementById('withdrawBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Requesting…';

    try {
        const reqRef = await db.collection('affiliateWithdrawals').add({
            affiliateUid: currentUser.uid,
            affiliateName: affiliate.name || '',
            affiliateEmail: currentUser.email || '',
            amount,
            method,
            accountNumber: number,
            accountHolder: name,
            status: 'pending',
            createdAt: Date.now()
        });

        await db.runTransaction(async tx => {
            const affRef = db.collection('affiliates').doc(currentUser.uid);
            const affSnap = await tx.get(affRef);
            if (!affSnap.exists) throw new Error('Affiliate doc missing');

            const current = affSnap.data().availableBalance || 0;
            if (current < amount) throw new Error('Insufficient balance');

            const withdrawals = Array.isArray(affSnap.data().withdrawals)
                ? affSnap.data().withdrawals.slice()
                : [];
            withdrawals.push({
                id: reqRef.id,
                amount,
                method,
                accountNumber: number,
                status: 'pending',
                createdAt: Date.now()
            });

            tx.update(affRef, {
                availableBalance: current - amount,
                withdrawals,
                updatedAt: Date.now()
            });
        });

        await db.collection('auditLog').add({
            message: `Partner withdrawal request: ${affiliate.name} — ${fmt(amount)} ৳ via ${method}`,
            by: currentUser.email || 'partner',
            timestamp: Date.now()
        }).catch(() => {});

        document.getElementById('withdrawAmount').value = '';
        document.getElementById('withdrawNumber').value = '';
        document.getElementById('withdrawName').value = '';

        showToast('Withdrawal requested — admin will review shortly', 'success');
    } catch (e) {
        showToast(e.message || 'Withdrawal failed', 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Request withdrawal';
    }
}

async function loadAll() {
    showToast('Refreshing…', 'info');
    // Snapshot listener updates automatically
}

console.log('📊 Partner dashboard loaded');
