// ============================================================
// sportsbook.js – 1xBet-style sportsbook frontend
// ============================================================

// ---- Firebase & Global state ----
let currentSport = 'soccer';
let selections = []; // { matchId, matchName, selection, odds, market }
let sbUser = null;

// ---- DOM refs ----
const balanceEl = document.getElementById('sportsbookBalance');
const matchesContainer = document.getElementById('sbMatchesContainer');
const slipSelections = document.getElementById('sbSlipSelections');
const totalOddsEl = document.getElementById('sbTotalOdds');
const potentialWinEl = document.getElementById('sbPotentialWin');
const stakeInput = document.getElementById('sbStake');
const placeBetBtn = document.getElementById('sbPlaceBetBtn');
const slipMessage = document.getElementById('sbSlipMessage');

// ---- Load sports list ----
function loadSports() {
    const sports = [
        { id: 'soccer', name: 'Soccer', icon: '⚽' },
        { id: 'cricket', name: 'Cricket', icon: '🏏' },
        { id: 'tennis', name: 'Tennis', icon: '🎾' }
    ];
    const sidebar = document.getElementById('sbSportsList');
    sidebar.innerHTML = sports.map(s => `
        <div class="sb-sport-item ${s.id === currentSport ? 'active' : ''}" data-sport="${s.id}" onclick="loadSport('${s.id}')">
            <span class="sport-icon">${s.icon}</span>
            ${s.name}
        </div>
    `).join('');
}

// ---- Load matches for a sport ----
async function loadSport(sport) {
    currentSport = sport;
    // Update sidebar active state
    document.querySelectorAll('.sb-sport-item').forEach(el => {
        el.classList.toggle('active', el.dataset.sport === sport);
    });
    // Update filter bar
    document.querySelectorAll('#sbFilterBar span').forEach(el => {
        el.classList.toggle('filter-active', el.textContent.trim().toLowerCase().includes(sport));
    });

    matchesContainer.innerHTML = '<div class="sb-loading">Loading matches...</div>';

    try {
        const response = await fetch(`/api/odds/${sport}?markets=h2h,totals,spreads,outrights,player_props`);
        if (!response.ok) throw new Error('Network error');
        const data = await response.json();
        if (data.success) {
            renderMatches(data.events);
        } else {
            matchesContainer.innerHTML = '<div class="sb-loading">No matches available for this sport.</div>';
        }
    } catch (error) {
        console.error('Load matches error:', error);
        matchesContainer.innerHTML = '<div class="sb-loading">Failed to load matches. Please try again.</div>';
    }
}

// ---- Render matches ----
function renderMatches(events) {
    if (!events || events.length === 0) {
        matchesContainer.innerHTML = '<div class="sb-loading">No upcoming matches.</div>';
        return;
    }

    let html = '';
    events.forEach(event => {
        const home = event.homeTeam;
        const away = event.awayTeam;
        const scores = event.scores || [];
        const homeScore = scores.find(s => s.name === home)?.score || '';
        const awayScore = scores.find(s => s.name === away)?.score || '';
        const isLive = homeScore !== '' && awayScore !== '' && !event.completed;
        const status = event.completed ? 'Finished' : (isLive ? 'Live' : 'Scheduled');

        // Get best odds for h2h market (home, draw, away)
        const bestOdds = event.bestOdds || {};
        const homeOdds = bestOdds['h2h_' + home] || 0;
        const drawOdds = bestOdds['h2h_Draw'] || 0;
        const awayOdds = bestOdds['h2h_' + away] || 0;

        const matchId = event.id;

        html += `
            <div class="sb-match-card" data-matchid="${matchId}">
                <div class="sb-match-header">
                    <span>${event.sportTitle || currentSport}</span>
                    <span class="${status === 'Live' ? 'sb-status-live' : 'sb-status-scheduled'}">${status}</span>
                </div>
                <div class="sb-match-teams">
                    <span>${home}</span>
                    <span class="sb-score">${isLive ? `${homeScore} : ${awayScore}` : ''}</span>
                    <span>${away}</span>
                </div>
                <div class="sb-odds-row">
                    ${homeOdds ? `<div class="sb-odd-btn" onclick="addSelection('${matchId}', '${home}', ${homeOdds}, 'h2h')">
                        <span class="sb-odd-label">${home}</span>
                        <span class="sb-odd-value">${homeOdds.toFixed(2)}</span>
                    </div>` : ''}
                    ${drawOdds ? `<div class="sb-odd-btn" onclick="addSelection('${matchId}', 'Draw', ${drawOdds}, 'h2h')">
                        <span class="sb-odd-label">Draw</span>
                        <span class="sb-odd-value">${drawOdds.toFixed(2)}</span>
                    </div>` : ''}
                    ${awayOdds ? `<div class="sb-odd-btn" onclick="addSelection('${matchId}', '${away}', ${awayOdds}, 'h2h')">
                        <span class="sb-odd-label">${away}</span>
                        <span class="sb-odd-value">${awayOdds.toFixed(2)}</span>
                    </div>` : ''}
                </div>
                <div class="sb-match-time">
                    ${!isLive && !event.completed ? `Scheduled: ${new Date(event.commenceTime).toLocaleString()}` : ''}
                </div>
            </div>
        `;
    });
    matchesContainer.innerHTML = html;
}

// ---- Bet Slip functions ----
function addSelection(matchId, selectionName, odds, market) {
    // Check if already added
    const exists = selections.find(s => s.matchId === matchId && s.selection === selectionName);
    if (exists) {
        showToast('Selection already added', 'error');
        return;
    }

    // For simplicity, we store match name from the DOM
    const matchCard = document.querySelector(`.sb-match-card[data-matchid="${matchId}"]`);
    const matchName = matchCard ? matchCard.querySelector('.sb-match-teams').textContent.trim().replace(/\d+:\d+/, '').trim() : 'Match';

    selections.push({
        matchId,
        matchName,
        selection: selectionName,
        odds,
        market
    });

    updateBetSlip();
    showToast(`${selectionName} added`, 'success');
}

function removeSelection(index) {
    selections.splice(index, 1);
    updateBetSlip();
}

function clearBetSlip() {
    selections = [];
    updateBetSlip();
}

function updateBetSlip() {
    if (selections.length === 0) {
        slipSelections.innerHTML = '<div class="emptyNote">No selections yet</div>';
        totalOddsEl.textContent = '0.00';
        potentialWinEl.textContent = '0.00';
        placeBetBtn.disabled = true;
        slipMessage.textContent = '';
        return;
    }

    // Calculate total odds (multiply)
    let totalOdds = selections.reduce((acc, s) => acc * s.odds, 1);
    totalOdds = Math.round(totalOdds * 100) / 100;
    totalOddsEl.textContent = totalOdds.toFixed(2);

    // Show selections
    slipSelections.innerHTML = selections.map((s, i) => `
        <div class="sb-slip-selection">
            <span>${s.matchName} - ${s.selection} (${s.odds.toFixed(2)})</span>
            <span class="remove-sel" onclick="removeSelection(${i})">✕</span>
        </div>
    `).join('');

    // Update stake and potential win
    const stake = parseFloat(stakeInput.value) || 0;
    if (stake > 0) {
        const potential = stake * totalOdds;
        potentialWinEl.textContent = potential.toFixed(2);
        placeBetBtn.disabled = false;
    } else {
        potentialWinEl.textContent = '0.00';
        placeBetBtn.disabled = true;
    }
}

// ---- Place Bet ----
async function placeBetSlip() {
    const stake = parseFloat(stakeInput.value);
    if (!stake || stake <= 0) {
        slipMessage.textContent = 'Enter a valid stake';
        return;
    }

    // Get user from Firebase
    const user = firebase.auth().currentUser;
    if (!user) {
        slipMessage.textContent = 'Please log in';
        return;
    }

    // For each selection, place a separate bet? Usually you place a single combined bet.
    // We'll place a single accumulator bet (multiply odds).
    const totalOdds = selections.reduce((acc, s) => acc * s.odds, 1);
    const potential = stake * totalOdds;

    // Build bet data
    const betData = {
        userId: user.uid,
        match: selections.map(s => s.matchName).join(' + '),
        selection: selections.map(s => s.selection).join(' + '),
        odds: totalOdds,
        stake: stake,
        sport: currentSport,
        market: 'accumulator'
    };

    try {
        const response = await fetch('/api/bet/place', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(betData)
        });
        const result = await response.json();
        if (result.success) {
            showToast('Bet placed!', 'success');
            clearBetSlip();
            // Update balance display
            refreshBalance();
        } else {
            slipMessage.textContent = result.error || 'Failed to place bet';
        }
    } catch (error) {
        console.error('Place bet error:', error);
        slipMessage.textContent = 'Network error';
    }
}

// ---- Copy Bet Slip (copies the current selections to another user) ----
async function copyBetSlip() {
    // In a real scenario, you'd select a user to copy to.
    // For demo, we just alert.
    alert('Copy feature: select a user to copy this bet slip to.');
    // Actually you'd call /api/bet/copy with a sourceBetId (which we don't have)
    // We'll implement a simplified version: just copy the selections to another user (user ID prompt)
    const targetUserId = prompt('Enter the UID of the user to copy this bet to:');
    if (!targetUserId) return;
    // For now, we don't have a saved bet ID, so we'll create a new bet directly.
    // Better: create a bet first, then copy it.
    showToast('Copy feature needs a source bet ID. Place a bet first.', 'error');
}

// ---- Sell Bet (cashout) ----
async function sellBet() {
    // Get bet ID from user input or history
    const betId = prompt('Enter the bet ID to sell (cashout):');
    if (!betId) return;
    const sellAmount = prompt('Enter amount to sell (cashout amount):');
    if (!sellAmount || isNaN(sellAmount)) return;

    const user = firebase.auth().currentUser;
    if (!user) { showToast('Please log in', 'error'); return; }

    try {
        const response = await fetch('/api/bet/sell', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ betId, userId: user.uid, sellAmount: parseFloat(sellAmount) })
        });
        const result = await response.json();
        if (result.success) {
            showToast('Bet sold!', 'success');
            refreshBalance();
        } else {
            showToast(result.error || 'Failed to sell', 'error');
        }
    } catch (error) {
        showToast('Network error', 'error');
    }
}

// ---- Refresh balance ----
async function refreshBalance() {
    const user = firebase.auth().currentUser;
    if (user) {
        const doc = await db.collection('users').doc(user.uid).get();
        if (doc.exists) {
            const balance = doc.data().balance || 0;
            balanceEl.textContent = balance.toFixed(2) + ' ৳';
        }
    }
}

// ---- Logout ----
function logoutSportsbook() {
    firebase.auth().signOut().then(() => {
        window.location.href = '/';
    });
}

// ---- Toast (reuse from main) ----
function showToast(msg, type = 'info') {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.className = `toast show ${type}`;
    clearTimeout(window.toastTimer);
    window.toastTimer = setTimeout(() => { t.className = 'toast'; }, 3000);
}

// ---- Event listeners ----
stakeInput.addEventListener('input', updateBetSlip);

// ---- Firebase Auth listener ----
firebase.auth().onAuthStateChanged((user) => {
    if (user) {
        sbUser = user;
        refreshBalance();
        loadSports();
        loadSport('soccer');
    } else {
        // Redirect to login or show message
        document.body.innerHTML = '<div style="text-align:center;padding:50px;color:var(--gold);"><h2>Please log in to access the sportsbook</h2><a href="/" style="color:var(--gold);">Go to Home</a></div>';
    }
});

// ---- Initial load ----
document.addEventListener('DOMContentLoaded', () => {
    // If Firebase not ready, wait
    if (typeof firebase === 'undefined') {
        setTimeout(() => location.reload(), 2000);
    }
});
