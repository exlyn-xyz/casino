// ============================================================
//  public/lottery/lottery.js — Lottery client
//  Server-side ticket purchase + scheduled draws via /api/lottery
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

// ===== STATE =====
let currentUser = null;
let currentProfile = null;
let allLotteries = [];
let myTickets = [];
let activeCategory = 'all';
let pendingPurchase = null;
let countdownTimer = null;
let maintenanceState = { enabled: false, message: '' };

// Drawn/cancelled lotteries remain visible for this long after resolution
const DRAWN_TTL = 5 * 60 * 1000;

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

// Normalise any timestamp-like value (number, string, Firestore Timestamp) to ms
function toMillis(v) {
    if (typeof v === 'number') return v;
    if (typeof v === 'string') return parseInt(v, 10) || 0;
    if (v && typeof v.toMillis === 'function') return v.toMillis();
    if (v && typeof v.seconds === 'number') return v.seconds * 1000 + (v.nanoseconds || 0) / 1e6;
    return 0;
}

function timeAgo(ts) {
    const ms = toMillis(ts);
    const diff = Date.now() - ms;
    if (!ms || diff < 60000) return 'just now';
    if (diff < 3600000) return Math.floor(diff / 60000) + 'm ago';
    if (diff < 86400000) return Math.floor(diff / 3600000) + 'h ago';
    return Math.floor(diff / 86400000) + 'd ago';
}

function formatCountdown(targetTs) {
    const ms = toMillis(targetTs);
    if (!ms) return '—';
    const diff = ms - Date.now();
    if (diff <= 0) return 'drawing…';
    const s = Math.floor(diff / 1000);
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (d > 0) return `${d}d ${h}h ${m}m`;
    if (h > 0) return `${h}h ${m}m ${sec}s`;
    if (m > 0) return `${m}m ${sec}s`;
    return `${sec}s`;
}

// ===== SOUND (Web Audio — no external files) =====
let audioCtx = null;
function ensureAudio() {
    if (!audioCtx) {
        try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
        catch (e) { return null; }
    }
    return audioCtx;
}

function beep(freq, type, dur, vol) {
    const ac = ensureAudio();
    if (!ac) return;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.value = freq;
    const t0 = ac.currentTime;
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(ac.destination);
    o.start(t0);
    o.stop(t0 + dur);
}

function playTick()    { beep(900, 'square', 0.04, 0.03); }
function playDing()    { beep(1400, 'triangle', 0.18, 0.08); }
function playSuccessChime() {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 'triangle', 0.25, 0.08), i * 90));
}

// ===== CONFETTI =====
function confettiBurst() {
    const colors = ['#f0a828', '#16a34a', '#60a5fa', '#dc2626', '#7c3aed', '#eab308'];
    const container = document.createElement('div');
    container.className = 'confetti-container';
    document.body.appendChild(container);

    for (let i = 0; i < 45; i++) {
        const c = document.createElement('div');
        c.className = 'confetti';
        const size = 5 + Math.random() * 6;
        c.style.left = Math.random() * 100 + '%';
        c.style.width = size + 'px';
        c.style.height = size + 'px';
        c.style.background = colors[Math.floor(Math.random() * colors.length)];
        c.style.animationDelay = (Math.random() * 0.25) + 's';
        c.style.animationDuration = (1.1 + Math.random() * 0.7) + 's';
        container.appendChild(c);
    }

    setTimeout(() => container.remove(), 2200);
}

// ===== CRYPTO (client-side seed verification) =====
// SHA-256 is used by verifyDraw() to confirm the seed matches the commitment
// hash the lottery published at creation time.
async function sha256Hex(str) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// ===== MAINTENANCE =====
function applyMaintenance() {
    const isAdmin = currentProfile?.role === 'admin';
    const show = maintenanceState.enabled && !isAdmin;
    const existing = document.getElementById('maintenanceOverlay');

    if (show) {
        if (!existing) {
            const overlay = document.createElement('div');
            overlay.id = 'maintenanceOverlay';
            overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(11,13,16,0.97);display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;';
            overlay.innerHTML = `
                <div style="max-width:420px;">
                    <div style="font-size:64px;margin-bottom:16px;">🛠️</div>
                    <h1 style="font-size:22px;font-weight:800;color:#fff;margin:0 0 10px;">Under maintenance</h1>
                    <p id="maintenanceMessage" style="font-size:14px;color:#7d8794;line-height:1.6;margin:0 0 20px;"></p>
                </div>
            `;
            document.body.appendChild(overlay);
        }
        const msgEl = document.getElementById('maintenanceMessage');
        if (msgEl) msgEl.textContent = maintenanceState.message;
    } else {
        if (existing) existing.remove();
    }
}

function initMaintenanceCheck() {
    db.collection('settings').doc('maintenance').onSnapshot(snap => {
        maintenanceState = {
            enabled: snap.exists && snap.data().enabled === true,
            message: snap.exists ? (snap.data().message || 'We are performing scheduled maintenance.') : ''
        };
        applyMaintenance();
    }, err => console.warn('Maintenance check:', err));
}

// ===== AUTH =====
firebase.auth().onAuthStateChanged(async (user) => {
    currentUser = user;
    if (!user) { location.href = '/'; return; }

    const doc = await db.collection('users').doc(user.uid).get();
    if (!doc.exists) { showToast('Profile not found', 'error'); return; }
    currentProfile = doc.data();

    db.collection('users').doc(user.uid).onSnapshot(snap => {
        if (snap.exists) {
            currentProfile = snap.data();
            renderHeader();
        }
    });

    renderHeader();
    await loadAll();
    startCountdownTicker();
});

function renderHeader() {
    document.getElementById('whoName').textContent = currentProfile?.name || 'Player';
    document.getElementById('whoAv').innerHTML = currentProfile?.avatar || '<i class="fa-solid fa-user"></i>';
    document.getElementById('balance').textContent = fmt(currentProfile?.balance) + ' ৳';
    applyMaintenance();
}

// ===== LOAD =====
async function loadAll() {
    await Promise.all([loadLotteries(), loadMyTickets()]);
    renderLotteries();
    renderMyTickets();
    renderStats();
}

async function loadLotteries() {
    try {
        const snap = await db.collection('lotteries').orderBy('drawAt', 'desc').limit(100).get();
        allLotteries = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (e) {
        console.error('loadLotteries:', e);
        allLotteries = [];
    }
}

async function loadMyTickets() {
    try {
        const snap = await db.collection('lotteryTickets').where('uid', '==', currentUser.uid).get();
        myTickets = snap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (b.purchasedAt || 0) - (a.purchasedAt || 0));
    } catch (e) {
        console.error('loadMyTickets:', e);
        myTickets = [];
    }
}

// ===== VISIBILITY FILTER =====
// Drawn/cancelled lotteries stay visible for DRAWN_TTL, then disappear from the public list
function isVisibleInList(l) {
    const now = Date.now();
    if (l.status === 'drawn') {
        const t = toMillis(l.drawnAt);
        if (t && now - t > DRAWN_TTL) return false;
    }
    if (l.status === 'cancelled') {
        const t = toMillis(l.cancelledAt);
        if (t && now - t > DRAWN_TTL) return false;
    }
    return true;
}

// ===== CATEGORY TABS =====
document.getElementById('categoryTabs').addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    activeCategory = btn.dataset.cat;
    document.querySelectorAll('#categoryTabs button').forEach(b => b.classList.toggle('active', b === btn));
    renderLotteries();
});

// ===== RENDER: LOTTERY GRID =====
function renderLotteries() {
    const grid = document.getElementById('lotteryGrid');
    let filtered = activeCategory === 'all'
        ? allLotteries
        : allLotteries.filter(l => l.category === activeCategory);

    filtered = filtered.filter(isVisibleInList);

    filtered.sort((a, b) => {
        const aOpen = a.status === 'open' ? 0 : 1;
        const bOpen = b.status === 'open' ? 0 : 1;
        if (aOpen !== bOpen) return aOpen - bOpen;
        if (aOpen === 0) return toMillis(a.drawAt) - toMillis(b.drawAt);
        return toMillis(b.drawnAt || b.cancelledAt || b.createdAt) - toMillis(a.drawnAt || a.cancelledAt || a.createdAt);
    });

    if (!filtered.length) {
        grid.innerHTML = '<div class="emptyNote">No lotteries in this category yet.</div>';
        return;
    }

    grid.innerHTML = filtered.slice(0, 30).map(l => renderLotteryCard(l)).join('');
}

function renderLotteryCard(l) {
    const drawAtMs = toMillis(l.drawAt);
    const hasValidDrawTime = drawAtMs > 0;
    const isOpen = l.status === 'open' && hasValidDrawTime && Date.now() < drawAtMs;
    const isDraw = l.status === 'drawn';
    const isCancelled = l.status === 'cancelled';
    const soldPct = l.poolSize ? Math.min(100, ((l.ticketCount || 0) / l.poolSize) * 100) : 0;

    const statusLabel = isDraw ? 'drawn' : isCancelled ? 'cancelled' : isOpen ? 'open' : 'drawing';
    const statusClass = isDraw ? 'drawn' : isCancelled ? 'cancelled' : isOpen ? 'open' : 'pending';

    const medals = ['🥇', '🥈', '🥉'];
    const prizesHtml = (l.prizes || []).filter(p => p.amount > 0).slice(0, 3).map((p, i) =>
        `<div class="prizeChip"><span>${medals[i] || '#' + (i + 1)}</span><strong>${fmt(p.amount)} ৳</strong></div>`
    ).join('');

    const totalPrizes = (l.prizes || []).reduce((s, p) => s + (p.amount || 0), 0);
    const currentPool = (l.ticketCount || 0) * (l.entryFee || 0);

    let actionHtml = '';
    if (isOpen) {
        actionHtml = `
            <div class="countdown" data-drawat="${drawAtMs}">
                <i class="fa-solid fa-clock"></i> Ends in <span class="cd">${formatCountdown(drawAtMs)}</span>
            </div>
            <button class="buyBtn" onclick="openBuyModal('${l.id}')">
                <span class="buyBtn-label">Purchase Ticket</span>
                <span class="buyBtn-price">${fmt(l.entryFee)} ৳</span>
                
            </button>
        `;
    } else if (isDraw) {
        actionHtml = `
            <div class="resultNote" style="color:var(--green);">
                <i class="fa-solid fa-trophy"></i> Drawn ${timeAgo(l.drawnAt)}
            </div>
            <button class="buyBtn secondary" onclick="showDrawResult('${l.id}')">View winners</button>
        `;
    } else if (isCancelled) {
        actionHtml = `
            <div class="resultNote" style="color:var(--red);">
                <i class="fa-solid fa-times-circle"></i> Cancelled
            </div>
            <div class="hostNote">${l.cancelReason || 'Refunded to ticket holders'}</div>
        `;
    } else if (l.status === 'open' && !hasValidDrawTime) {
        actionHtml = `<div class="resultNote" style="color:var(--text-muted);">Draw time unavailable</div>`;
    } else {
        actionHtml = `<div class="resultNote" style="color:var(--gold);"><i class="fa-solid fa-spinner fa-spin"></i> Drawing…</div>`;
    }

    return `
        <div class="lottery-card status-${statusClass}">
            <div class="lc-head">
                <span class="catBadge">${l.category}</span>
                <span class="statusBadge ${statusClass}">${statusLabel}</span>
            </div>
            <h3 class="lc-title">${l.title}</h3>
            <p class="lc-desc">${l.description || ''}</p>

            <div class="lc-stats">
                <div class="statRow"><span>Entry fee</span><strong>${fmt(l.entryFee)} ৳</strong></div>
                <div class="statRow"><span>Tickets sold</span><strong>${l.ticketCount || 0} / ${l.poolSize || 0}</strong></div>
                <div class="statRow"><span>Current prize pool</span><strong style="color:var(--gold);">${fmt(currentPool)} ৳</strong></div>
            </div>

            <div class="progress"><div class="progress-fill" style="width:${soldPct}%"></div></div>

            <div class="prizes">
                <div class="prizesLabel">Prizes (total ${fmt(totalPrizes)} ৳)</div>
                <div class="prizeList">${prizesHtml || '<div class="hostNote">No prizes set</div>'}</div>
            </div>

            ${actionHtml}
        </div>
    `;
}

// ===== RENDER: MY TICKETS =====
function renderMyTickets() {
    const el = document.getElementById('myTickets');
    if (!myTickets.length) {
        el.innerHTML = '<div class="emptyNote">No tickets yet — buy one above to join a draw.</div>';
        return;
    }
    const byId = Object.fromEntries(allLotteries.map(l => [l.id, l]));
    const sorted = [...myTickets].sort((a, b) => (b.purchasedAt || 0) - (a.purchasedAt || 0));

    el.innerHTML = sorted.slice(0, 30).map(t => {
        const l = byId[t.lotteryId];
        const win = l?.winners?.find(w => w.uid === t.uid && w.poolNumber === t.poolNumber);
        const refunded = l?.status === 'cancelled';
        const drawn = l?.status === 'drawn';

        let badge = '';
        if (win) badge = `<span class="ticketBadge win">🥇 WON ${fmt(win.prize)} ৳ · #${win.place}</span>`;
        else if (refunded) badge = `<span class="ticketBadge refund">Refunded</span>`;
        else if (drawn) badge = `<span class="ticketBadge lost">Not selected</span>`;
        else badge = `<span class="ticketBadge active">Active</span>`;

        return `
            <div class="ticketRow">
                <div class="tr-left">
                    <div class="tr-title">${l?.title || 'Lottery'}</div>
                    <div class="tr-meta">
                        Pool <b>#${t.poolNumber}</b> · Secret <b>${t.secretNumber}</b> · ${fmt(t.entryFee)} ৳ · ${timeAgo(t.purchasedAt)}
                    </div>
                </div>
                <div class="tr-right">${badge}</div>
            </div>
        `;
    }).join('');
}

// ===== RENDER: HERO STATS =====
function renderStats() {
    const now = Date.now();
    const active = allLotteries.filter(l => l.status === 'open' && toMillis(l.drawAt) > now);
    const totalPool = active.reduce((s, l) => s + (l.entryFee || 0) * (l.ticketCount || 0), 0);
    document.getElementById('statActive').textContent = active.length;
    document.getElementById('statPool').textContent = fmt(totalPool) + ' ৳';
    document.getElementById('statTickets').textContent = myTickets.length;
}

// ===== COUNTDOWN TICKER =====
// Refreshes the visible list every second so countdowns tick and drawn/cancelled
// lotteries vanish once they pass DRAWN_TTL. Draws themselves run server-side
// via the scheduled /api/lottery-draw function — no client-side draws here.
function startCountdownTicker() {
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = setInterval(() => {
        renderLotteries();

        // Update live countdown inside the buy modal (if open)
        const buyCd = document.querySelector('#buyModal .modalCountdown');
        if (buyCd) {
            const ts = parseInt(buyCd.getAttribute('data-drawat'), 10);
            if (ts && !isNaN(ts)) buyCd.textContent = formatCountdown(ts);
        }
    }, 1000);
}

// ===== BUY TICKET =====
function openBuyModal(lotteryId) {
    const lottery = allLotteries.find(l => l.id === lotteryId);
    if (!lottery) return;
    if (!currentProfile) { showToast('Log in first', 'error'); return; }
    if (Date.now() >= toMillis(lottery.drawAt)) { showToast('Sales have ended', 'error'); return; }
    if ((lottery.ticketCount || 0) >= (lottery.poolSize || 0)) { showToast('Pool is full', 'error'); return; }

    pendingPurchase = { lottery };
    document.getElementById('buyModalTitle').textContent = '🎟️ Buy your ticket';
    document.getElementById('buyDetails').innerHTML = `
        <div class="statRow"><span>Lottery</span><strong>${lottery.title}</strong></div>
        <div class="statRow"><span>Entry fee</span><strong style="font-size:16px;color:var(--gold);">${fmt(lottery.entryFee)} ৳</strong></div>
        <div class="statRow"><span>Tickets sold</span><strong>${lottery.ticketCount || 0} / ${lottery.poolSize}</strong></div>
        <div class="statRow"><span>Sales close in</span><strong class="modalCountdown" data-drawat="${toMillis(lottery.drawAt)}" style="color:var(--gold);">${formatCountdown(toMillis(lottery.drawAt))}</strong></div>
    `;

    const input = document.getElementById('secretInput');
    input.value = '';
    input.disabled = false;
    input.placeholder = String(Math.floor(100000 + Math.random() * 900000));

    const balance = currentProfile.balance || 0;
    const canAfford = balance >= lottery.entryFee;
    document.getElementById('buyFooter').innerHTML = `
        <div class="statRow"><span>Your balance</span><strong>${fmt(balance)} ৳</strong></div>
        <div class="statRow"><span>After purchase</span><strong style="color:${canAfford ? 'var(--green)' : 'var(--red)'};">${fmt(balance - lottery.entryFee)} ৳</strong></div>
    `;
    const btn = document.getElementById('buyConfirmBtn');
    btn.disabled = !canAfford;
    btn.innerHTML = canAfford
        ? `<span class="btn-label">🎟️ Buy for ${fmt(lottery.entryFee)} ৳</span>`
        : 'Insufficient balance';

    openModal('buyModal');
}

// Number roll — slot-machine style
function rollSecret() {
    const input = document.getElementById('secretInput');
    if (input.disabled) return;
    input.disabled = true;
    input.classList.add('rolling');

    let i = 0;
    const interval = setInterval(() => {
        input.value = String(Math.floor(100000 + Math.random() * 900000));
        playTick();
        i++;
        if (i >= 10) {
            clearInterval(interval);
            input.value = String(Math.floor(100000 + Math.random() * 900000));
            input.classList.remove('rolling');
            input.disabled = false;
            playDing();
        }
    }, 55);
}

// Purchase runs on the server (/api/lottery) — the API does the atomic balance
// deduction + ticket creation in a transaction with admin privileges.
async function confirmPurchase() {
    if (!pendingPurchase) return;
    const lottery = pendingPurchase.lottery;
    let secret = document.getElementById('secretInput').value.trim();
    if (secret && !/^\d{6}$/.test(secret)) {
        showToast('Secret number must be 6 digits', 'error');
        return;
    }
    if (!secret) secret = String(Math.floor(100000 + Math.random() * 900000));

    const btn = document.getElementById('buyConfirmBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Processing…';

    try {
        const idToken = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/lottery', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + idToken },
            body: JSON.stringify({ action: 'purchase', lotteryId: lottery.id, secretNumber: secret })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Purchase failed');

        closeModal('buyModal');
        showTicketReceipt(lottery, data);
        playSuccessChime();
        confettiBurst();
        if (navigator.vibrate) navigator.vibrate([30, 30, 60]);
    } catch (e) {
        showToast(e.message || 'Purchase failed', 'error');
        btn.disabled = false;
        btn.innerHTML = `<span class="btn-label">🎟️ Buy for ${fmt(lottery.entryFee)} ৳</span>`;
    }
}

// ===== TICKET RECEIPT =====
function showTicketReceipt(lottery, result) {
    const poolStr = String(result.poolNumber).padStart(4, '0');
    const drawAtMs = toMillis(lottery.drawAt);
    const drawDate = drawAtMs
        ? new Date(drawAtMs).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
        : '—';

    document.getElementById('receiptBody').innerHTML = `
        <div class="ticket">
            <div class="ticket-main">
                <div class="ticket-brand">🎰 BD WIN777 · LOTTERY</div>
                <div class="ticket-title">${lottery.title}</div>

                <div class="ticket-label">YOUR TICKET</div>
                <div class="ticket-number">#${poolStr}</div>

                <div class="ticket-label">SECRET CODE</div>
                <div class="ticket-secret">${result.secretNumber}</div>

                <div class="ticket-row">
                    <div class="ticket-cell">
                        <div class="tc-label">PAID</div>
                        <div class="tc-value">${fmt(lottery.entryFee)} ৳</div>
                    </div>
                    <div class="ticket-cell">
                        <div class="tc-label">DRAW</div>
                        <div class="tc-value">${drawDate}</div>
                    </div>
                </div>
            </div>
            <div class="ticket-stub">
                <div class="stub-label">STUB</div>
                <div class="stub-number">#${poolStr}</div>
                <div class="stub-barcode"></div>
            </div>
        </div>
        <div class="ticket-footer">
            <div>🎉 <strong>Good luck!</strong> Keep this ticket safe.</div>
            <div style="color:var(--text-muted);">Winners are paid automatically at draw time.</div>
        </div>
    `;

    openModal('receiptModal');
}

// ===== DRAW RESULT =====
function showDrawResult(lotteryId) {
    const lottery = allLotteries.find(l => l.id === lotteryId);
    if (!lottery) return;
    document.getElementById('drawModalTitle').textContent = lottery.title + ' — Winners';
    const winners = lottery.winners || [];
    const medals = ['🥇', '🥈', '🥉'];

    let body = `
        <div class="hostNote" style="margin-bottom:14px;">
            Drawn ${lottery.drawnAt ? new Date(toMillis(lottery.drawnAt)).toLocaleString() : '—'} ·
            Prize pool ${fmt(lottery.prizePool || 0)} ৳
        </div>
    `;

    if (!winners.length) {
        body += '<div class="emptyNote">No winners recorded.</div>';
    } else {
        body += winners.map(w => `
            <div class="winnerRow">
                <div class="wr-medal">${medals[w.place - 1] || '#' + w.place}</div>
                <div class="wr-info">
                    <div class="wr-name">${w.userName || 'Player'} <span class="wr-pool">#${w.poolNumber}</span></div>
                    <div class="wr-prize">Won ${fmt(w.prize)} ৳</div>
                </div>
            </div>
        `).join('');
    }

    body += `
        <div class="proofBox">
            <div class="proofTitle"><i class="fa-solid fa-shield-halved"></i> Provably fair</div>
            <div class="proofRow"><span>Seed hash (committed)</span><code>${(lottery.serverSeedHash || '').slice(0, 20)}…</code></div>
            <div class="proofRow"><span>Revealed seed</span><code>${(lottery.serverSeed || '').slice(0, 20)}…</code></div>
            <div class="proofRow"><span>Nonce</span><code>${lottery.nonce || 1}</code></div>
            <div class="hostNote" style="margin-top:8px;">
                Verify: SHA-256 of revealed seed must equal the hash. Winners are selected by HMAC-SHA256
                of (seed, "${lotteryId}:${lottery.nonce || 1}:place") mod remaining tickets.
            </div>
            <button class="betBtn secondary" style="margin-top:10px;" onclick="verifyDraw('${lotteryId}')">Re-verify this draw</button>
        </div>
    `;
    document.getElementById('drawBody').innerHTML = body;
    openModal('drawModal');
}

async function verifyDraw(lotteryId) {
    const lottery = allLotteries.find(l => l.id === lotteryId);
    if (!lottery) return;
    try {
        const hash = await sha256Hex(lottery.serverSeed);
        const ok = hash === lottery.serverSeedHash;
        showToast(ok ? '✓ Seed matches commitment hash' : '✗ Tampering detected', ok ? 'success' : 'error');
    } catch (e) {
        showToast('Verification failed', 'error');
    }
}

// ===== LIVE UPDATES =====
db.collection('lotteries').orderBy('drawAt', 'desc').limit(100).onSnapshot(snap => {
    if (!currentUser) return;
    allLotteries = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderLotteries();
    renderStats();
    renderMyTickets();
});

db.collection('lotteryTickets').onSnapshot(snap => {
    if (!currentUser) return;
    const mine = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        .filter(t => t.uid === currentUser.uid)
        .sort((a, b) => (b.purchasedAt || 0) - (a.purchasedAt || 0));
    myTickets = mine;
    renderMyTickets();
    renderStats();
});

// ===== INIT =====
initMaintenanceCheck();

console.log('🎰 Lottery page loaded');
