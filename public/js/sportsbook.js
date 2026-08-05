// ============================================================
// sportsbook.js – Full sportsbook client
// ============================================================

// Firebase setup (same as main)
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
let userData = null;

// State
let selectedSport = 'soccer_epl';
let events = [];
let betSlip = []; // { eventId, marketKey, label, odd, team, point? }
let pendingBet = null;
let currentTab = 'upcoming';

// Sport icons mapping
const SPORT_ICONS = {
    'soccer': '⚽',
    'football': '⚽',
    'americanfootball': '🏈',
    'basketball': '🏀',
    'baseball': '⚾',
    'hockey': '🏒',
    'tennis': '🎾',
    'cricket': '🏏',
    'rugby': '🏉',
    'boxing': '🥊',
    'mma': '🥊',
    'golf': '⛳',
    'racing': '🏎️',
    'default': '🏆'
};
function getSportIcon(sportKey) {
    const key = sportKey.split('_')[0];
    return SPORT_ICONS[key] || SPORT_ICONS['default'];
}

// DOM refs
const sportListEl = document.getElementById('sportList');
const eventListEl = document.getElementById('eventList');
const betSelectionsEl = document.getElementById('betSelections');
const totalOddsEl = document.getElementById('totalOdds');
const potentialPayoutEl = document.getElementById('potentialPayout');
const stakeInput = document.getElementById('stakeInput');
const betTypeSelect = document.getElementById('betType');
const placeBtn = document.getElementById('placeBetBtn');
const betStatus = document.getElementById('betStatus');
const toast = document.getElementById('sbToast');
const historyListEl = document.getElementById('betHistoryList');

// ===== AUTH =====
firebase.auth().onAuthStateChanged(user => {
    currentUser = user;
    if (user) {
        db.collection('users').doc(user.uid).onSnapshot(snap => {
            if (snap.exists) {
                userData = snap.data();
                updateBalanceDisplay();
            }
        });
        document.getElementById('sbWhoName').textContent = user.displayName || user.email || 'User';
        document.getElementById('sbWhoAv').textContent = userData?.avatar || '👤';
    } else {
        window.location.href = '/';
    }
});

function updateBalanceDisplay() {
    const bal = userData?.balance || 0;
    document.getElementById('sbBalance').textContent = bal.toFixed(2) + ' ৳';
}

// ===== API HELPERS =====
async function apiFetch(endpoint, options = {}) {
    const url = `/api/sportsbook/${endpoint}`;
    const headers = { 'Content-Type': 'application/json' };
    if (currentUser) {
        const token = await currentUser.getIdToken();
        headers['Authorization'] = 'Bearer ' + token;
    }
    const res = await fetch(url, { ...options, headers });
    if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'API error');
    }
    return res.json();
}

// ===== SPORTS LIST =====
async function loadSports() {
    try {
        const sports = await apiFetch('events');
        sportListEl.innerHTML = sports.map(s => `
            <div class="sb-sport-item ${s.key === selectedSport ? 'active' : ''}"
                 data-sport="${s.key}"
                 onclick="selectSport('${s.key}')">
                <span class="icon">${getSportIcon(s.key)}</span>
                ${s.title}
            </div>
        `).join('');
        if (sports.length) selectSport(sports[0].key);
    } catch (e) {
        showToast('Failed to load sports', 'error');
    }
}

function selectSport(sportKey) {
    selectedSport = sportKey;
    document.querySelectorAll('.sb-sport-item').forEach(el => {
        el.classList.toggle('active', el.dataset.sport === sportKey);
    });
    // Only load events if we are on "upcoming" tab
    if (currentTab === 'upcoming') loadEvents(sportKey);
}

// ===== EVENTS =====
async function loadEvents(sportKey) {
    try {
        const data = await apiFetch(`events?sport=${sportKey}`);
        events = data;
        document.getElementById('sbEventCount').textContent = data.length + ' events';
        renderEvents(data);
    } catch (e) {
        showToast('Failed to load events', 'error');
    }
}

function renderEvents(events) {
    if (!events.length) {
        eventListEl.innerHTML = '<div class="sb-empty">No events available</div>';
        return;
    }
    eventListEl.innerHTML = events.map(ev => {
        const home = ev.homeTeam;
        const away = ev.awayTeam;
        // Markets
        const h2h = ev.markets.h2h || [];
        const spreads = ev.markets.spreads || [];
        const totals = ev.markets.totals || [];

        // Build buttons for each market
        let oddsHtml = '';
        // 1X2
        const homeOdd = h2h.find(o => o.name === home)?.price || '-';
        const drawOdd = h2h.find(o => o.name === 'Draw')?.price || '-';
        const awayOdd = h2h.find(o => o.name === away)?.price || '-';
        oddsHtml += `
            <div class="sb-market-group">
                <span class="sb-market-label">1X2</span>
                <button class="sb-odd-btn" onclick="addSelection('${ev.id}','h2h','${home}',${homeOdd},'${home}')">${home}</button>
                <button class="sb-odd-btn" onclick="addSelection('${ev.id}','h2h','Draw',${drawOdd},'Draw')">Draw ${drawOdd}</button>
                <button class="sb-odd-btn" onclick="addSelection('${ev.id}','h2h','${away}',${awayOdd},'${away}')">${away}</button>
            </div>
        `;

        // Spreads (Handicap)
        if (spreads.length) {
            const spreadHtml = spreads.map(s => {
                const label = s.name + (s.point !== undefined ? ` (${s.point > 0 ? '+' : ''}${s.point})` : '');
                const odd = s.price;
                return `<button class="sb-odd-btn" onclick="addSelection('${ev.id}','spreads','${label}',${odd},'${s.name}',${s.point})">${label} ${odd}</button>`;
            }).join('');
            oddsHtml += `<div class="sb-market-group"><span class="sb-market-label">Spread</span>${spreadHtml}</div>`;
        }

        // Totals (Over/Under)
        if (totals.length) {
            const totalHtml = totals.map(t => {
                const label = t.name + (t.point !== undefined ? ` ${t.point}` : '');
                const odd = t.price;
                return `<button class="sb-odd-btn" onclick="addSelection('${ev.id}','totals','${label}',${odd},'${t.name}',${t.point})">${label} ${odd}</button>`;
            }).join('');
            oddsHtml += `<div class="sb-market-group"><span class="sb-market-label">Total</span>${totalHtml}</div>`;
        }

        return `
            <div class="sb-event-card" data-event="${ev.id}">
                <div class="sb-event-info">
                    <div class="teams">${away} vs ${home}</div>
                    <div class="league">${ev.sportKey}</div>
                </div>
                <div class="sb-odds-container">
                    ${oddsHtml}
                </div>
            </div>
        `;
    }).join('');

    // Highlight selected odds in bet slip
    document.querySelectorAll('.sb-odd-btn.selected').forEach(el => el.classList.remove('selected'));
    betSlip.forEach(sel => {
        // Find the button that matches
        const btn = document.querySelector(`.sb-odd-btn[onclick*="'${sel.eventId}'"][onclick*="'${sel.marketKey}'"][onclick*="'${sel.team}'"]`);
        if (btn) btn.classList.add('selected');
    });
}

// ===== BET SLIP =====
function addSelection(eventId, marketKey, label, odd, team, point = null) {
    if (!currentUser) { showToast('Please log in', 'error'); return; }
    if (odd === '-') { showToast('No odds available', 'error'); return; }
    // Check if already added (same event, market, team)
    const existing = betSlip.find(s => s.eventId === eventId && s.marketKey === marketKey && s.team === team);
    if (existing) {
        showToast('Already added', 'info');
        return;
    }
    betSlip.push({ eventId, marketKey, label, odd, team, point });
    renderBetSlip();
    updatePayout();
}

function removeSelection(index) {
    betSlip.splice(index, 1);
    renderBetSlip();
    updatePayout();
    // Remove highlight from the button
    document.querySelectorAll('.sb-odd-btn.selected').forEach(el => el.classList.remove('selected'));
    betSlip.forEach(sel => {
        const btn = document.querySelector(`.sb-odd-btn[onclick*="'${sel.eventId}'"][onclick*="'${sel.marketKey}'"][onclick*="'${sel.team}'"]`);
        if (btn) btn.classList.add('selected');
    });
}

function clearBetSlip() {
    betSlip = [];
    renderBetSlip();
    updatePayout();
    document.querySelectorAll('.sb-odd-btn.selected').forEach(el => el.classList.remove('selected'));
}

function renderBetSlip() {
    if (!betSlip.length) {
        betSelectionsEl.innerHTML = '<p class="sb-empty">No selections added</p>';
        return;
    }
    betSelectionsEl.innerHTML = betSlip.map((sel, i) => `
        <div class="sb-selection-item">
            <span>${sel.label} @ ${sel.odd}</span>
            <span class="remove" onclick="removeSelection(${i})">✕</span>
        </div>
    `).join('');
}

function updatePayout() {
    const stake = parseFloat(stakeInput.value) || 0;
    const type = betTypeSelect.value;
    let totalOdds = 1;
    if (type === 'single') {
        if (betSlip.length === 1) totalOdds = betSlip[0].odd;
        else totalOdds = 0;
    } else {
        // For double, triple, accumulator we multiply all
        if (betSlip.length >= (type === 'double' ? 2 : type === 'triple' ? 3 : 2)) {
            totalOdds = betSlip.reduce((acc, s) => acc * s.odd, 1);
        } else totalOdds = 0;
    }
    if (totalOdds <= 1) totalOdds = 0;
    totalOddsEl.textContent = totalOdds.toFixed(2);
    const payout = stake * totalOdds;
    potentialPayoutEl.textContent = payout.toFixed(2);
}

// ===== TABS =====
function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll('.sb-tab').forEach(el => el.classList.toggle('active', el.dataset.tab === tab));
    document.getElementById('sbUpcoming').style.display = tab === 'upcoming' ? 'block' : 'none';
    document.getElementById('sbHistory').style.display = tab === 'history' ? 'block' : 'none';
    if (tab === 'upcoming') {
        if (selectedSport) loadEvents(selectedSport);
    } else if (tab === 'history') {
        loadBetHistory();
    }
}

async function loadBetHistory() {
    try {
        const bets = await apiFetch('history');
        if (!bets.length) {
            historyListEl.innerHTML = '<p class="sb-empty">No bets placed yet.</p>';
            return;
        }
        historyListEl.innerHTML = bets.map(b => `
            <div class="bet-history-item">
                <div class="top">
                    <span>${b.betType} – ${b.selections.length} selections</span>
                    <span class="status ${b.status}">${b.status}</span>
                </div>
                <div class="details">
                    Stake: ${b.stake} ৳ | Total odds: ${b.totalOdds.toFixed(2)} | Payout: ${b.potentialPayout.toFixed(2)} ৳
                    <br><small>${new Date(b.createdAt).toLocaleString()}</small>
                </div>
                <div class="details" style="font-size:12px;">
                    ${b.selections.map(s => `${s.label} @ ${s.odd}`).join(' | ')}
                </div>
            </div>
        `).join('');
    } catch (e) {
        showToast('Failed to load history', 'error');
        historyListEl.innerHTML = '<p class="sb-empty">Could not load history.</p>';
    }
}

// ===== PLACE BET =====
async function placeBet() {
    if (!currentUser) { showToast('Please log in', 'error'); return; }
    if (!betSlip.length) { showToast('Add selections first', 'error'); return; }
    const stake = parseFloat(stakeInput.value);
    if (stake < 20) { showToast('Minimum stake 20 ৳', 'error'); return; }
    const totalOdds = parseFloat(totalOddsEl.textContent);
    if (totalOdds <= 0) { showToast('Invalid odds combination', 'error'); return; }

    placeBtn.disabled = true;
    betStatus.textContent = 'Checking odds...';

    try {
        // Simulate odds check (in production, re-fetch from API)
        // We'll show confirmation modal with current odds.
        const payout = stake * totalOdds;
        document.getElementById('newOddsDisplay').textContent = totalOdds.toFixed(2);
        document.getElementById('newPayoutDisplay').textContent = payout.toFixed(2);
        document.getElementById('oddsConfirmModal').style.display = 'flex';

        pendingBet = { selections: betSlip, stake, betType: betTypeSelect.value, totalOdds };
        placeBtn.disabled = false;
        betStatus.textContent = '';
    } catch (e) {
        betStatus.textContent = 'Error: ' + e.message;
        placeBtn.disabled = false;
    }
}

document.getElementById('confirmBetBtn').onclick = async function() {
    document.getElementById('oddsConfirmModal').style.display = 'none';
    if (!pendingBet) return;
    placeBtn.disabled = true;
    betStatus.textContent = 'Placing bet...';
    try {
        const result = await apiFetch('place-bet', {
            method: 'POST',
            body: JSON.stringify(pendingBet)
        });
        if (result.success) {
            showToast(`Bet placed! (ID: ${result.betId})`, 'success');
            betStatus.textContent = 'Bet placed successfully!';
            userData.balance = result.newBalance;
            updateBalanceDisplay();
            clearBetSlip();
            // Reload history if we're on that tab
            if (currentTab === 'history') loadBetHistory();
        } else {
            betStatus.textContent = 'Failed: ' + (result.error || 'Unknown error');
        }
    } catch (e) {
        betStatus.textContent = 'Error: ' + e.message;
    }
    placeBtn.disabled = false;
    pendingBet = null;
};

document.getElementById('cancelBetBtn').onclick = function() {
    document.getElementById('oddsConfirmModal').style.display = 'none';
    pendingBet = null;
    betStatus.textContent = 'Bet cancelled';
};

// ===== TOAST =====
function showToast(msg, type = 'info') {
    toast.textContent = msg;
    toast.className = `toast show ${type}`;
    clearTimeout(toast._hide);
    toast._hide = setTimeout(() => toast.classList.remove('show'), 3500);
}

// ===== INIT =====
loadSports();
