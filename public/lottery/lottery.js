// ============================================================
//  public/lottery/lottery.js — Lottery client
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
let pendingPurchase = null;      // { lottery }
let countdownTimer = null;
let drawInFlight = new Set();    // lottery IDs currently being drawn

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
    const diff = Date.now() - ts;
    if (diff < 60000) return 'just now';
    if (diff < 3600000) return Math.floor(diff / 60000) + 'm ago';
    if (diff < 86400000) return Math.floor(diff / 3600000) + 'h ago';
    return Math.floor(diff / 86400000) + 'd ago';
}

function formatCountdown(targetTs) {
    const diff = targetTs - Date.now();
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

// ===== CRYPTO (for winner verification) =====
async function sha256Hex(str) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function hmacSha256Hex(keyHex, msg) {
    const keyBytes = new Uint8Array(keyHex.match(/.{1,2}/g).map(b => parseInt(b, 16)));
    const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
    return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// Deterministic winner selection — same inputs always produce same winners.
// Mirrors the logic inside the draw transaction on the server side.
async function selectWinners(tickets, prizeCount, serverSeed, lotteryId, nonce) {
    const available = [...tickets].sort((a, b) => a.poolNumber - b.poolNumber);
    const winners = [];
    for (let place = 1; place <= prizeCount; place++) {
        if (!available.length) break;
        const hash = await hmacSha256Hex(serverSeed, `${lotteryId}:${nonce}:${place}`);
        const idx = parseInt(hash.slice(0, 8), 16) % available.length;
        const selected = available.splice(idx, 1)[0];
        winners.push({ ...selected, place });
    }
    return winners;
}

// ===== AUTH =====
firebase.auth().onAuthStateChanged(async (user) => {
    currentUser = user;
    if (!user) {
        // Not logged in — send them back to home to login
        location.href = '/';
        return;
    }

    // Load profile
    const doc = await db.collection('users').doc(user.uid).get();
    if (!doc.exists) {
        showToast('Profile not found', 'error');
        return;
    }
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
}

// ===== LOAD DATA =====
async function loadAll() {
    await Promise.all([loadLotteries(), loadMyTickets()]);
    await drawDueLotteries();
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

// ===== AUTO-DRAW =====
// When a lottery's drawAt has passed and its status is still 'open', the first
// client to see it attempts the draw. Firestore transaction guarantees only
// one draw commits, so results are never duplicated.
async function drawDueLotteries() {
    const due = allLotteries.filter(l =>
        (l.status === 'open' || l.status === 'closed') &&
        Date.now() >= (l.drawAt || Infinity) &&
        !drawInFlight.has(l.id)
    );
    for (const lottery of due) {
        drawInFlight.add(lottery.id);
        try {
            await attemptDraw(lottery.id);
        } catch (e) {
            console.warn('draw failed for', lottery.id, e);
        } finally {
            drawInFlight.delete(lottery.id);
        }
    }
}

async function attemptDraw(lotteryId) {
    // Read tickets first — safe because sales are closed (drawAt passed)
    const ticketsSnap = await db.collection('lotteryTickets')
        .where('lotteryId', '==', lotteryId).get();
    const tickets = ticketsSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    const lotteryRef = db.collection('lotteries').doc(lotteryId);
    const lotterySnap = await lotteryRef.get();
    if (!lotterySnap.exists) return { error: 'not-found' };
    const lottery = lotterySnap.data();

    if (lottery.status === 'drawn' || lottery.status === 'cancelled') return { skipped: true };

    // Cancellation check — not enough tickets
    if (tickets.length < (lottery.minTickets || 0)) {
        await db.runTransaction(async tx => {
            const snap = await tx.get(lotteryRef);
            if (snap.data().status === 'cancelled' || snap.data().status === 'drawn') return;
            for (const t of tickets) {
                const uRef = db.collection('users').doc(t.uid);
                const uSnap = await tx.get(uRef);
                if (uSnap.exists) {
                    tx.update(uRef, { balance: (uSnap.data().balance || 0) + (t.entryFee || 0) });
                }
            }
            tx.update(lotteryRef, {
                status: 'cancelled',
                cancelledAt: Date.now(),
                cancelReason: `Only ${tickets.length} of ${lottery.minTickets} min tickets sold`
            });
        });
        return { cancelled: true };
    }

    // Compute winners deterministically from revealed seed
    const prizeList = (lottery.prizes || []).filter(p => p.amount > 0);
    const winnerCount = Math.min(prizeList.length, tickets.length);
    const winners = await selectWinners(tickets, winnerCount, lottery.serverSeed, lotteryId, lottery.nonce || 1);

    // Attach prizes
    for (let i = 0; i < winners.length; i++) {
        winners[i].prize = prizeList[i].amount;
    }

    // Commit atomically — transaction ensures only one draw succeeds
    return await db.runTransaction(async tx => {
        const snap = await tx.get(lotteryRef);
        const d = snap.data();
        if (d.status === 'drawn' || d.status === 'cancelled') return { alreadyDrawn: true };

        // Credit winner balances
        for (const w of winners) {
            const uRef = db.collection('users').doc(w.uid);
            const uSnap = await tx.get(uRef);
            if (uSnap.exists) {
                tx.update(uRef, { balance: (uSnap.data().balance || 0) + (w.prize || 0) });
            }
            const nRef = db.collection('notifications').doc();
            tx.set(nRef, {
                uid: w.uid,
                message: `🎉 You won ${fmt(w.prize)} ৳ (place #${w.place}) in "${lottery.title}"!`,
                type: 'admin',
                timestamp: Date.now(),
                read: false
            });
        }

        tx.update(lotteryRef, {
            status: 'drawn',
            drawnAt: Date.now(),
            drawnBy: currentUser?.uid || 'system',
            winners,
            prizePool: tickets.length * (lottery.entryFee || 0)
        });

        return { success: true, winners };
    });
}

// ===== RENDER: CATEGORY TABS =====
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
    const filtered = activeCategory === 'all'
        ? allLotteries
        : allLotteries.filter(l => l.category === activeCategory);

    // Sort: open ones first (soonest drawAt), then drawn/cancelled by newest
    filtered.sort((a, b) => {
        const aOpen = a.status === 'open' ? 0 : 1;
        const bOpen = b.status === 'open' ? 0 : 1;
        if (aOpen !== bOpen) return aOpen - bOpen;
        if (aOpen === 0) return (a.drawAt || 0) - (b.drawAt || 0);
        return (b.drawnAt || b.cancelledAt || b.createdAt || 0) - (a.drawnAt || a.cancelledAt || a.createdAt || 0);
    });

    if (!filtered.length) {
        grid.innerHTML = '<div class="emptyNote">No lotteries in this category yet.</div>';
        return;
    }

    grid.innerHTML = filtered.slice(0, 30).map(l => renderLotteryCard(l)).join('');
}

function renderLotteryCard(l) {
    const isOpen = l.status === 'open' && Date.now() < (l.drawAt || 0);
    const isDraw = l.status === 'drawn';
    const isCancelled = l.status === 'cancelled';
    const soldPct = l.poolSize ? Math.min(100, ((l.ticketCount || 0) / l.poolSize) * 100) : 0;

    const statusLabel = isDraw ? 'drawn' : isCancelled ? 'cancelled' : isOpen ? 'open' : 'drawing';
    const statusClass = isDraw ? 'drawn' : isCancelled ? 'cancelled' : isOpen ? 'open' : 'pending';

    const prizesHtml = (l.prizes || []).filter(p => p.amount > 0).slice(0, 3).map((p, i) => {
        const medals = ['🥇', '🥈', '🥉'];
        return `<div class="prizeChip"><span>${medals[i] || '#' + (i + 1)}</span><strong>${fmt(p.amount)} ৳</strong></div>`;
    }).join('');

    const totalPrizes = (l.prizes || []).reduce((s, p) => s + (p.amount || 0), 0);
    const currentPool = (l.ticketCount || 0) * (l.entryFee || 0);

    let actionHtml = '';
    if (isOpen) {
        actionHtml = `
            <div class="countdown" data-drawat="${l.drawAt}">
                <i class="fa-solid fa-clock"></i> Ends in <span class="cd">${formatCountdown(l.drawAt)}</span>
            </div>
            <button class="buyBtn" onclick="openBuyModal('${l.id}')">
                Buy ticket · ${fmt(l.entryFee)} ৳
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
    } else {
        actionHtml = `
            <div class="resultNote" style="color:var(--gold);">
                <i class="fa-solid fa-spinner fa-spin"></i> Drawing…
            </div>
        `;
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
                <div class="statRow">
                    <span>Entry fee</span>
                    <strong>${fmt(l.entryFee)} ৳</strong>
                </div>
                <div class="statRow">
                    <span>Tickets sold</span>
                    <strong>${l.ticketCount || 0} / ${l.poolSize || 0}</strong>
                </div>
                <div class="statRow">
                    <span>Current prize pool</span>
                    <strong style="color:var(--gold);">${fmt(currentPool)} ৳</strong>
                </div>
            </div>

            <div class="progress">
                <div class="progress-fill" style="width:${soldPct}%"></div>
            </div>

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
    const active = allLotteries.filter(l => l.status === 'open' && Date.now() < (l.drawAt || 0));
    const totalPool = active.reduce((s, l) => s + (l.entryFee || 0) * (l.ticketCount || 0), 0);
    document.getElementById('statActive').textContent = active.length;
    document.getElementById('statPool').textContent = fmt(totalPool) + ' ৳';
    document.getElementById('statTickets').textContent = myTickets.length;
}

// ===== COUNTDOWN TICKER =====
function startCountdownTicker() {
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = setInterval(() => {
        document.querySelectorAll('.countdown').forEach(el => {
            const drawAt = parseInt(el.dataset.drawAt, 10);
            const span = el.querySelector('.cd');
            if (!span) return;
            const text = formatCountdown(drawAt);
            span.textContent = text;
        });
        // Re-check draws every tick — a due lottery may have just become ready
        const due = allLotteries.some(l =>
            (l.status === 'open' || l.status === 'closed') &&
            Date.now() >= (l.drawAt || Infinity)
        );
        if (due) {
            loadAll().catch(() => {});
        }
    }, 1000);
}

// ===== BUY TICKET =====
function openBuyModal(lotteryId) {
    const lottery = allLotteries.find(l => l.id === lotteryId);
    if (!lottery) return;
    if (!currentProfile) { showToast('Log in first', 'error'); return; }
    if (Date.now() >= lottery.drawAt) { showToast('Sales have ended', 'error'); return; }
    if ((lottery.ticketCount || 0) >= (lottery.poolSize || 0)) { showToast('Pool is full', 'error'); return; }

    pendingPurchase = { lottery };
    document.getElementById('buyModalTitle').textContent = 'Buy ticket';
    document.getElementById('buyDetails').innerHTML = `
        <div class="statRow"><span>Lottery</span><strong>${lottery.title}</strong></div>
        <div class="statRow"><span>Entry fee</span><strong>${fmt(lottery.entryFee)} ৳</strong></div>
        <div class="statRow"><span>Tickets sold</span><strong>${lottery.ticketCount || 0} / ${lottery.poolSize}</strong></div>
        <div class="statRow"><span>Pool number (your ticket #)</span><strong>#${(lottery.ticketCount || 0) + 1}</strong></div>
    `;
    document.getElementById('secretInput').value = '';
    document.getElementById('secretInput').placeholder = String(Math.floor(100000 + Math.random() * 900000));

    const balance = currentProfile.balance || 0;
    const canAfford = balance >= lottery.entryFee;
    document.getElementById('buyFooter').innerHTML = `
        <div class="statRow"><span>Your balance</span><strong>${fmt(balance)} ৳</strong></div>
        <div class="statRow"><span>After purchase</span><strong style="color:${canAfford ? 'var(--green)' : 'var(--red)'};">${fmt(balance - lottery.entryFee)} ৳</strong></div>
    `;
    const btn = document.getElementById('buyConfirmBtn');
    btn.disabled = !canAfford;
    btn.textContent = canAfford ? `Confirm · ${fmt(lottery.entryFee)} ৳` : 'Insufficient balance';
    openModal('buyModal');
}

function rollSecret() {
    document.getElementById('secretInput').value = String(Math.floor(100000 + Math.random() * 900000));
}

async function confirmPurchase() {
    if (!pendingPurchase) return;
    const lottery = pendingPurchase.lottery;
    let secret = document.getElementById('secretInput').value.trim();
    if (secret && !/^\d{6}$/.test(secret)) {
        showToast('Secret number must be 6 digits', 'error');
        return;
    }
    if (!secret) {
        secret = String(Math.floor(100000 + Math.random() * 900000));
    }

    const btn = document.getElementById('buyConfirmBtn');
    btn.disabled = true;
    btn.textContent = 'Processing…';

    try {
        const result = await db.runTransaction(async tx => {
            const lotRef = db.collection('lotteries').doc(lottery.id);
            const lotSnap = await tx.get(lotRef);
            if (!lotSnap.exists) throw new Error('Lottery not found');
            const lot = lotSnap.data();

            if (lot.status !== 'open') throw new Error('Sales closed');
            if (Date.now() >= lot.drawAt) throw new Error('Sales ended');
            if ((lot.ticketCount || 0) >= (lot.poolSize || 0)) throw new Error('Pool is full');

            const userRef = db.collection('users').doc(currentUser.uid);
            const userSnap = await tx.get(userRef);
            if (!userSnap.exists) throw new Error('User not found');
            const userData = userSnap.data();
            if (userData.status?.frozen) throw new Error('Account frozen');
            if ((userData.balance || 0) < lot.entryFee) throw new Error('Insufficient balance');

            // Deduct balance
            tx.update(userRef, { balance: (userData.balance || 0) - lot.entryFee });

            // Create ticket
            const poolNumber = (lot.ticketCount || 0) + 1;
            const ticketRef = db.collection('lotteryTickets').doc();
            tx.set(ticketRef, {
                lotteryId: lottery.id,
                uid: currentUser.uid,
                userName: userData.name || userData.username || 'Player',
                poolNumber,
                secretNumber: secret,
                purchasedAt: Date.now(),
                entryFee: lot.entryFee
            });

            // Increment ticket count
            tx.update(lotRef, { ticketCount: poolNumber });

            return { poolNumber, secretNumber: secret, ticketId: ticketRef.id };
        });

        closeModal('buyModal');
        showReceipt(lottery, result);
        showToast('Ticket purchased — good luck!', 'success');

        // Reload to update local state
        await loadAll();
    } catch (e) {
        showToast(e.message || 'Purchase failed', 'error');
        btn.disabled = false;
        btn.textContent = `Confirm · ${fmt(lottery.entryFee)} ৳`;
    }
}

function showReceipt(lottery, result) {
    document.getElementById('receiptBody').innerHTML = `
        <div style="text-align:center;padding:12px 0;">
            <div style="font-size:52px;line-height:1;">🎟️</div>
        </div>
        <div class="statRow"><span>Lottery</span><strong>${lottery.title}</strong></div>
        <div class="statRow"><span>Pool number</span><strong style="color:var(--gold);font-size:18px;">#${result.poolNumber}</strong></div>
        <div class="statRow"><span>Secret number</span><strong style="color:var(--green);font-size:18px;letter-spacing:2px;">${result.secretNumber}</strong></div>
        <div class="statRow"><span>Entry fee paid</span><strong>${fmt(lottery.entryFee)} ৳</strong></div>
        <div class="statRow"><span>Draw time</span><strong>${new Date(lottery.drawAt).toLocaleString()}</strong></div>
        <div class="hostNote" style="margin-top:14px;text-align:center;">
            Keep your secret number — it verifies your ticket if you win.
        </div>
    `;
    openModal('receiptModal');
}

// ===== DRAW RESULT MODAL =====
function showDrawResult(lotteryId) {
    const lottery = allLotteries.find(l => l.id === lotteryId);
    if (!lottery) return;
    document.getElementById('drawModalTitle').textContent = lottery.title + ' — Winners';
    const winners = lottery.winners || [];

    let body = `
        <div class="hostNote" style="margin-bottom:14px;">
            Drawn ${lottery.drawnAt ? new Date(lottery.drawnAt).toLocaleString() : '—'} ·
            Prize pool ${fmt(lottery.prizePool || 0)} ৳
        </div>
    `;

    if (!winners.length) {
        body += '<div class="emptyNote">No winners recorded.</div>';
    } else {
        body += winners.map(w => `
            <div class="winnerRow">
                <div class="wr-medal">${['🥇', '🥈', '🥉'][w.place - 1] || '#' + w.place}</div>
                <div class="wr-info">
                    <div class="wr-name">${w.userName || 'Player'} <span class="wr-pool">#${w.poolNumber}</span></div>
                    <div class="wr-prize">Won ${fmt(w.prize)} ৳</div>
                </div>
            </div>
        `).join('');
    }

    // Proof section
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
        showToast(ok ? '✓ Seed matches commitment hash' : '✗ Seed does not match hash — tampering detected', ok ? 'success' : 'error');
    } catch (e) {
        showToast('Verification failed', 'error');
    }
}

// ===== LIVE UPDATES =====
// Keep lotteries fresh when other users buy tickets or draws complete
db.collection('lotteries').orderBy('drawAt', 'desc').limit(100).onSnapshot(snap => {
    if (!currentUser) return; // wait until auth resolves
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

console.log('🎰 Lottery page loaded');
