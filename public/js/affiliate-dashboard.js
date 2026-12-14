// ============================================================
//  public/js/affiliate-dashboard.js
//  Affiliate dashboard — stats, referral link, QR, withdraw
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
let affiliateUnsubscribe = null;
let withdrawHistoryUnsubscribe = null;
let qrInstance = null;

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

// ===== AUTH =====
firebase.auth().onAuthStateChanged(async user => {
    currentUser = user;
    if (!user) {
        location.href = '/';
        return;
    }

    const userDoc = await db.collection('users').doc(user.uid).get();
    currentUserProfile = userDoc.exists ? userDoc.data() : null;

    document.getElementById('whoName').textContent = currentUserProfile?.name || 'Player';
    document.getElementById('whoAv').innerHTML = currentUserProfile?.avatar || '<i class="fa-solid fa-user"></i>';

    subscribeAffiliate();
});

// ===== SUBSCRIBE AFFILIATE =====
function subscribeAffiliate() {
    if (affiliateUnsubscribe) affiliateUnsubscribe();

    affiliateUnsubscribe = db.collection('affiliates').doc(currentUser.uid)
        .onSnapshot(snap => {
            document.getElementById('loadingState').style.display = 'none';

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
            } else {
                showView('notAffiliate');
            }
        }, err => {
            console.error('Affiliate snapshot error:', err);
            showView('notAffiliate');
        });
}

function showView(id) {
    ['loadingState', 'notAffiliate', 'pendingState', 'rejectedState', 'activeState'].forEach(v => {
        const el = document.getElementById(v);
        if (el) el.style.display = (v === id) ? (v === 'loadingState' ? 'block' : 'block') : 'none';
    });
}

// ===== RENDER ACTIVE DASHBOARD =====
function renderActiveDashboard() {
    const a = currentAffiliate;

    // Hero
    document.getElementById('heroGreeting').textContent = `Welcome back, ${a.name || currentUserProfile?.name || 'Affiliate'}`;

    // Stats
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

    // Referral link
    const code = a.referralCode || '';
    const link = `${SITE_URL}/?ref=${code}`;
    document.getElementById('refCode').textContent = code || '—';
    document.getElementById('refUrl').value = link;

    // QR code
    renderQR(link);

    // Withdraw section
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

    // Commission history
    renderCommissionHistory(commissions);
}

function renderQR(text) {
    const container = document.getElementById('refQR');
    if (!container) return;
    container.innerHTML = '';
    try {
        qrInstance = new QRCode(container, {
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

function renderCommissionHistory(commissions) {
    const el = document.getElementById('commissionList');
    if (!commissions || !commissions.length) {
        el.innerHTML = '<div class="emptyNote">No commissions yet. Share your link to start earning.</div>';
        return;
    }

    const sorted = [...commissions].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    const visible = sorted.slice(0, 50);

    el.innerHTML = visible.map(c => {
        const typeLabel = c.type === 'first' ? 'First deposit' : 'Recurring';
        const typeClass = c.type === 'first' ? 'first' : 'recurring';
        return `
            <div class="aff-comm-row">
                <div class="aff-comm-left">
                    <div class="aff-comm-type ${typeClass}">${typeLabel}</div>
                    <div class="aff-comm-meta">
                        Deposit ${fmt(c.depositAmount)} ৳ · ${timeAgo(c.timestamp)}
                    </div>
                </div>
                <div class="aff-comm-right">
                    <div class="aff-comm-amount">+${fmt(c.commission)} ৳</div>
                </div>
            </div>
        `;
    }).join('');

    if (sorted.length > 50) {
        el.innerHTML += `<div class="hostNote" style="text-align:center;margin-top:10px;">Showing latest 50 of ${sorted.length} commissions</div>`;
    }
}

// ===== SHARE ACTIONS =====
function copyRefLink() {
    const input = document.getElementById('refUrl');
    input.select();
    try {
        document.execCommand('copy');
        showToast('Link copied!', 'success');
    } catch (e) {
        navigator.clipboard?.writeText(input.value).then(() => showToast('Link copied!', 'success')).catch(() => showToast('Copy manually', 'error'));
    }
}

function shareWhatsApp() {
    const link = document.getElementById('refUrl').value;
    const text = `🎰 Join me on BD win777! Play the daily lottery and win big.\n${link}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
}

function shareTelegram() {
    const link = document.getElementById('refUrl').value;
    const text = `🎰 Join me on BD win777! Play the daily lottery and win big.`;
    window.open(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`, '_blank');
}

function shareNative() {
    const link = document.getElementById('refUrl').value;
    if (navigator.share) {
        navigator.share({
            title: 'BD win777',
            text: 'Join me on BD win777 — win big with the daily lottery!',
            url: link
        }).catch(() => {});
    } else {
        copyRefLink();
    }
}

// ===== WITHDRAW =====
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
        // Real-time snapshot updates balance automatically
    } catch (e) {
        showToast(e.message || 'Withdrawal failed', 'error');
        btn.disabled = false;
        btn.innerHTML = 'Submit request';
    }
}

// ===== WITHDRAWAL HISTORY =====
function loadWithdrawalHistory() {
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

// Add a small "history" button next to withdraw
function initHistoryButton() {
    const withdrawBox = document.querySelector('.aff-withdraw-box');
    if (!withdrawBox) return;
    const historyBtn = document.createElement('button');
    historyBtn.className = 'aff-cta-btn secondary';
    historyBtn.innerHTML = '<i class="fa-solid fa-clock-rotate-left"></i> Withdrawal history';
    historyBtn.style.marginTop = '8px';
    historyBtn.onclick = () => {
        loadWithdrawalHistory();
        openModal('historyModal');
    };
    withdrawBox.appendChild(historyBtn);
}

// ===== CHAT (lightweight, same pattern as user.js) =====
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
        botDiv.innerHTML = 'Support is offline — please email support@bdwin777.site' + `<span class="time">${new Date().toLocaleTimeString()}</span>`;
        messages.appendChild(botDiv);
    }
    messages.scrollTop = messages.scrollHeight;
    btn.disabled = false;
}

document.getElementById('chatInput')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') sendChatMessage();
});

// ===== INIT =====
setTimeout(initHistoryButton, 800);

console.log('💸 Affiliate dashboard loaded');
