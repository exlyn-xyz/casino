// ============================================================
// sportsbook.js – Full client with all markets and history
// ============================================================

// Firebase setup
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

// State
let currentUser = null;
let userData = null;
let selectedSport = 'soccer_epl';
let events = [];
let betSlip = [];
let expandedEventId = null;
let pendingBet = null;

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

// ===== SPORT ICONS =====
const sportIcons = {
    'soccer': '⚽',
    'football': '⚽',
    'basketball': '🏀',
    'baseball': '⚾',
    'icehockey': '🏒',
    'tennis': '🎾',
    'cricket': '🏏',
    'rugby': '🏉',
    'golf': '⛳',
    'mma': '🥊',
    'boxing': '🥊',
    'volleyball': '🏐',
    'handball': '🤾',
    'darts': '🎯',
    'snooker': '🎱',
    'default': '🏆'
};
function getSportIcon(sportKey) {
    const base = sportKey.split('_')[0];
    return sportIcons[base] || sportIcons.default;
}
function getSportDisplayName(key) {
    const names = {
        'soccer_epl': 'Premier League',
        'soccer_spain_la_liga': 'La Liga',
        'soccer_germany_bundesliga': 'Bundesliga',
        'soccer_italy_serie_a': 'Serie A',
        'soccer_france_ligue_one': 'Ligue 1',
        'basketball_nba': 'NBA',
        'basketball_euroleague': 'EuroLeague',
        'tennis_atp': 'ATP Tennis',
        'tennis_wta': 'WTA Tennis',
        'cricket_ipl': 'IPL',
        'cricket_international': 'International Cricket',
    };
    return names[key] || key.replace(/_/g, ' ').toUpperCase();
}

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
                ${getSportDisplayName(s.key)}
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
    document.getElementById('sbSportTitle').textContent = getSportDisplayName(sportKey);
    loadEvents(sportKey);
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
        const h2h = ev.odds.find(m => m.key === 'h2h');
        const spreads = ev.odds.find(m => m.key === 'spreads');
        const totals = ev.odds.find(m => m.key === 'totals');

        const homeOdd = h2h?.outcomes.find(o => o.name === ev.homeTeam)?.price || '-';
        const awayOdd = h2h?.outcomes.find(o => o.name === ev.awayTeam)?.price || '-';
        const drawOdd = h2h?.outcomes.find(o => o.name === 'Draw')?.price || '-';

        return `
            <div class="sb-event-card" data-event="${ev.id}">
                <div class="sb-event-info" style="flex:1;">
                    <div class="teams">
                        <span style="cursor:pointer;" onclick="toggleExpand('${ev.id}')">
                            <i class="fas fa-chevron-down" id="expandIcon_${ev.id}"></i>
                            ${ev.awayTeam} vs ${ev.homeTeam}
                        </span>
                    </div>
                    <div class="league">${ev.sportKey}</div>
                </div>
                <div class="sb-odds-group">
                    <button class="sb-odd-btn ${isSelected(ev.id, 'h2h', ev.homeTeam) ? 'selected' : ''}" 
                            onclick="addSelection('${ev.id}','${ev.homeTeam}','h2h',${homeOdd},'${ev.homeTeam}')">${homeOdd}</button>
                    <button class="sb-odd-btn ${isSelected(ev.id, 'h2h', 'Draw') ? 'selected' : ''}" 
                            onclick="addSelection('${ev.id}','Draw','h2h',${drawOdd},'Draw')">${drawOdd}</button>
                    <button class="sb-odd-btn ${isSelected(ev.id, 'h2h', ev.awayTeam) ? 'selected' : ''}" 
                            onclick="addSelection('${ev.id}','${ev.awayTeam}','h2h',${awayOdd},'${ev.awayTeam}')">${awayOdd}</button>
                    <button class="expand-toggle" onclick="toggleExpand('${ev.id}')"><i class="fas fa-plus-circle"></i></button>
                </div>
                <div class="sb-expanded-markets" id="expand_${ev.id}"></div>
            </div>
        `;
    }).join('');
}

function isSelected(eventId, marketKey, team) {
    return betSlip.some(s => s.eventId === eventId && s.marketKey === marketKey && s.team === team);
}

// ===== EXPAND / COLLAPSE =====
function toggleExpand(eventId) {
    const container = document.getElementById(`expand_${eventId}`);
    if (!container) return;
    const isOpen = container.classList.contains('open');
    if (isOpen) {
        container.classList.remove('open');
        container.innerHTML = '';
        document.getElementById(`expandIcon_${eventId}`).className = 'fas fa-chevron-down';
        return;
    }
    document.querySelectorAll('.sb-expanded-markets.open').forEach(el => {
        el.classList.remove('open');
        el.innerHTML = '';
    });
    document.querySelectorAll('.expand-toggle i').forEach(icon => {
        icon.className = 'fas fa-chevron-down';
    });
    container.classList.add('open');
    document.getElementById(`expandIcon_${eventId}`).className = 'fas fa-chevron-up';

    const ev = events.find(e => e.id === eventId);
    if (!ev) return;
    let html = '';
    ev.odds.forEach(market => {
        const marketName = market.key.toUpperCase();
        html += `<div class="sb-market-group"><h5>${marketName}</h5>`;
        market.outcomes.forEach(outcome => {
            const label = outcome.name;
            const price = outcome.price;
            if (price) {
                const selected = isSelected(eventId, market.key, label);
                html += `<button class="sb-odd-btn ${selected ? 'selected' : ''}" 
                                onclick="addSelection('${eventId}','${label}','${market.key}',${price},'${label}')">${label} ${price}</button>`;
            }
        });
        html += `</div>`;
    });
    container.innerHTML = html;
}

// ===== BET SLIP =====
function addSelection(eventId, label, marketKey, odd, team) {
    if (!currentUser) { showToast('Please log in', 'error'); return; }
    if (odd === '-' || odd <= 0) { showToast('No valid odds', 'error'); return; }
    const existing = betSlip.findIndex(s => s.eventId === eventId && s.marketKey === marketKey && s.team === team);
    if (existing !== -1) {
        removeSelection(existing);
        return;
    }
    betSlip.push({ eventId, label, marketKey, odd, team });
    renderBetSlip();
    updatePayout();
    // Update UI highlights
    document.querySelectorAll('.sb-odd-btn').forEach(btn => btn.classList.remove('selected'));
    betSlip.forEach(s => {
        const btn = document.querySelector(`.sb-odd-btn[data-event="${s.eventId}"][data-team="${s.team}"]`);
        if (btn) btn.classList.add('selected');
    });
}

function removeSelection(index) {
    betSlip.splice(index, 1);
    renderBetSlip();
    updatePayout();
    document.querySelectorAll('.sb-odd-btn').forEach(btn => btn.classList.remove('selected'));
    betSlip.forEach(s => {
        const btn = document.querySelector(`.sb-odd-btn[data-event="${s.eventId}"][data-team="${s.team}"]`);
        if (btn) btn.classList.add('selected');
    });
}

function clearBetSlip() {
    betSlip = [];
    renderBetSlip();
    updatePayout();
    document.querySelectorAll('.sb-odd-btn').forEach(el => el.classList.remove('selected'));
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
    if (betSlip.length === 0) totalOdds = 0;
    else if (type === 'single' && betSlip.length === 1) totalOdds = betSlip[0].odd;
    else if (type === 'double' && betSlip.length >= 2) totalOdds = betSlip.reduce((a, b) => a * b.odd, 1);
    else if (type === 'triple' && betSlip.length >= 3) totalOdds = betSlip.reduce((a, b) => a * b.odd, 1);
    else if (type === 'accumulator' && betSlip.length >= 2) totalOdds = betSlip.reduce((a, b) => a * b.odd, 1);
    else totalOdds = 0;

    if (totalOdds < 1.01) totalOdds = 0;
    totalOddsEl.textContent = totalOdds.toFixed(2);
    const payout = stake * totalOdds;
    potentialPayoutEl.textContent = payout.toFixed(2);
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
    betStatus.textContent = 'Verifying odds...';

    try {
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
            // Show bet code
            showBetCodeModal(result.code);
            showToast(`Bet placed! Code: ${result.code}`, 'success');
            betStatus.textContent = `Bet placed (${result.code})`;
            userData.balance = result.newBalance;
            updateBalanceDisplay();
            clearBetSlip();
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

// ===== BET CODE MODAL =====
function showBetCodeModal(code) {
    document.getElementById('betCodeDisplay').textContent = code;
    document.getElementById('betCodeModal').style.display = 'flex';
}
function closeBetCodeModal() {
    document.getElementById('betCodeModal').style.display = 'none';
}

// ===== BET HISTORY =====
function toggleHistory() {
    const modal = document.getElementById('historyModal');
    if (modal.style.display === 'flex') {
        modal.style.display = 'none';
    } else {
        modal.style.display = 'flex';
        loadHistory();
    }
}
function closeHistory() {
    document.getElementById('historyModal').style.display = 'none';
}

async function loadHistory() {
    const filter = document.getElementById('historyFilter').value;
    const listEl = document.getElementById('historyList');
    listEl.innerHTML = '<p class="sb-empty">Loading...</p>';
    try {
        const bets = await apiFetch(`history?status=${filter}`);
        if (!bets.length) {
            listEl.innerHTML = '<p class="sb-empty">No bets found</p>';
            return;
        }
        listEl.innerHTML = bets.map(b => `
            <div style="background:var(--bg-panel2);border:1px solid var(--border);border-radius:6px;padding:10px;margin-bottom:6px;">
                <div style="display:flex;justify-content:space-between;">
                    <span><strong>${b.betType}</strong> - ${b.selections.length} selections</span>
                    <span style="color:${b.status === 'settled' ? 'var(--green)' : b.status === 'pending' ? 'var(--gold)' : 'var(--text-muted)'};">${b.status}</span>
                </div>
                <div style="font-size:13px;color:var(--text-muted);">
                    Code: <span style="color:var(--gold);font-weight:700;">${b.code || 'N/A'}</span> | 
                    Stake: ${b.stake} ৳ | Odds: ${b.totalOdds.toFixed(2)} | Payout: ${b.potentialPayout.toFixed(2)} ৳
                </div>
                <div style="font-size:12px;color:var(--text-muted);">${new Date(b.createdAt).toLocaleString()}</div>
            </div>
        `).join('');
    } catch (e) {
        listEl.innerHTML = '<p class="sb-empty">Failed to load history</p>';
        showToast('Error loading history', 'error');
    }
}

// ===== TOAST =====
function showToast(msg, type = 'info') {
    toast.textContent = msg;
    toast.className = `toast show ${type}`;
    clearTimeout(toast._hide);
    toast._hide = setTimeout(() => toast.classList.remove('show'), 3500);
}

// ===== INIT =====
loadSports();
