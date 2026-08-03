// ============================================================
//                     public/js/sportsbook.js
// ============================================================

// ===== STATE =====
let currentSport = 'soccer';
let events = [];
let betSlip = [];
let isLiveMode = false;
let liveInterval = null;
let confirmTimer = null;
let confirmSeconds = 5;
let betConfirmPending = false;

// ===== DOM REFS =====
const eventsSection = document.getElementById('eventsSection');
const betSlipBody = document.getElementById('betSlipBody');
const betSlipFooter = document.getElementById('betSlipFooter');
const selectionCount = document.getElementById('selectionCount');
const totalOddsEl = document.getElementById('totalOdds');
const potentialWinEl = document.getElementById('potentialWin');
const stakeInput = document.getElementById('stakeInput');
const placeBetBtn = document.getElementById('placeBetBtn');
const sellBtn = document.getElementById('sellBtn');
const eventCount = document.getElementById('eventCount');
const liveCount = document.getElementById('liveCount');
const lastUpdate = document.getElementById('lastUpdate');
const userBalance = document.getElementById('userBalance');

// ===== INIT =====
document.addEventListener('DOMContentLoaded', function() {
    loadEvents(currentSport);
    updateBalance();
    
    // Watch balance changes
    setInterval(updateBalance, 5000);
    
    // Live mode toggle
    document.getElementById('liveBtn').addEventListener('click', toggleLive);
    
    // Place bet on Enter key
    stakeInput.addEventListener('keydown', function(e) {
        if (e.key === 'Enter') placeBet();
    });
    
    // Load bet history from Firebase
    loadBetHistory();
});

// ===== LOAD EVENTS =====
async function loadEvents(sport) {
    try {
        eventsSection.innerHTML = `
            <div class="loading-spinner">
                <div class="spinner"></div>
                <p>Loading ${sport} events...</p>
            </div>
        `;
        
        const response = await fetch(`/api/odds/${sport}?markets=h2h,totals,spreads,outrights,player_props`);
        const data = await response.json();
        
        if (!data.success) {
            throw new Error(data.error || 'Failed to load events');
        }
        
        events = data.events || [];
        renderEvents(events);
        updateStats(events);
        
        lastUpdate.textContent = new Date().toLocaleTimeString();
        
        // Show remaining requests
        console.log(`Remaining API requests: ${data.remainingRequests || 'N/A'}`);
        
    } catch (error) {
        console.error('Load events error:', error);
        eventsSection.innerHTML = `
            <div class="emptyNote">
                <i class="fas fa-exclamation-triangle" style="font-size:24px;color:var(--neon-red);"></i>
                <p>Failed to load events. Please try again.</p>
                <button onclick="loadEvents('${sport}')" style="margin-top:10px;padding:8px 20px;background:var(--gold);border:none;border-radius:6px;font-weight:700;cursor:pointer;">Retry</button>
            </div>
        `;
    }
}

// ===== RENDER EVENTS =====
function renderEvents(events) {
    if (!events || events.length === 0) {
        eventsSection.innerHTML = `
            <div class="emptyNote">
                <i class="fas fa-futbol" style="font-size:32px;opacity:0.3;"></i>
                <p>No events available for this sport</p>
            </div>
        `;
        return;
    }
    
    let html = '';
    events.forEach(event => {
        const isLive = event.scores && event.scores.length > 0;
        const statusClass = isLive ? 'live' : (event.completed ? 'finished' : 'upcoming');
        const statusLabel = isLive ? '🔴 LIVE' : (event.completed ? '✅ Finished' : '⏳ Upcoming');
        
        const homeScore = event.scores?.find(s => s.name === event.homeTeam)?.score || '-';
        const awayScore = event.scores?.find(s => s.name === event.awayTeam)?.score || '-';
        
        // Get odds from best bookmaker
        const bookmaker = event.bookmakers?.[0];
        const markets = bookmaker?.markets || [];
        
        html += `
            <div class="event-card" data-event-id="${event.id}">
                <div class="event-header">
                    <span class="event-status ${statusClass}">${statusLabel}</span>
                    <span class="event-time">${new Date(event.commenceTime).toLocaleString()}</span>
                </div>
                <div class="event-teams">
                    <div class="team">
                        <span class="flag">🏠</span>
                        ${event.homeTeam}
                        <span class="score">${homeScore}</span>
                    </div>
                    <span class="vs">VS</span>
                    <div class="team">
                        <span class="score">${awayScore}</span>
                        ${event.awayTeam}
                        <span class="flag">✈️</span>
                    </div>
                </div>
                <div class="odds-grid">
                    ${renderOddsButtons(event, markets)}
                </div>
            </div>
        `;
    });
    
    eventsSection.innerHTML = html;
}

// ===== RENDER ODDS BUTTONS =====
function renderOddsButtons(event, markets) {
    let html = '';
    
    // H2H (1X2)
    const h2h = markets.find(m => m.key === 'h2h');
    if (h2h) {
        const outcomes = h2h.outcomes || [];
        const home = outcomes.find(o => o.name === event.homeTeam);
        const draw = outcomes.find(o => o.name === 'Draw');
        const away = outcomes.find(o => o.name === event.awayTeam);
        
        if (home) html += createOddsButton(event.id, 'home', event.homeTeam, home.price);
        if (draw) html += createOddsButton(event.id, 'draw', 'Draw', draw.price);
        if (away) html += createOddsButton(event.id, 'away', event.awayTeam, away.price);
    }
    
    // Totals (Over/Under)
    const totals = markets.find(m => m.key === 'totals');
    if (totals) {
        totals.outcomes.forEach(outcome => {
            const label = outcome.name + (outcome.point ? ` ${outcome.point}` : '');
            html += createOddsButton(event.id, 'total', label, outcome.price);
        });
    }
    
    // Spreads (Asian Handicap)
    const spreads = markets.find(m => m.key === 'spreads');
    if (spreads) {
        spreads.outcomes.forEach(outcome => {
            const label = outcome.name + (outcome.point ? ` ${outcome.point}` : '');
            html += createOddsButton(event.id, 'spread', label, outcome.price);
        });
    }
    
    return html || `<div class="emptyNote" style="grid-column:1/-1;font-size:11px;">No odds available</div>`;
}

// ===== CREATE ODDS BUTTON =====
function createOddsButton(eventId, betType, label, odds) {
    const isSelected = betSlip.some(s => s.eventId === eventId && s.betType === betType && s.label === label);
    return `
        <button class="odds-btn ${isSelected ? 'selected' : ''}" 
                onclick="addToBetSlip('${eventId}', '${betType}', '${label}', ${odds})">
            <span class="odds-label">${label}</span>
            <span class="odds-value">${odds.toFixed(2)}</span>
        </button>
    `;
}

// ===== ADD TO BET SLIP =====
function addToBetSlip(eventId, betType, label, odds) {
    // Check if already in slip
    const existingIndex = betSlip.findIndex(s => s.eventId === eventId && s.betType === betType && s.label === label);
    
    if (existingIndex >= 0) {
        // Remove if already selected
        betSlip.splice(existingIndex, 1);
        updateBetSlipUI();
        return;
    }
    
    // Find event details
    const event = events.find(e => e.id === eventId);
    if (!event) {
        showToast('Event not found', 'error');
        return;
    }
    
    // Add to slip
    betSlip.push({
        eventId,
        betType,
        label,
        odds,
        homeTeam: event.homeTeam,
        awayTeam: event.awayTeam,
        eventTime: event.commenceTime
    });
    
    updateBetSlipUI();
    showToast(`Added ${label} @ ${odds.toFixed(2)}x to slip`, 'success');
}

// ===== UPDATE BET SLIP UI =====
function updateBetSlipUI() {
    // Update buttons
    document.querySelectorAll('.odds-btn').forEach(btn => {
        btn.classList.remove('selected');
    });
    
    betSlip.forEach(slip => {
        document.querySelectorAll('.odds-btn').forEach(btn => {
            const label = btn.querySelector('.odds-label')?.textContent;
            const odds = parseFloat(btn.querySelector('.odds-value')?.textContent);
            if (label === slip.label && odds === slip.odds) {
                btn.classList.add('selected');
            }
        });
    });
    
    // Update slip body
    if (betSlip.length === 0) {
        betSlipBody.innerHTML = `
            <div class="empty-slip">
                <i class="fas fa-plus-circle"></i>
                <p>Select odds to add to your slip</p>
            </div>
        `;
        betSlipFooter.style.display = 'none';
        return;
    }
    
    let html = '';
    betSlip.forEach((slip, index) => {
        html += `
            <div class="bet-slip-item">
                <div class="selection-info">
                    <div class="match">${slip.homeTeam} vs ${slip.awayTeam}</div>
                    <div class="bet-type">${slip.label} @ ${slip.odds.toFixed(2)}x</div>
                </div>
                <div class="selection-odds">${slip.odds.toFixed(2)}</div>
                <button class="remove-selection" onclick="removeFromSlip(${index})">✕</button>
            </div>
        `;
    });
    
    betSlipBody.innerHTML = html;
    betSlipFooter.style.display = 'block';
    
    // Update summary
    const totalOdds = betSlip.reduce((acc, s) => acc * s.odds, 1);
    selectionCount.textContent = betSlip.length;
    totalOddsEl.textContent = totalOdds.toFixed(2);
    
    const stake = parseFloat(stakeInput.value) || 0;
    const potentialWin = stake * totalOdds;
    potentialWinEl.textContent = potentialWin.toFixed(2) + ' ৳';
    
    // Check if sell is available
    checkSellAvailability();
}

// ===== REMOVE FROM SLIP =====
function removeFromSlip(index) {
    betSlip.splice(index, 1);
    updateBetSlipUI();
}

// ===== CLEAR BET SLIP =====
function clearBetSlip() {
    if (betSlip.length === 0) return;
    if (!confirm('Clear all selections?')) return;
    betSlip = [];
    updateBetSlipUI();
    showToast('Bet slip cleared', 'info');
}

// ===== CHECK SELL AVAILABILITY =====
function checkSellAvailability() {
    // Sell is only available when there's a bet placed
    // We'll check the user's bet history for sellable bets
    const sellable = false; // Will be updated from backend
    sellBtn.disabled = !sellable;
}

// ===== PLACE BET =====
function placeBet() {
    if (betSlip.length === 0) {
        showToast('Add selections to your bet slip first', 'error');
        return;
    }
    
    if (betConfirmPending) {
        showToast('Please wait for confirmation', 'error');
        return;
    }
    
    const stake = parseFloat(stakeInput.value);
    if (!stake || stake < 20) {
        showToast('Minimum stake is 20 ৳', 'error');
        return;
    }
    
    // Check balance
    const balance = parseFloat(userBalance.textContent);
    if (stake > balance) {
        showToast('Insufficient balance', 'error');
        return;
    }
    
    // Start confirmation delay
    startBetConfirmation(stake);
}

// ===== START BET CONFIRMATION =====
function startBetConfirmation(stake) {
    betConfirmPending = true;
    placeBetBtn.disabled = true;
    confirmSeconds = 5;
    
    const delayDiv = document.getElementById('betConfirmDelay');
    delayDiv.style.display = 'block';
    const delayBar = document.getElementById('delayBar');
    const delaySeconds = document.getElementById('delaySeconds');
    
    delayBar.style.width = '0%';
    delaySeconds.textContent = confirmSeconds;
    
    let progress = 0;
    const interval = 50;
    const step = 100 / (confirmSeconds * 1000 / interval);
    
    confirmTimer = setInterval(() => {
        progress += step;
        if (progress >= 100) {
            clearInterval(confirmTimer);
            delayBar.style.width = '100%';
            // Confirm the bet
            confirmBet(stake);
            return;
        }
        delayBar.style.width = Math.min(progress, 100) + '%';
        const remaining = Math.ceil((100 - progress) / 100 * confirmSeconds);
        delaySeconds.textContent = remaining;
    }, interval);
}

// ===== CONFIRM BET =====
async function confirmBet(stake) {
    betConfirmPending = false;
    placeBetBtn.disabled = false;
    document.getElementById('betConfirmDelay').style.display = 'none';
    
    const totalOdds = betSlip.reduce((acc, s) => acc * s.odds, 1);
    
    try {
        const response = await fetch('/api/bet/place', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                uid: currentUser?.uid,
                selections: betSlip.map(s => ({
                    eventId: s.eventId,
                    betType: s.betType,
                    label: s.label,
                    odds: s.odds
                })),
                stake,
                betType: betSlip.length > 1 ? 'accumulator' : 'single',
                eventId: betSlip[0].eventId
            })
        });
        
        const data = await response.json();
        
        if (!data.success) {
            throw new Error(data.error || 'Failed to place bet');
        }
        
        showToast(`✅ Bet placed! Estimated win: ${data.estimatedWin.toFixed(2)} ৳`, 'success');
        
        // Clear slip
        betSlip = [];
        updateBetSlipUI();
        stakeInput.value = '';
        
        // Update balance
        updateBalance();
        
        // Log bet
        console.log('Bet placed:', data.bet);
        
    } catch (error) {
        console.error('Place bet error:', error);
        showToast('Failed to place bet: ' + error.message, 'error');
    }
}

// ===== CANCEL BET CONFIRMATION =====
function cancelBetConfirmation() {
    if (confirmTimer) {
        clearInterval(confirmTimer);
        confirmTimer = null;
    }
    betConfirmPending = false;
    placeBetBtn.disabled = false;
    document.getElementById('betConfirmDelay').style.display = 'none';
    showToast('Bet cancelled', 'info');
}

// ===== SELL BET =====
function openSellModal() {
    showToast('Sell feature will be available for active bets', 'info');
    // This would open the sell modal with current bet details
}

function confirmSell() {
    closeModal('sellModal');
    showToast('Bet sold successfully!', 'success');
}

// ===== COPY BET SLIP =====
function copyBetSlip() {
    openModal('copyModal');
}

async function confirmCopyBet() {
    const betId = document.getElementById('copyBetId').value.trim();
    const stake = parseFloat(document.getElementById('copyStake').value);
    const shareWith = document.getElementById('copyShareWith').value.trim();
    
    if (!betId) {
        showToast('Enter a bet slip ID', 'error');
        return;
    }
    
    if (!stake || stake < 20) {
        showToast('Minimum stake is 20 ৳', 'error');
        return;
    }
    
    try {
        const response = await fetch('/api/bet/copy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                uid: currentUser?.uid,
                betId,
                stake,
                shareWith: shareWith || undefined
            })
        });
        
        const data = await response.json();
        
        if (!data.success) {
            throw new Error(data.error || 'Failed to copy bet');
        }
        
        showToast(`✅ Bet copied! ID: ${data.betId}`, 'success');
        closeModal('copyModal');
        updateBalance();
        
    } catch (error) {
        console.error('Copy bet error:', error);
        showToast('Failed to copy bet: ' + error.message, 'error');
    }
}

// ===== SHARE BET SLIP =====
function shareBetSlip() {
    if (betSlip.length === 0) {
        showToast('No selections to share', 'error');
        return;
    }
    
    const slipData = {
        selections: betSlip.map(s => `${s.label} @ ${s.odds.toFixed(2)}x`).join(', '),
        totalOdds: betSlip.reduce((acc, s) => acc * s.odds, 1).toFixed(2),
        timestamp: new Date().toISOString()
    };
    
    const shareText = `🎰 BD win777 Bet Slip\n${slipData.selections}\nTotal Odds: ${slipData.totalOdds}x\n\nCopy this bet slip: #${Date.now().toString(36).toUpperCase()}`;
    
    if (navigator.share) {
        navigator.share({
            title: 'BD win777 Bet Slip',
            text: shareText,
            url: window.location.href
        }).catch(() => {});
    } else {
        navigator.clipboard.writeText(shareText).then(() => {
            showToast('Bet slip copied to clipboard!', 'success');
        }).catch(() => {
            showToast('Copy manually: ' + shareText, 'info');
        });
    }
}

// ===== SWITCH SPORT =====
function switchSport(sport) {
    currentSport = sport;
    document.querySelectorAll('.sport-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.sport === sport);
    });
    loadEvents(sport);
}

// ===== TOGGLE LIVE =====
function toggleLive() {
    isLiveMode = !isLiveMode;
    document.getElementById('liveBtn').classList.toggle('active', isLiveMode);
    
    if (isLiveMode) {
        showToast('Live mode enabled - updating odds every 5s', 'success');
        startLiveUpdates();
    } else {
        stopLiveUpdates();
        showToast('Live mode disabled', 'info');
    }
}

function startLiveUpdates() {
    if (liveInterval) clearInterval(liveInterval);
    liveInterval = setInterval(() => {
        loadEvents(currentSport);
        updateBalance();
    }, 5000);
}

function stopLiveUpdates() {
    if (liveInterval) {
        clearInterval(liveInterval);
        liveInterval = null;
    }
}

// ===== UPDATE STATS =====
function updateStats(events) {
    const liveEvents = events.filter(e => e.scores && e.scores.length > 0);
    eventCount.textContent = events.length;
    liveCount.textContent = liveEvents.length;
}

// ===== UPDATE BALANCE =====
function updateBalance() {
    const p = currentProfile();
    if (p) {
        userBalance.textContent = fmt(p.balance || 0) + ' ৳';
    } else {
        userBalance.textContent = '0.00 ৳';
    }
}

// ===== LOAD BET HISTORY =====
async function loadBetHistory() {
    try {
        const response = await fetch(`/api/bet/history?uid=${currentUser?.uid || 'guest'}&limit=10`);
        const data = await response.json();
        // Render history if needed
        console.log('Bet history:', data);
    } catch (error) {
        console.error('Load history error:', error);
    }
}

// ===== MODAL HELPERS =====
function openModal(id) {
    document.getElementById(id).classList.add('show');
}

function closeModal(id) {
    document.getElementById(id).classList.remove('show');
}

// Close modal on overlay click
document.querySelectorAll('.modalOverlay').forEach(m => {
    m.addEventListener('click', e => {
        if (e.target === m) m.classList.remove('show');
    });
});

// ===== TOAST =====
function showToast(msg, type = 'info') {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.className = `toast show ${type}`;
    clearTimeout(window.toastTimer);
    window.toastTimer = setTimeout(() => { t.className = 'toast'; }, 3000);
}

// ===== FORMAT =====
function fmt(n) {
    return (n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ===== EVENT: Profile Update =====
// Listen to profile changes from main.js
const originalRenderLobby = window.renderLobby;
window.renderLobby = function() {
    if (originalRenderLobby) originalRenderLobby();
    updateBalance();
};

// ===== EXPOSE FUNCTIONS =====
window.switchSport = switchSport;
window.toggleLive = toggleLive;
window.addToBetSlip = addToBetSlip;
window.removeFromSlip = removeFromSlip;
window.clearBetSlip = clearBetSlip;
window.placeBet = placeBet;
window.cancelBetConfirmation = cancelBetConfirmation;
window.openSellModal = openSellModal;
window.confirmSell = confirmSell;
window.copyBetSlip = copyBetSlip;
window.confirmCopyBet = confirmCopyBet;
window.shareBetSlip = shareBetSlip;
window.showToast = showToast;
window.openModal = openModal;
window.closeModal = closeModal;
window.fmt = fmt;

console.log('✅ Sportsbook loaded successfully!');
console.log('💡 Features: Live odds, Accumulator, Bet Slip, Sell, Copy, Share');
console.log('📊 The Odds API: Free tier - 500 requests/month');
