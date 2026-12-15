// ============================================================
//  public/js/affiliate-dashboard.js
//  Affiliate dashboard — stats, promo codes, tier, QR, withdraw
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

// Tier thresholds (totalEarnings based)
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
                ensurePrimaryPromoCode();
                subscribePromoCodes();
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
        if (el) el.style.display = (v === id) ? 'block' : 'none';
    });
}

// ===== ENSURE PRIMARY PROMO CODE =====
// For older affiliates (before promo codes existed), create the primary doc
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
        // Ensure active if affiliate is active
        if (snap.exists && snap.data().active === false && currentAffiliate.status === 'active') {
            await ref.update({ active: true });
        }
    } catch (e) {
        console.warn('ensurePrimaryPromoCode:', e.message);
    }
}

// ===== SUBSCRIBE PROMO CODES =====
function subscribePromoCodes() {
    if (promoUnsubscribe) promoUnsubscribe();

    promoUnsubscribe = db.collection('promoCodes')
        .where('affiliateUid', '==', currentUser.uid)
        .onSnapshot(snap => {
            allPromoCodes = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            // Sort: primary first, then by signups desc, then newest
            allPromoCodes.sort((a, b) => {
                if (a.isPrimary && !b.isPrimary) return -1;
                if (!a.isPrimary && b.isPrimary) return 1;
                return (b.signups || 0) - (a.signups || 0) ||
                       (b.createdAt || 0) - (a.createdAt || 0);
            });
            renderPromoCodes();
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
    document.getElementById('tierBadge').style.borderColor = tier.current.color + '55';
    document.getElementById('tierBadge').style.background = tier.current.color + '18';
    document.getElementById('tierBadge').style.color = tier.current.color;

    if (tier.next) {
        const remaining = tier.next.min - (a.totalEarnings || 0);
        document.getElementById('tierProgressText').textContent = `${fmt(remaining)} ৳ to ${tier.next.name}`;
        document.getElementById('tierProgressFill').style.width = tier.progress + '%';
    } else {
        document.getElementById('tierProgressText').textContent = 'Top tier reached 🎉';
        document.getElementById('tierProgressFill').style.width = '100%';
    }

    // Primary referral link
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

    renderCommissionHistory(commissions);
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

    if (sorted.length > 50) {
        el.innerHTML += `<div class="hostNote" style="text-align:center;margin-top:10px;">Showing latest 50 of ${sorted.length} commissions</div>`;
    }
}

// ===== RENDER PROMO CODES =====
function renderPromoCodes() {
    const el = document.getElementById('promoCodeList');
    const countEl = document.getElementById('promoCount');
    if (countEl) countEl.textContent = `(${allPromoCodes.length} / ${MAX_PROMO_CODES})`;

    if (!allPromoCodes.length) {
        el.innerHTML = '<div class="emptyNote">Loading codes…</div>';
        return;
    }

    // Group commissions by promoCode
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
                    <button class="aff-copy-btn small" onclick="shareWhatsAppUrl('${link}', '${code}')" title="Share on WhatsApp">
                        <i class="fa-brands fa-whatsapp"></i>
                    </button>
                    <button class="aff-copy-btn small" onclick="shareTelegramUrl('${link}', '${code}')" title="Share on Telegram">
                        <i class="fa-brands fa-telegram"></i>
                    </button>
                    ${!isPrimary ? `
                        <button class="aff-copy-btn small danger" onclick="deletePromoCode('${code}')" title="Delete code">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    ` : ''}
                </div>
            </div>
        `;
    }).join('');
}

// ===== SHARE ACTIONS =====
function copyText(text) {
    if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text)
            .then(() => showToast('Copied!', 'success'))
            .catch(() => { fallbackCopy(text); });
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
    try {
        document.execCommand('copy');
        showToast('Copied!', 'success');
    } catch (e) {
        showToast('Copy manually', 'error');
    }
    document.body.removeChild(ta);
}

function copyRefLink(inputId) {
    const input = document.getElementById(inputId);
    if (input) {
        input.select();
        copyText(input.value);
    }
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
    const codeInput = document.getElementById('promoCodeInput');
    const labelInput = document.getElementById('promoLabelInput');

    const code = codeInput.value.trim().toUpperCase();
    const label = labelInput.value.trim();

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
            body: JSON.stringify({
                action: 'createPromoCode',
                code,
                label: label || code
            })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Could not create code');

        closeModal('promoModal');
        showToast(`Code ${code} created!`, 'success');
        // Realtime snapshot will update the list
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
    } catch (e) {
        showToast(e.message || 'Withdrawal failed', 'error');
        btn.disabled = false;
        btn.innerHTML = 'Submit request';
    }
}

// ===== WITHDRAWAL HISTORY =====
function openHistoryModal() {
    openModal('historyModal');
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
        }, err => {
            console.warn('Withdrawal history error:', err);
            document.getElementById('withdrawHistoryList').innerHTML = '<div class="emptyNote">Could not load history</div>';
        });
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

console.log('💸 Affiliate dashboard loaded');
