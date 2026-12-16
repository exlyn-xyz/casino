// ============================================================
//  public/js/affiliate-dashboard.js
//  Full affiliate dashboard — codes, earnings, referrals, withdraw, marketing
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
let myPromoCodes = [];
let myReferrals = [];
let withdrawHistory = [];

let affiliateUnsub = null;
let promoCodesUnsub = null;
let referralsUnsub = null;
let withdrawHistoryUnsub = null;

let pendingConfirmAction = null;
let activeTab = 'codes';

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

function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function showView(id) {
    ['loadingState', 'errorState', 'notAffiliate', 'pendingState', 'rejectedState', 'activeState'].forEach(v => {
        const el = document.getElementById(v);
        if (el) el.style.display = (v === id) ? 'block' : 'none';
    });
}

function showError(msg) {
    document.getElementById('errorMessage').textContent = msg;
    showView('errorState');
}

// ===== AUTH =====
firebase.auth().onAuthStateChanged(async user => {
    currentUser = user;
    if (!user) {
        location.href = '/';
        return;
    }

    try {
        const userDoc = await db.collection('users').doc(user.uid).get();
        currentUserProfile = userDoc.exists ? userDoc.data() : null;

        document.getElementById('whoName').textContent = currentUserProfile?.name || 'Player';
        document.getElementById('whoAv').innerHTML = currentUserProfile?.avatar || '<i class="fa-solid fa-user"></i>';

        subscribeAffiliate();
    } catch (e) {
        console.error('Auth setup failed:', e);
        showError('Could not load your profile. Please try again.');
    }
});

// ===== AFFILIATE SUBSCRIPTION =====
function subscribeAffiliate() {
    if (affiliateUnsub) affiliateUnsub();

    affiliateUnsub = db.collection('affiliates').doc(currentUser.uid)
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
                subscribePromoCodes();
                subscribeReferrals();
            } else {
                showView('notAffiliate');
            }
        }, err => {
            console.error('Affiliate snapshot error:', err);
            showError('Could not load your affiliate account. ' + (err.message || ''));
        });
}

// ===== PROMO CODES SUBSCRIPTION =====
function subscribePromoCodes() {
    if (promoCodesUnsub) promoCodesUnsub();

    promoCodesUnsub = db.collection('promoCodes')
        .where('ownerUid', '==', currentUser.uid)
        .onSnapshot(snap => {
            myPromoCodes = snap.docs.map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            renderPromoCodes();
            updateMarketingTemplates();
        }, err => {
            console.error('Promo codes listener error:', err);
            document.getElementById('promoCodesList').innerHTML =
                '<div class="emptyNote">Could not load promo codes.</div>';
        });
}

// ===== REFERRALS SUBSCRIPTION =====
function subscribeReferrals() {
    if (referralsUnsub) referralsUnsub();

    // Query by referredBy field (which stores the affiliate UID)
    referralsUnsub = db.collection('users')
        .where('referredBy', '==', currentUser.uid)
        .onSnapshot(snap => {
            myReferrals = snap.docs.map(d => ({ uid: d.id, ...d.data() }))
                .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            renderReferrals();
        }, err => {
            console.warn('Referrals listener:', err);
            myReferrals = [];
            renderReferrals();
        });
}

// ===== RENDER ACTIVE DASHBOARD =====
function renderActiveDashboard() {
    const a = currentAffiliate;

    document.getElementById('heroGreeting').textContent = `Welcome back, ${a.name || currentUserProfile?.name || 'Affiliate'}`;
    document.getElementById('heroJoined').textContent = a.createdAt ? new Date(a.createdAt).toLocaleDateString() : '—';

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

    renderCommissions(commissions);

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

    // Marketing kit uses the primary code
    updateMarketingTemplates();
}

// ===== RENDER PROMO CODES =====
function renderPromoCodes() {
    const el = document.getElementById('promoCodesList');
    if (!el) return;

    if (!myPromoCodes.length) {
        el.innerHTML = '<div class="emptyNote">You have no promo codes yet. Click "New code" to create one.</div>';
        return;
    }

    el.innerHTML = myPromoCodes.map(c => {
        const link = `${SITE_URL}/?ref=${c.code}`;
        const isBase = currentAffiliate?.referralCode === c.code;
        const totalCommission = c.totalCommission || 0;
        const signups = c.signups || 0;
        const deposits = c.deposits || 0;
        const clicks = c.clicks || 0;

        return `
            <div class="promo-card ${!c.active ? 'is-inactive' : ''}" data-code="${escapeHtml(c.code)}">
                <div class="pc-head">
                    <div class="pc-code-row">
                        <div class="pc-code">${escapeHtml(c.code)}</div>
                        ${isBase ? '<span class="pc-badge pc-badge-primary">DEFAULT</span>' : ''}
                        ${!c.active ? '<span class="pc-badge pc-badge-off">DISABLED</span>' : ''}
                    </div>
                    <div class="pc-label">${escapeHtml(c.label || 'Promo code')}</div>
                </div>

                <div class="pc-link-row">
                    <input type="text" class="pc-link-input" value="${escapeHtml(link)}" readonly onclick="this.select()" />
                    <button class="pc-icon-btn" onclick="copyCodeLink('${escapeHtml(c.code)}')" title="Copy link">
                        <i class="fa-solid fa-copy"></i>
                    </button>
                    <button class="pc-icon-btn" onclick="shareCode('${escapeHtml(c.code)}')" title="Share">
                        <i class="fa-solid fa-share-nodes"></i>
                    </button>
                    <button class="pc-icon-btn" onclick="openQRModal('${escapeHtml(c.code)}')" title="Show QR">
                        <i class="fa-solid fa-qrcode"></i>
                    </button>
                </div>

                <div class="pc-stats">
                    <div class="pc-stat">
                        <div class="n">${signups}</div>
                        <div class="l">Signups</div>
                    </div>
                    <div class="pc-stat">
                        <div class="n">${deposits}</div>
                        <div class="l">Deposits</div>
                    </div>
                    <div class="pc-stat">
                        <div class="n" style="color:var(--green);">${fmt(totalCommission)} ৳</div>
                        <div class="l">Earned</div>
                    </div>
                    <div class="pc-stat">
                        <div class="n">${clicks}</div>
                        <div class="l">Clicks</div>
                    </div>
                </div>

                <div class="pc-actions">
                    <button class="pc-action-btn" onclick="toggleCodeActive('${escapeHtml(c.code)}', ${c.active !== false})">
                        <i class="fa-solid fa-${c.active !== false ? 'pause' : 'play'}"></i>
                        ${c.active !== false ? 'Disable' : 'Enable'}
                    </button>
                    <button class="pc-action-btn" onclick="viewCodeDetails('${escapeHtml(c.code)}')">
                        <i class="fa-solid fa-eye"></i> Details
                    </button>
                    <button class="pc-action-btn danger" onclick="deleteCode('${escapeHtml(c.code)}')">
                        <i class="fa-solid fa-trash"></i> Delete
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

// ===== RENDER COMMISSIONS =====
function renderCommissions(commissions) {
    const el = document.getElementById('commissionList');
    if (!commissions || !commissions.length) {
        el.innerHTML = '<div class="emptyNote">No commissions yet. Share your promo codes to start earning.</div>';
        return;
    }

    const sorted = [...commissions].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    const visible = sorted.slice(0, 100);

    el.innerHTML = visible.map(c => {
        const typeLabel = c.type === 'first' ? 'First deposit' : 'Recurring';
        const typeClass = c.type === 'first' ? 'first' : 'recurring';
        const code = c.code || '';
        return `
            <div class="aff-comm-row">
                <div class="aff-comm-left">
                    <div class="aff-comm-type ${typeClass}">${typeLabel}</div>
                    <div class="aff-comm-meta">
                        Deposit ${fmt(c.depositAmount)} ৳
                        ${code ? ` · via <b style="color:var(--gold);">${escapeHtml(code)}</b>` : ''}
                        · ${timeAgo(c.timestamp)}
                    </div>
                </div>
                <div class="aff-comm-right">
                    <div class="aff-comm-amount">+${fmt(c.commission)} ৳</div>
                </div>
            </div>
        `;
    }).join('');

    if (sorted.length > 100) {
        el.innerHTML += `<div class="hostNote" style="text-align:center;margin-top:10px;">Showing latest 100 of ${sorted.length} commissions</div>`;
    }
}

// ===== RENDER REFERRALS =====
function renderReferrals() {
    const el = document.getElementById('referralsList');
    if (!el) return;

    if (!myReferrals.length) {
        el.innerHTML = '<div class="emptyNote">No referrals yet. Share your code to invite friends.</div>';
        return;
    }

    el.innerHTML = myReferrals.map(r => {
        const name = r.name || 'Player';
        const initial = name.charAt(0).toUpperCase();
        const joined = r.createdAt ? timeAgo(r.createdAt) : '—';
        const code = r.referredByCode || '—';
        const verified = r.emailVerified ? '✓' : '○';

        return `
            <div class="aff-ref-row">
                <div class="aff-ref-avatar">${initial}</div>
                <div class="aff-ref-info">
                    <div class="aff-ref-name">${escapeHtml(name)}</div>
                    <div class="aff-ref-meta">Joined ${joined} · via <b style="color:var(--gold);">${escapeHtml(code)}</b></div>
                </div>
                <div class="aff-ref-status" title="Email verified">
                    ${verified}
                </div>
            </div>
        `;
    }).join('');
}

// ===== MARKETING TEMPLATES =====
function updateMarketingTemplates() {
    const primaryCode = currentAffiliate?.referralCode || (myPromoCodes[0]?.code) || 'YOURCODE';
    const link = `${SITE_URL}/?ref=${primaryCode}`;

    document.getElementById('tplWhatsapp').textContent =
        `🎰 Join BD win777 — play the daily lottery and win big!\n\nSign up with my code ${primaryCode} or click here: ${link}\n\n✅ Fast deposits via Bkash/Nagad\n✅ Provably fair draws\n✅ Instant lottery wins`;

    document.getElementById('tplFacebook').textContent =
        `🎰 Big wins are happening every day on BD win777!\n\nJoin the lottery, pick your lucky number, and win the prize pool.\n\nSign up here: ${link}\nUse my code: ${primaryCode}`;

    document.getElementById('tplSms').textContent =
        `Win big on BD win777! Sign up with code ${primaryCode}: ${link}`;
}

function copyTemplate(elId) {
    const el = document.getElementById(elId);
    if (!el) return;
    const text = el.textContent;
    if (navigator.clipboard) {
        navigator.clipboard.writeText(text).then(() => showToast('Copied!', 'success'))
            .catch(() => showToast('Could not copy', 'error'));
    } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); showToast('Copied!', 'success'); } catch (e) { showToast('Could not copy', 'error'); }
        document.body.removeChild(ta);
    }
}

// ===== COPY / SHARE CODE =====
function copyCodeLink(code) {
    const link = `${SITE_URL}/?ref=${code}`;
    if (navigator.clipboard) {
        navigator.clipboard.writeText(link)
            .then(() => showToast(`Link copied — ${code}`, 'success'))
            .catch(() => fallbackCopy(link));
    } else {
        fallbackCopy(link);
    }
}

function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showToast('Link copied!', 'success'); } catch (e) { showToast('Could not copy', 'error'); }
    document.body.removeChild(ta);
}

function shareCode(code) {
    const link = `${SITE_URL}/?ref=${code}`;
    const text = `Join me on BD win777 — use my code ${code}!`;
    if (navigator.share) {
        navigator.share({ title: 'BD win777', text, url: link }).catch(() => {});
    } else {
        copyCodeLink(code);
    }
}

// ===== QR MODAL (inline, doesn't require a separate modal in HTML) =====
function openQRModal(code) {
    const link = `${SITE_URL}/?ref=${code}`;
    const existing = document.getElementById('qrModal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'qrModal';
    modal.className = 'modalOverlay show';
    modal.innerHTML = `
        <div class="modalBox" style="max-width:400px;text-align:center;">
            <h3>QR for ${escapeHtml(code)}</h3>
            <div id="qrContainer" style="display:inline-flex;align-items:center;justify-content:center;padding:14px;background:#fff;border-radius:12px;margin:14px auto;"></div>
            <div class="hostNote" style="word-break:break-all;">${escapeHtml(link)}</div>
            <button class="closeModal" onclick="document.getElementById('qrModal').remove()">Close</button>
        </div>
    `;
    document.body.appendChild(modal);

    // Generate QR
    try {
        new QRCode(document.getElementById('qrContainer'), {
            text: link, width: 220, height: 220,
            colorDark: '#000000', colorLight: '#ffffff',
            correctLevel: QRCode.CorrectLevel.M
        });
    } catch (e) {
        document.getElementById('qrContainer').innerHTML = '<div style="color:#666;font-size:12px;">QR unavailable</div>';
    }

    modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
}

// ===== CREATE CODE =====
function openNewCodeModal() {
    document.getElementById('newCodeValue').value = '';
    document.getElementById('newCodeLabel').value = '';
    document.getElementById('newCodeStatus').textContent = '';
    document.getElementById('newCodeSubmitBtn').disabled = false;
    document.getElementById('newCodeSubmitBtn').textContent = 'Create code';
    openModal('newCodeModal');
}

let codeCheckTimer = null;
function checkNewCode(value) {
    const el = document.getElementById('newCodeStatus');
    const upper = value.toUpperCase();
    if (!upper) {
        el.textContent = '';
        return;
    }
    if (upper.length < 3) {
        el.textContent = 'Min 3 characters';
        el.style.color = 'var(--text-muted)';
        return;
    }
    if (!/^[A-Z0-9_-]+$/.test(upper)) {
        el.textContent = 'Only letters and numbers';
        el.style.color = 'var(--red)';
        return;
    }

    clearTimeout(codeCheckTimer);
    el.textContent = 'Checking…';
    el.style.color = 'var(--text-muted)';

    codeCheckTimer = setTimeout(async () => {
        try {
            const snap = await db.collection('promoCodes').doc(upper).get();
            if (snap.exists) {
                el.textContent = '✗ Already taken';
                el.style.color = 'var(--red)';
            } else {
                el.textContent = '✓ Available';
                el.style.color = 'var(--green)';
            }
        } catch (e) {
            el.textContent = '';
        }
    }, 400);
}

async function submitNewCode() {
    const code = document.getElementById('newCodeValue').value.trim().toUpperCase();
    const label = document.getElementById('newCodeLabel').value.trim();

    if (!code || code.length < 3) {
        showToast('Enter a code (3+ chars)', 'error');
        return;
    }
    if (!/^[A-Z0-9_-]+$/.test(code)) {
        showToast('Only A-Z, 0-9, _, - allowed', 'error');
        return;
    }

    const btn = document.getElementById('newCodeSubmitBtn');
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
        if (!res.ok || !data.success) throw new Error(data.error || 'Failed to create code');

        closeModal('newCodeModal');
        showToast(`Code "${code}" created!`, 'success');
        // Subscription will refresh the list automatically
    } catch (e) {
        showToast(e.message || 'Could not create code', 'error');
        btn.disabled = false;
        btn.textContent = 'Create code';
    }
}

// ===== DELETE CODE =====
function deleteCode(code) {
    pendingConfirmAction = async () => {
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
            return true;
        } catch (e) {
            showToast(e.message || 'Delete failed', 'error');
            return false;
        }
    };
    document.getElementById('confirmTitle').textContent = `Delete "${code}"?`;
    document.getElementById('confirmMessage').textContent =
        'This code will stop working immediately. Existing referrals from this code will remain attributed to you, but new signups cannot use it. This cannot be undone.';
    openModal('confirmModal');
}

async function confirmAction() {
    if (!pendingConfirmAction) return;
    const btn = document.getElementById('confirmOkBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Working…';
    const ok = await pendingConfirmAction();
    btn.disabled = false;
    btn.textContent = 'Confirm';
    if (ok) closeModal('confirmModal');
    pendingConfirmAction = null;
}

// ===== TOGGLE CODE ACTIVE =====
async function toggleCodeActive(code, currentlyActive) {
    try {
        const idToken = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + idToken },
            body: JSON.stringify({ action: 'updateCode', code, active: !currentlyActive })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Failed');
        showToast(`Code ${currentlyActive ? 'disabled' : 'enabled'}`, 'success');
    } catch (e) {
        showToast(e.message || 'Could not update code', 'error');
    }
}

// ===== CODE DETAILS =====
async function viewCodeDetails(code) {
    try {
        const idToken = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + idToken },
            body: JSON.stringify({ action: 'getCodeStats', code })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Failed');

        const c = data.code;
        const referred = data.referred || [];

        const existing = document.getElementById('codeDetailsModal');
        if (existing) existing.remove();

        const modal = document.createElement('div');
        modal.id = 'codeDetailsModal';
        modal.className = 'modalOverlay show';
        modal.innerHTML = `
            <div class="modalBox" style="max-width:520px;">
                <h3>Details: ${escapeHtml(code)}</h3>
                <div class="statRow"><span>Label</span><strong>${escapeHtml(c.label || '—')}</strong></div>
                <div class="statRow"><span>Status</span><strong style="color:${c.active !== false ? 'var(--green)' : 'var(--red)'};">${c.active !== false ? 'Active' : 'Disabled'}</strong></div>
                <div class="statRow"><span>Created</span><strong>${formatDate(c.createdAt)}</strong></div>
                <div class="statRow"><span>Signups</span><strong>${c.signups || 0}</strong></div>
                <div class="statRow"><span>Deposits</span><strong>${c.deposits || 0}</strong></div>
                <div class="statRow"><span>Total commission</span><strong style="color:var(--green);">${fmt(c.totalCommission)} ৳</strong></div>
                <div class="statRow"><span>Clicks</span><strong>${c.clicks || 0}</strong></div>

                <h4 style="margin-top:16px;font-size:13px;color:var(--gold);">Referred users (${referred.length})</h4>
                <div style="max-height:180px;overflow-y:auto;margin-top:8px;">
                    ${referred.length
                        ? referred.map(r => `
                            <div class="aff-ref-row" style="margin-bottom:4px;">
                                <div class="aff-ref-avatar" style="width:28px;height:28px;font-size:12px;">${(r.name || 'P').charAt(0).toUpperCase()}</div>
                                <div class="aff-ref-info">
                                    <div class="aff-ref-name" style="font-size:13px;">${escapeHtml(r.name || 'Player')}</div>
                                    <div class="aff-ref-meta">Joined ${r.joined ? new Date(r.joined).toLocaleDateString() : '—'}</div>
                                </div>
                            </div>
                        `).join('')
                        : '<div class="emptyNote">No signups with this code yet.</div>'
                    }
                </div>

                <button class="closeModal" onclick="document.getElementById('codeDetailsModal').remove()">Close</button>
            </div>
        `;
        document.body.appendChild(modal);
        modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
    } catch (e) {
        showToast(e.message || 'Could not load code details', 'error');
    }
}

// ===== TABS =====
function switchAffTab(tab) {
    activeTab = tab;
    document.querySelectorAll('.aff-tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.aff-tab-pane').forEach(p => p.classList.remove('active'));

    const map = {
        codes: 'affTabCodes',
        earnings: 'affTabEarnings',
        referrals: 'affTabReferrals',
        withdraw: 'affTabWithdraw',
        marketing: 'affTabMarketing'
    };
    const el = document.getElementById(map[tab]);
    if (el) el.classList.add('active');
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
        <div class="statRow"><span>Payment method</span><strong>${escapeHtml(a.paymentMethod || '—')}</strong></div>
    `;

    document.getElementById('withdrawAmount').value = a.availableBalance;
    document.getElementById('withdrawAmount').max = a.availableBalance;
    document.getElementById('withdrawBank').value = `${a.paymentMethod || ''} ${a.paymentNumber || ''}`.trim();

    const btn = document.getElementById('withdrawSubmitBtn');
    btn.disabled = false;
    btn.textContent = 'Submit request';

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
        btn.textContent = 'Submit request';
    }
}

// ===== WITHDRAW HISTORY =====
function openHistoryModal() {
    openModal('historyModal');
    if (withdrawHistoryUnsub) return;

    withdrawHistoryUnsub = db.collection('affiliateWithdrawals')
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
                            <div class="aff-withdraw-meta">${escapeHtml(d.bankDetails || '—')}</div>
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
            const list = document.getElementById('withdrawHistoryList');
            if (list) list.innerHTML = '<div class="emptyNote">Could not load history.</div>';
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
    userDiv.innerHTML = escapeHtml(msg) + `<span class="time">${new Date().toLocaleTimeString()}</span>`;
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
        botDiv.innerHTML = escapeHtml(data.reply || 'Sorry, I could not process that.') + `<span class="time">${new Date().toLocaleTimeString()}</span>`;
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

console.log('💸 Affiliate dashboard loaded');
