// ============================================================
// sportsbook.js – Full client with all features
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
let pendingBet = null;
let loadedBetData = null;
let currentTab = 'prematch';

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
        if (sports.length === 0) {
            sportListEl.innerHTML = '<div class="sb-empty">No sports available</div>';
            return;
        }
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
        events = data || [];
        document.getElementById('sbEventCount').textContent = events.length + ' events';
        renderEvents(events);
    } catch (e) {
        showToast('Failed to load events', 'error');
        events = [];
        renderEvents([]);
    }
}

function renderEvents(events) {
    if (!events.length) {
        eventListEl.innerHTML = '<div class="sb-empty">No events available</div>';
        return;
    }
    eventListEl.innerHTML = events.map(ev => {
        const h2h = ev.odds.find(m => m.key === 'h2h');
        const homeOdd = h2h?.outcomes.find(o => o.name === ev.homeTeam)?.price || '-';
        const awayOdd = h2h?.outcomes.find(o => o.name === ev.awayTeam)?.price || '-';
        const drawOdd = h2h?.outcomes.find(o => o.name === 'Draw')?.price || '-';

        return `
            <div class="sb-event-card" data-event="${ev.id}">
                <div class="sb-event-info">
                    <div class="teams" onclick="openEventDetail('${ev.id}')">
                        ${ev.awayTeam} vs ${ev.homeTeam}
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
                    <button class="expand-toggle" onclick="event.stopPropagation();toggleExpand('${ev.id}')"><i class="fas fa-plus-circle"></i></button>
                </div>
                <div class="sb-expanded-markets" id="expand_${ev.id}"></div>
            </div>
        `;
    }).join('');
}

function isSelected(eventId, marketKey, team) {
    return betSlip.some(s => s.eventId === eventId && s.marketKey === marketKey && s.team === team);
}

// ===== EXPAND / COLLAPSE (in-line markets) =====
function toggleExpand(eventId) {
    const container = document.getElementById(`expand_${eventId}`);
    if (!container) return;
    const isOpen = container.classList.contains('open');
    if (isOpen) {
        container.classList.remove('open');
        container.innerHTML = '';
        return;
    }
    // Close others
    document.querySelectorAll('.sb-expanded-markets.open').forEach(el => {
        el.classList.remove('open');
        el.innerHTML = '';
    });
    container.classList.add('open');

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

// ===== EVENT DETAIL MODAL (full markets) =====
function openEventDetail(eventId) {
    const ev = events.find(e => e.id === eventId);
    if (!ev) return;
    document.getElementById('eventDetailTitle').textContent = `${ev.awayTeam} vs ${ev.homeTeam}`;
    let html = '';
    ev.odds.forEach(market => {
        const marketName = market.key.toUpperCase();
        html += `<div style="margin:8px 0;background:var(--bg-panel2);border-radius:6px;padding:10px;">`;
        html += `<h4 style="color:var(--gold);margin:0 0 6px;">${marketName}</h4>`;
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
    document.getElementById('eventDetailMarkets').innerHTML = html;
    document.getElementById('eventDetailModal').style.display = 'flex';
}

function closeEventDetail() {
    document.getElementById('eventDetailModal').style.display = 'none';
}

// ===== TABS: Pre‑match / Live =====
function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll('.sb-tab').forEach(el => {
        el.classList.toggle('active', el.dataset.tab === tab);
    });
    // For live, we could filter events by status if available.
    // Here we just show all events, but you can add logic later.
    if (tab === 'live') {
        // For demo, show a message
        document.getElementById('sbEventCount').textContent = 'Live events not available yet';
        eventListEl.innerHTML = '<div class="sb-empty">Live events coming soon. Check pre‑match.</div>';
    } else {
        loadEvents(selectedSport);
    }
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
    updateHighlights();
}

function removeSelection(index) {
    betSlip.splice(index, 1);
    renderBetSlip();
    updatePayout();
    updateHighlights();
}

function clearBetSlip() {
    betSlip = [];
    renderBetSlip();
    updatePayout();
    updateHighlights();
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

function updateHighlights() {
    document.querySelectorAll('.sb-odd-btn').forEach(el => el.classList.remove('selected'));
    betSlip.forEach(s => {
        const btn = document.querySelector(`.sb-odd-btn[data-event="${s.eventId}"][data-team="${s.team}"]`);
        if (btn) btn.classList.add('selected');
    });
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

// ===== PLACE BY CODE =====
function openPlaceByCodeModal() {
    document.getElementById('placeByCodeModal').style.display = 'flex';
    document.getElementById('loadedBetInfo').style.display = 'none';
    document.getElementById('codeBetStatus').textContent = '';
    document.getElementById('betCodeInput').value = '';
}
function closePlaceByCodeModal() {
    document.getElementById('placeByCodeModal').style.display = 'none';
}

async function loadBetByCode() {
    const code = document.getElementById('betCodeInput').value.trim().toUpperCase();
    if (!code || code.length !== 5) {
        document.getElementById('codeBetStatus').textContent = 'Enter a valid 5‑character code.';
        return;
    }
    document.getElementById('codeBetStatus').textContent = 'Loading...';
    try {
        const data = await apiFetch(`get-bet?code=${code}`);
        if (data.error) {
            document.getElementById('codeBetStatus').textContent = data.error;
            return;
        }
        loadedBetData = data;
        // Show selections
        let html = `<div style="font-weight:700;">Bet type: ${data.betType} | Odds: ${data.totalOdds}</div>`;
        html += '<div style="margin:6px 0;">Selections:</div>';
        data.selections.forEach(s => {
            html += `<div style="font-size:13px;padding:4px 0;border-bottom:1px solid var(--border);">${s.label} @ ${s.odd}</div>`;
        });
        document.getElementById('loadedBetDetails').innerHTML = html;
        document.getElementById('codeStakeInput').value = data.stake || 20;
        document.getElementById('loadedBetInfo').style.display = 'block';
        document.getElementById('codeBetStatus').textContent = '';
    } catch (e) {
        document.getElementById('codeBetStatus').textContent = 'Error loading bet: ' + e.message;
    }
}

async function placeBetByCode() {
    if (!loadedBetData) { showToast('Load a bet first', 'error'); return; }
    const stake = parseFloat(document.getElementById('codeStakeInput').value);
    if (stake < 20) { showToast('Minimum stake 20 ৳', 'error'); return; }
    document.getElementById('codeBetStatus').textContent = 'Placing...';
    try {
        const result = await apiFetch('place-by-code', {
            method: 'POST',
            body: JSON.stringify({ code: loadedBetData.code, stake })
        });
        if (result.success) {
            showBetCodeModal(result.code);
            showToast(`Bet placed! Code: ${result.code}`, 'success');
            userData.balance = result.newBalance;
            updateBalanceDisplay();
            closePlaceByCodeModal();
        } else {
            document.getElementById('codeBetStatus').textContent = 'Failed: ' + (result.error || 'Unknown error');
        }
    } catch (e) {
        document.getElementById('codeBetStatus').textContent = 'Error: ' + e.message;
    }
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
        if (!bets || !bets.length) {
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
