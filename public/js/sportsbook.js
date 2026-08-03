// ============================================================
// Sportsbook Frontend Logic
// ============================================================

// ===== State =====
let currentSport = null;
let betSlip = [];

// ===== DOM Elements =====
const sportsList = document.getElementById('sports-list');
const oddsDisplay = document.getElementById('odds-display');
const betSlipContent = document.getElementById('bet-slip-content');
const betSlipFooter = document.querySelector('.bet-slip-footer');
const totalStakeEl = document.getElementById('total-stake');

// ===== Load Sports =====
async function loadSports() {
    try {
        sportsList.innerHTML = '<div class="loading"><i class="fas fa-spinner fa-spin"></i> Loading...</div>';
        
        const response = await fetch('/api/sports');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        
        const data = await response.json();
        if (!data.success) throw new Error(data.error || 'Failed to load sports');
        
        renderSports(data.sports);
    } catch (error) {
        console.error('Load sports error:', error);
        sportsList.innerHTML = `
            <div class="emptyNote" style="padding:20px;">
                <i class="fas fa-exclamation-triangle" style="color:var(--neon-red);display:block;margin-bottom:8px;"></i>
                Failed to load sports. 
                <button onclick="loadSports()" style="background:var(--bg-panel2);border:1px solid var(--border);color:#fff;padding:6px 16px;border-radius:6px;cursor:pointer;margin-top:8px;">
                    <i class="fas fa-sync"></i> Retry
                </button>
            </div>
        `;
    }
}

function renderSports(sports) {
    if (!sports || !sports.length) {
        sportsList.innerHTML = '<div class="emptyNote">No sports available.</div>';
        return;
    }
    
    sportsList.innerHTML = sports.map(sport => `
        <div class="sport-item ${currentSport === sport.id ? 'active' : ''}" 
             onclick="loadOdds('${sport.id}')">
            <span class="icon">${sport.icon || '🏅'}</span>
            <span class="name">${sport.name}</span>
            ${sport.popular ? '<span class="popular-badge">Popular</span>' : ''}
        </div>
    `).join('');
}
// ===== Copy Bet =====
async function copyBet(sourceUserId, betId, stake) {
    if (!sourceUserId || !betId) {
        showToast('Invalid bet to copy', 'error');
        return;
    }

    // Get current user ID (from Firebase)
    const userId = 'demo-user'; // Replace with actual user ID

    try {
        const response = await fetch('/api/bet/copy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                userId: userId,
                sourceUserId: sourceUserId,
                betId: betId,
                stake: stake || 20 // Default stake if not provided
            })
        });

        const data = await response.json();
        
        if (data.success) {
            showToast(`Bet copied successfully! Staked ${data.stakeUsed} ৳`, 'success');
            
            // Add to bet slip automatically
            if (data.copiedBet) {
                addToBetSlip(
                    data.copiedBet.id,
                    data.copiedBet.match,
                    data.copiedBet.selection,
                    data.copiedBet.odds
                );
            }
        } else {
            showToast('Failed to copy bet: ' + data.error, 'error');
        }
    } catch (error) {
        console.error('Copy bet error:', error);
        showToast('Failed to copy bet', 'error');
    }
}

// ===== Add Copy Button to Match Cards =====
function renderOddsWithCopyButton(event) {
    const bookmakers = event.bookmakers || [];
    if (!bookmakers.length) return '<div class="emptyNote" style="font-size:11px;padding:8px;">No odds available</div>';
    
    const markets = bookmakers[0]?.markets || [];
    const h2hMarket = markets.find(m => m.key === 'h2h');
    
    if (!h2hMarket || !h2hMarket.outcomes) {
        return '<div class="emptyNote" style="font-size:11px;padding:8px;">No head-to-head odds</div>';
    }
    
    // Also add a copy button for the match
    return `
        <div class="match-actions">
            <button class="copy-match-btn" onclick="copyMatch('${event.id}')" style="background:var(--bg-panel2);border:1px solid var(--border);color:var(--text-muted);padding:4px 12px;border-radius:6px;font-size:11px;cursor:pointer;margin-bottom:8px;">
                <i class="fas fa-copy"></i> Copy This Bet
            </button>
        </div>
        <div class="match-odds">
            ${h2hMarket.outcomes.map(outcome => `
                <div class="odd-btn" onclick="addToBetSlip('${event.id}', '${event.homeTeam} vs ${event.awayTeam}', '${outcome.name}', ${outcome.price})">
                    <span class="label">${outcome.name}</span>
                    <span class="value">${outcome.price.toFixed(2)}</span>
                </div>
            `).join('')}
        </div>
    `;
}

// ===== Copy Match (copy all selections) =====
async function copyMatch(eventId) {
    // In production, fetch the match details from the API
    // For demo, we'll just show a prompt
    const stake = prompt('Enter stake amount for this copy:', '20');
    if (!stake) return;
    
    // Get the first bet from the match (simplified)
    showToast('Copy feature: Select a specific outcome to copy', 'info');
}

// ===== Copy Specific Bet from History =====
function renderBetHistoryWithCopy(history) {
    if (!history || !history.length) {
        return '<div class="emptyNote">No bet history found</div>';
    }
    
    return history.map(bet => `
        <div class="history-item">
            <div class="match">${bet.match}</div>
            <div class="details">
                <span>${bet.selection}</span>
                <span>${bet.odds.toFixed(2)}x</span>
                <span>${bet.stake} ৳</span>
                <span class="status ${bet.status}">${bet.status}</span>
                ${bet.isCopy ? '<span class="copy-badge">📋 Copied</span>' : ''}
            </div>
            ${bet.status === 'won' ? `
                <button class="copy-btn" onclick="copyBet('${bet.userId}', '${bet.id}', ${bet.stake})">
                    <i class="fas fa-copy"></i> Copy
                </button>
            ` : ''}
        </div>
    `).join('');
}

// ===== Load Odds =====
async function loadOdds(sportId) {
    currentSport = sportId;
    
    // Update active state
    document.querySelectorAll('.sport-item').forEach(el => {
        el.classList.toggle('active', el.dataset.sport === sportId);
    });
    
    oddsDisplay.innerHTML = `
        <div class="loading-spinner">
            <i class="fas fa-spinner fa-spin"></i>
            Loading odds...
        </div>
    `;
    
    try {
        const url = `/api/odds/${sportId}?markets=h2h,totals,spreads`;
        const response = await fetch(url);
        
        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(errorData.error || `HTTP ${response.status}`);
        }
        
        const data = await response.json();
        if (!data.success) throw new Error(data.error || 'Failed to load odds');
        
        renderOdds(data);
    } catch (error) {
        console.error('Load odds error:', error);
        oddsDisplay.innerHTML = `
            <div class="emptyNote" style="padding:30px;">
                <i class="fas fa-exclamation-triangle" style="color:var(--neon-red);display:block;margin-bottom:8px;font-size:24px;"></i>
                Failed to load odds: ${error.message}
                <button onclick="loadOdds('${sportId}')" style="background:var(--bg-panel2);border:1px solid var(--border);color:#fff;padding:6px 16px;border-radius:6px;cursor:pointer;margin-top:8px;">
                    <i class="fas fa-sync"></i> Retry
                </button>
            </div>
        `;
    }
}

function renderOdds(data) {
    const events = data.events || [];
    
    if (!events.length) {
        oddsDisplay.innerHTML = `
            <div class="emptyNote" style="padding:30px;">
                <i class="fas fa-info-circle" style="display:block;margin-bottom:8px;font-size:24px;"></i>
                No matches available for this sport.
            </div>
        `;
        return;
    }
    
    oddsDisplay.innerHTML = events.map(event => `
        <div class="match-card">
            <div class="match-header">
                <div class="match-title">${event.homeTeam} vs ${event.awayTeam}</div>
                <div class="match-time">${formatTime(event.commenceTime)}</div>
            </div>
            <div class="match-odds">
                ${renderOddsButtons(event)}
            </div>
        </div>
    `).join('');
}

function renderOddsButtons(event) {
    const bookmakers = event.bookmakers || [];
    if (!bookmakers.length) return '<div class="emptyNote" style="font-size:11px;padding:8px;">No odds available</div>';
    
    // Get the first bookmaker's odds (or combine best odds)
    const markets = bookmakers[0]?.markets || [];
    const h2hMarket = markets.find(m => m.key === 'h2h');
    
    if (!h2hMarket || !h2hMarket.outcomes) {
        return '<div class="emptyNote" style="font-size:11px;padding:8px;">No head-to-head odds</div>';
    }
    
    return h2hMarket.outcomes.map(outcome => `
        <div class="odd-btn" onclick="addToBetSlip('${event.id}', '${event.homeTeam} vs ${event.awayTeam}', '${outcome.name}', ${outcome.price})">
            <span class="label">${outcome.name}</span>
            <span class="value">${outcome.price.toFixed(2)}</span>
        </div>
    `).join('');
}

function formatTime(timestamp) {
    if (!timestamp) return 'TBD';
    try {
        const date = new Date(timestamp);
        return date.toLocaleString('en-US', { 
            month: 'short', 
            day: 'numeric', 
            hour: '2-digit', 
            minute: '2-digit' 
        });
    } catch {
        return 'TBD';
    }
}

// ===== Bet Slip =====
function addToBetSlip(eventId, match, selection, odds) {
    // Check if already in slip
    const existing = betSlip.find(b => b.eventId === eventId && b.selection === selection);
    if (existing) {
        showToast('Selection already in bet slip', 'info');
        return;
    }
    
    betSlip.push({
        eventId: eventId,
        match: match,
        selection: selection,
        odds: odds,
        stake: 0
    });
    
    updateBetSlip();
    showToast(`Added ${selection} to bet slip`, 'success');
}

function updateBetSlip() {
    if (!betSlip.length) {
        betSlipContent.innerHTML = '<div class="emptyNote">No bets added yet</div>';
        betSlipFooter.style.display = 'none';
        return;
    }
    
    betSlipContent.innerHTML = betSlip.map((bet, index) => `
        <div class="bet-slip-item">
            <button class="remove-btn" onclick="removeFromBetSlip(${index})"><i class="fas fa-times"></i></button>
            <div class="match">${bet.match}</div>
            <div class="selection">${bet.selection}</div>
            <div class="odds-stake">
                <span>Odds: ${bet.odds.toFixed(2)}</span>
                <span>
                    Stake: <input type="number" min="20" step="10" value="${bet.stake || 20}" 
                           onchange="updateBetStake(${index}, this.value)" style="width:70px;background:var(--bg-input);border:1px solid var(--border);color:#fff;border-radius:4px;padding:2px 4px;text-align:center;">
                </span>
            </div>
        </div>
    `).join('');
    
    const totalStake = betSlip.reduce((sum, b) => sum + (b.stake || 0), 0);
    totalStakeEl.textContent = totalStake.toFixed(2) + ' ৳';
    betSlipFooter.style.display = 'block';
}

function removeFromBetSlip(index) {
    betSlip.splice(index, 1);
    updateBetSlip();
}

function updateBetStake(index, value) {
    const stake = parseFloat(value) || 0;
    betSlip[index].stake = stake;
    updateBetSlip();
}

function clearBetSlip() {
    betSlip = [];
    updateBetSlip();
}

// ===== Place Bets =====
async function placeBets() {
    const activeBets = betSlip.filter(b => b.stake > 0);
    if (!activeBets.length) {
        showToast('Please add stake amounts', 'error');
        return;
    }
    
    // In production, get user ID from Firebase
    const userId = 'demo-user'; // Replace with actual user ID
    
    try {
        let placed = 0;
        let failed = 0;
        
        for (const bet of activeBets) {
            const response = await fetch('/api/bet/place', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    userId: userId,
                    matchId: bet.eventId,
                    sport: currentSport,
                    selection: bet.selection,
                    odds: bet.odds,
                    stake: bet.stake
                })
            });
            
            const data = await response.json();
            if (data.success) {
                placed++;
            } else {
                failed++;
                console.warn('Bet failed:', data.error);
            }
        }
        
        if (placed > 0) {
            showToast(`Placed ${placed} bet(s) successfully!`, 'success');
            clearBetSlip();
        }
        if (failed > 0) {
            showToast(`${failed} bet(s) failed. Check console.`, 'error');
        }
    } catch (error) {
        console.error('Place bets error:', error);
        showToast('Failed to place bets: ' + error.message, 'error');
    }
}

// ===== Toast Notifications =====
function showToast(message, type = 'info') {
    const existing = document.querySelector('.toast');
    if (existing) existing.remove();
    
    const toast = document.createElement('div');
    toast.className = `toast show ${type}`;
    toast.textContent = message;
    toast.style.position = 'fixed';
    toast.style.bottom = '80px';
    toast.style.left = '50%';
    toast.style.transform = 'translateX(-50%)';
    toast.style.zIndex = '999';
    document.body.appendChild(toast);
    
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

// ===== Init =====
document.addEventListener('DOMContentLoaded', () => {
    loadSports();
    
    // Auto-load first sport if available
    setTimeout(() => {
        const firstSport = document.querySelector('.sport-item');
        if (firstSport) {
            const sportId = firstSport.dataset.sport || firstSport.textContent.trim().toLowerCase();
            loadOdds(sportId);
        }
    }, 500);
});

// Expose functions globally
window.loadOdds = loadOdds;
window.loadSports = loadSports;
window.addToBetSlip = addToBetSlip;
window.removeFromBetSlip = removeFromBetSlip;
window.updateBetStake = updateBetStake;
window.clearBetSlip = clearBetSlip;
window.placeBets = placeBets;
window.showToast = showToast;
