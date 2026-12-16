// ============================================================
//  public/js/admin-extensions.js
//  Loaded AFTER admin.js. Provides extended dashboard, Deposits /
//  Withdrawals / Wallet tabs, crypto settings, force logout.
//
//  The main switchTab() in admin.js calls these functions via
//  a typeof check whenever a tab is opened — no wrappers needed.
// ============================================================

// Self-contained HTML escaper (admin.js doesn't define one).
if (typeof window.esc !== 'function') {
    window.esc = function (v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    };
}

const CRYPTO_CURRENCIES = {
    btc:        { name: 'Bitcoin',  network: 'BTC'   },
    eth:        { name: 'Ethereum', network: 'ERC20' },
    usdt_trc20: { name: 'USDT',     network: 'TRC20' },
    usdt_erc20: { name: 'USDT',     network: 'ERC20' }
};

const ONLINE_WINDOW_MS = 5 * 60 * 1000;

let adminExtState = {
    deposits:    [],
    withdrawals: [],
    stats: { totalDeposits: 0, totalWithdrawals: 0, totalBonuses: 0, totalCommissions: 0 },
    betsWinsChart: null,
    profitChart:   null
};

// ============================================================
//  STATS HELPERS
// ============================================================
async function adminExtLoadStats() {
    try {
        const snap = await db.collection('stats').doc('global').get();
        if (snap.exists) {
            adminExtState.stats = Object.assign(
                { totalDeposits: 0, totalWithdrawals: 0, totalBonuses: 0, totalCommissions: 0 },
                snap.data()
            );
        }
    } catch (e) { /* stats/global may not exist yet */ }
}

async function adminExtIncrementStat(key, amount) {
    if (!amount) return;
    try {
        await db.collection('stats').doc('global').set({
            [key]: firebase.firestore.FieldValue.increment(amount),
            updatedAt: Date.now()
        }, { merge: true });
    } catch (e) { console.warn('increment stat:', e); }
}

// ============================================================
//  DASHBOARD EXTRAS
// ============================================================
async function adminExtRenderDashboardExtras() {
    await adminExtLoadStats();
    const users = adminState.users || [];
    const requests = adminState.requests || [];

    const now = Date.now();
    const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);

    const online         = users.filter(u => u.lastSeenAt && (now - u.lastSeenAt) < ONLINE_WINDOW_MS).length;
    const newToday       = users.filter(u => (u.createdAt || 0) >= startOfDay.getTime()).length;
    const totalWagered   = users.reduce((s, u) => s + (u.stats?.wagered || 0), 0);
    const totalWon       = users.reduce((s, u) => s + (u.stats?.won || 0), 0);
    const totalBetsCount = users.reduce((s, u) => s + (u.stats?.gamesPlayed || 0), 0);
    const liability      = users.reduce((s, u) => s + (u.balance || 0) + (u.bonusBalance || 0), 0);

    const pendingWithdraws = requests.filter(r => r.type === 'withdraw' && r.status === 'pending').length;

    const s = adminExtState.stats || {};
    const totalDeposits    = s.totalDeposits    || 0;
    const totalWithdrawals = s.totalWithdrawals || 0;
    const totalBonuses     = s.totalBonuses     || 0;
    const totalCommissions = s.totalCommissions || 0;

    const ggr        = totalWagered - totalWon;
    const ngr        = ggr - totalBonuses - totalCommissions;
    const platformPL = totalDeposits - totalWithdrawals - liability;

    const grid = document.getElementById('extStatsGrid');
    if (grid) {
        grid.innerHTML = `
            <div class="stat-card"><div class="number">${online}</div><div class="label">Online now</div></div>
            <div class="stat-card"><div class="number">${newToday}</div><div class="label">New today</div></div>
            <div class="stat-card"><div class="number">${fmt(totalDeposits)}</div><div class="label">Total deposits ৳</div></div>
            <div class="stat-card"><div class="number">${fmt(totalWithdrawals)}</div><div class="label">Total withdrawals ৳</div></div>
            <div class="stat-card"><div class="number">${pendingWithdraws}</div><div class="label">Pending withdrawals</div></div>
            <div class="stat-card"><div class="number">${totalBetsCount}</div><div class="label">Total bets</div></div>
            <div class="stat-card"><div class="number">${fmt(totalWon)}</div><div class="label">Total winnings paid ৳</div></div>
            <div class="stat-card"><div class="number">${fmt(ggr)}</div><div class="label">GGR ৳</div></div>
            <div class="stat-card"><div class="number">${fmt(ngr)}</div><div class="label">NGR ৳</div></div>
            <div class="stat-card"><div class="number" style="color:${platformPL >= 0 ? 'var(--green)' : 'var(--red)'};">${fmt(platformPL)}</div><div class="label">Platform P/L ৳</div></div>
            <div class="stat-card"><div class="number">${fmt(liability)}</div><div class="label">Player liability ৳</div></div>
        `;
    }

    const bwCtx = document.getElementById('betsWinsChart')?.getContext('2d');
    const pCtx  = document.getElementById('profitChart')?.getContext('2d');
    if (bwCtx && !adminExtState.betsWinsChart) {
        adminExtState.betsWinsChart = new Chart(bwCtx, {
            type: 'bar',
            data: { labels: [], datasets: [
                { label: 'Bets ৳',     data: [], backgroundColor: '#60a5fa' },
                { label: 'Winnings ৳', data: [], backgroundColor: '#f0a828' }
            ] },
            options: { responsive: true, maintainAspectRatio: false,
                plugins: { legend: { labels: { color: '#7d8794' } } },
                scales: { y: { beginAtZero: true, ticks: { color: '#7d8794' } },
                          x: { ticks: { color: '#7d8794' } } } }
        });
    }
    if (pCtx && !adminExtState.profitChart) {
        adminExtState.profitChart = new Chart(pCtx, {
            type: 'line',
            data: { labels: [], datasets: [{ label: 'GGR ৳', data: [], borderColor: '#16a34a', tension: 0.3, fill: false }] },
            options: { responsive: true, maintainAspectRatio: false,
                plugins: { legend: { labels: { color: '#7d8794' } } },
                scales: { y: { beginAtZero: true, ticks: { color: '#7d8794' } },
                          x: { ticks: { color: '#7d8794' } } } }
        });
    }
    adminExtRefreshNewCharts();
}

async function adminExtRefreshNewCharts() {
    const days = 7;
    try {
        let betsByDay = {}, winsByDay = {};
        try {
            const snap = await db.collection('bets').get();
            const cutoff = Date.now() - days * 86400000;
            snap.docs.forEach(d => {
                const b = d.data();
                if (!b.createdAt || b.createdAt < cutoff) return;
                const key = new Date(b.createdAt).toISOString().slice(0, 10);
                if (b.result === 'win') winsByDay[key] = (winsByDay[key] || 0) + (b.payout || 0);
                betsByDay[key] = (betsByDay[key] || 0) + (b.amount || 0);
            });
        } catch (e) { /* bets collection optional */ }

        const labels = [], betData = [], winData = [], ggrData = [];
        const now = Date.now();
        for (let i = days - 1; i >= 0; i--) {
            const k = new Date(now - i * 86400000).toISOString().slice(0, 10);
            labels.push(k.slice(5));
            const b = betsByDay[k] || 0;
            const w = winsByDay[k] || 0;
            betData.push(b); winData.push(w); ggrData.push(b - w);
        }
        if (adminExtState.betsWinsChart) {
            adminExtState.betsWinsChart.data.labels = labels;
            adminExtState.betsWinsChart.data.datasets[0].data = betData;
            adminExtState.betsWinsChart.data.datasets[1].data = winData;
            adminExtState.betsWinsChart.update();
        }
        if (adminExtState.profitChart) {
            adminExtState.profitChart.data.labels = labels;
            adminExtState.profitChart.data.datasets[0].data = ggrData;
            adminExtState.profitChart.update();
        }
    } catch (e) { console.warn('new charts:', e); }
}

// ============================================================
//  DEPOSITS TAB
// ============================================================
async function adminExtRenderDeposits() {
    const el = document.getElementById('depositsList');
    if (!el) return;
    el.innerHTML = '<div class="empty-state">Loading…</div>';

    try {
        const snap = await db.collection('requests').where('type', '==', 'deposit').get();
        adminExtState.deposits = snap.docs
            .map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    } catch (e) {
        el.innerHTML = '<div class="empty-state">Could not load deposits.</div>';
        return;
    }

    const statusFilter = document.getElementById('depositStatusFilter')?.value || '';
    const search = (document.getElementById('depositSearch')?.value || '').trim().toLowerCase();

    let list = adminExtState.deposits;
    if (statusFilter) list = list.filter(r => r.status === statusFilter);
    if (search) list = list.filter(r =>
        (r.profileName || '').toLowerCase().includes(search) ||
        (r.trxId || '').toLowerCase().includes(search) ||
        (r.uid || '').toLowerCase().includes(search)
    );

    if (!list.length) { el.innerHTML = '<div class="empty-state">No deposits match.</div>'; return; }

    el.innerHTML = list.map(r => {
        const color = r.status === 'approved' ? 'var(--green)'
                    : r.status === 'pending'  ? 'var(--gold)'
                    : 'var(--red)';
        return `
            <div class="request-card" style="border-left:3px solid ${color};">
                <div class="top">
                    <span class="user">${esc(r.profileName || 'Unknown')} <span style="color:var(--text-muted);font-size:11px;">· ${esc(r.uid || '')}</span></span>
                    <span class="amount">${fmt(r.amount)} ৳</span>
                </div>
                <div class="meta">
                    Method: ${esc(r.method || '—')}${r.trxId ? ' · TX: ' + esc(r.trxId) : ''}
                    · ${new Date(r.createdAt || Date.now()).toLocaleString()}
                    · <span style="color:${color};font-weight:700;">${esc(r.status)}</span>
                </div>
                ${r.status === 'pending' ? `
                    <div class="actions">
                        <button class="approve" onclick="resolveRequest('${r.id}', true)">✅ Approve</button>
                        <button class="deny" onclick="resolveRequest('${r.id}', false)">❌ Reject</button>
                    </div>
                ` : ''}
            </div>`;
    }).join('');
}

// ============================================================
//  WITHDRAWALS TAB — crypto-aware
// ============================================================
async function adminExtRenderWithdrawals() {
    const el = document.getElementById('withdrawalsList');
    if (!el) return;
    el.innerHTML = '<div class="empty-state">Loading…</div>';

    try {
        const snap = await db.collection('requests').where('type', '==', 'withdraw').get();
        adminExtState.withdrawals = snap.docs
            .map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    } catch (e) {
        el.innerHTML = '<div class="empty-state">Could not load withdrawals.</div>';
        return;
    }

    const statusFilter = document.getElementById('withdrawStatusFilter')?.value || '';
    const search = (document.getElementById('withdrawSearch')?.value || '').trim().toLowerCase();

    let list = adminExtState.withdrawals;
    if (statusFilter) list = list.filter(r => r.status === statusFilter);
    if (search) list = list.filter(r =>
        (r.profileName || '').toLowerCase().includes(search) ||
        (r.cryptoAddress || '').toLowerCase().includes(search) ||
        (r.withdrawNumber || '').toLowerCase().includes(search) ||
        (r.uid || '').toLowerCase().includes(search)
    );

    if (!list.length) { el.innerHTML = '<div class="empty-state">No withdrawals match.</div>'; return; }

    el.innerHTML = list.map(r => {
        const color = r.status === 'approved'   ? 'var(--green)'
                    : r.status === 'pending'    ? 'var(--gold)'
                    : r.status === 'processing' ? 'var(--gold)'
                    : 'var(--red)';
        const isCrypto = !!r.cryptoCurrency;
        const methodLabel = isCrypto
            ? `${esc(r.cryptoCurrency.toUpperCase())} (${esc(r.cryptoNetwork || '—')})`
            : esc(r.method || '—');
        return `
            <div class="request-card" style="border-left:3px solid ${color};">
                <div class="top">
                    <span class="user">${esc(r.profileName || 'Unknown')} <span style="color:var(--text-muted);font-size:11px;">· ${esc(r.uid || '')}</span></span>
                    <span class="amount">${fmt(r.amount)} ৳</span>
                </div>
                <div class="meta">
                    Method: ${methodLabel}
                    ${isCrypto && r.cryptoAddress ? ' · Address: <code style="background:#1a1e26;padding:2px 6px;border-radius:4px;font-size:11px;">' + esc(r.cryptoAddress) + '</code>' : ''}
                    ${r.withdrawNumber ? ' · Number: ' + esc(r.withdrawNumber) : ''}
                    · ${new Date(r.createdAt || Date.now()).toLocaleString()}
                    · <span style="color:${color};font-weight:700;">${esc(r.status)}</span>
                </div>
                ${r.txHash ? `<div class="meta" style="color:var(--green);">TX Hash: <code style="background:#1a1e26;padding:2px 6px;border-radius:4px;font-size:11px;">${esc(r.txHash)}</code></div>` : ''}
                ${r.note ? `<div class="meta" style="color:var(--text-muted);">Note: ${esc(r.note)}</div>` : ''}
                ${r.status === 'pending' || r.status === 'processing' ? `
                    <div class="actions">
                        <button class="approve" onclick="adminExtResolveWithdraw('${r.id}')">✅ Approve &amp; record TX</button>
                        <button class="deny" onclick="adminExtRejectWithdraw('${r.id}')">❌ Reject</button>
                    </div>
                ` : ''}
            </div>`;
    }).join('');
}

// ---- Withdraw approval modal ----
function adminExtResolveWithdraw(id) {
    const req = adminExtState.withdrawals.find(r => r.id === id);
    if (!req) return;
    const isCrypto = !!req.cryptoCurrency;

    document.getElementById('withdrawApprovalId').value = id;
    document.getElementById('withdrawApprovalDetails').innerHTML = `
        <strong>${esc(req.profileName || req.uid)}</strong> · ${fmt(req.amount)} ৳<br>
        ${isCrypto
            ? `Send to: <code style="background:#1a1e26;padding:4px 8px;border-radius:4px;display:inline-block;margin-top:4px;">${esc(req.cryptoAddress)}</code><br>Network: ${esc(req.cryptoNetwork)}`
            : `Method: ${esc(req.method)} · ${esc(req.withdrawNumber || '')}`}
    `;
    document.getElementById('withdrawTxHashField').style.display = isCrypto ? 'block' : 'none';
    document.getElementById('withdrawTxHash').value = '';
    document.getElementById('withdrawApprovalNote').value = '';
    document.getElementById('withdrawApprovalModal').style.display = 'flex';
}

function adminExtCloseWithdrawApproval() {
    document.getElementById('withdrawApprovalModal').style.display = 'none';
}

async function adminExtConfirmWithdrawApproval() {
    const id = document.getElementById('withdrawApprovalId').value;
    const txHash = document.getElementById('withdrawTxHash').value.trim();
    const note = document.getElementById('withdrawApprovalNote').value.trim();
    if (!id) return;

    try {
        await db.collection('requests').doc(id).update({
            status: 'approved',
            resolvedAt: Date.now(),
            resolvedBy: firebase.auth().currentUser?.email || 'admin',
            txHash: txHash || null,
            note: note || null
        });

        // Debit player balance
        const req = adminExtState.withdrawals.find(r => r.id === id);
        if (req) {
            await db.collection('users').doc(req.uid).update({
                balance: firebase.firestore.FieldValue.increment(-req.amount)
            });
            await adminExtIncrementStat('totalWithdrawals', req.amount);
        }

        await logAdminAction(`Approved withdrawal ${id}${txHash ? ' TX ' + txHash : ''}`);
        showToast('Withdrawal approved', 'success');
        adminExtCloseWithdrawApproval();
        await loadRequests();
        await adminExtRenderWithdrawals();
    } catch (e) {
        showToast('Could not approve: ' + e.message, 'error');
    }
}

async function adminExtRejectWithdraw(id) {
    const note = prompt('Reason for rejection (optional):', '');
    if (note === null) return;
    try {
        await db.collection('requests').doc(id).update({
            status: 'rejected',
            resolvedAt: Date.now(),
            resolvedBy: firebase.auth().currentUser?.email || 'admin',
            note: note || null
        });
        await logAdminAction(`Rejected withdrawal ${id}`);
        showToast('Withdrawal rejected', 'success');
        await loadRequests();
        await adminExtRenderWithdrawals();
    } catch (e) {
        showToast('Could not reject: ' + e.message, 'error');
    }
}

// ============================================================
//  AUTO-REFRESH OPEN TABS
// ============================================================
setInterval(() => {
    if (document.getElementById('tab-deposits')?.classList.contains('active'))    adminExtRenderDeposits();
    if (document.getElementById('tab-withdrawals')?.classList.contains('active')) adminExtRenderWithdrawals();
    if (document.getElementById('tab-wallet')?.classList.contains('active'))      adminExtRenderWallet();
}, 30000);

// ============================================================
//  WALLET OVERVIEW
// ============================================================
function adminExtRenderWallet() {
    const el = document.getElementById('walletOverview');
    if (!el) return;
    const users = adminState.users || [];
    const totalMain  = users.reduce((s, u) => s + (u.balance || 0), 0);
    const totalBonus = users.reduce((s, u) => s + (u.bonusBalance || 0), 0);
    const totalLiab  = totalMain + totalBonus;

    const topHolders = [...users]
        .map(u => ({ ...u, total: (u.balance || 0) + (u.bonusBalance || 0) }))
        .filter(u => u.total > 0)
        .sort((a, b) => b.total - a.total)
        .slice(0, 20);

    el.innerHTML = `
        <div class="stats-grid" style="margin-bottom:16px;">
            <div class="stat-card"><div class="number">${fmt(totalMain)}</div><div class="label">Total main wallets ৳</div></div>
            <div class="stat-card"><div class="number">${fmt(totalBonus)}</div><div class="label">Total bonus wallets ৳</div></div>
            <div class="stat-card"><div class="number">${fmt(totalLiab)}</div><div class="label">Total liability ৳</div></div>
            <div class="stat-card"><div class="number">${users.length}</div><div class="label">Wallets</div></div>
        </div>
        <div class="section-header"><h2><i class="fas fa-trophy"></i> Top 20 wallets</h2></div>
        <div class="user-list">
            ${topHolders.map(u => `
                <div class="user-card">
                    <div class="row">
                        <span>${u.avatar || '🙂'} <strong>${esc(u.name || 'Unknown')}</strong> <span style="color:var(--text-muted);font-size:11px;">${esc(u.email || '')}</span></span>
                        <span class="balance">${fmt(u.total)} ৳</span>
                    </div>
                    <div class="email">Main: ${fmt(u.balance || 0)} · Bonus: ${fmt(u.bonusBalance || 0)}</div>
                </div>`).join('') || '<div class="empty-state">No wallets with balance.</div>'}
        </div>
    `;
}

// ============================================================
//  CRYPTO SETTINGS
// ============================================================
async function adminExtLoadCryptoMethods() {
    let methods = { enabled: false };
    try {
        const snap = await db.collection('settings').doc('cryptoMethods').get();
        if (snap.exists) methods = Object.assign({ enabled: false }, snap.data());
    } catch (e) { /* silent */ }
    adminExtRenderCryptoForm(methods);
    return methods;
}

function adminExtRenderCryptoForm(methods) {
    const wrap = document.getElementById('cryptoMethodsForm');
    if (!wrap) return;

    const badgeLetter = { btc: '₿', eth: 'Ξ', usdt_trc20: '₮', usdt_erc20: '₮' };
    const badgeClass  = { btc: 'btc', eth: 'eth', usdt_trc20: 'usdt', usdt_erc20: 'usdt' };

    wrap.innerHTML = `
        <div class="setting-row" style="margin-bottom:6px;">
            <span>Enable crypto deposits &amp; withdrawals</span>
            <div class="toggle ${methods.enabled ? 'on' : ''}" id="cryptoEnabledToggle"
                 onclick="this.classList.toggle('on')"><div class="knob"></div></div>
        </div>
        <div class="crypto-list">
            ${Object.entries(CRYPTO_CURRENCIES).map(([key, def]) => {
                const m = methods[key] || {};
                const enabled = m.enabled !== false;
                return `
                    <div class="crypto-row ${enabled ? '' : 'disabled'}" data-coin="${key}">
                        <div class="crypto-row-header">
                            <div class="crypto-coin">
                                <span class="crypto-coin-badge ${badgeClass[key]}">${badgeLetter[key] || def.name.charAt(0)}</span>
                                <div class="crypto-coin-name">
                                    <strong>${def.name}</strong>
                                    <span>${def.network} network</span>
                                </div>
                            </div>
                            <label class="crypto-enabled-label">
                                <input type="checkbox" id="cmEnabled-${key}" ${enabled ? 'checked' : ''}
                                       onchange="this.closest('.crypto-row').classList.toggle('disabled', !this.checked)">
                                Enabled
                            </label>
                        </div>
                        <div class="crypto-fields">
                            <div class="crypto-field">
                                <label>Receive address</label>
                                <input type="text" class="mono" id="cmAddress-${key}"
                                       placeholder="Paste your ${def.name} (${def.network}) address"
                                       value="${esc(m.address || '')}" spellcheck="false" autocomplete="off">
                            </div>
                            <div class="crypto-field">
                                <label>Min (৳)</label>
                                <input type="number" id="cmMin-${key}" value="${m.min ?? 500}" step="100" min="0">
                            </div>
                            <div class="crypto-field">
                                <label>Max (৳)</label>
                                <input type="number" id="cmMax-${key}" value="${m.max ?? 500000}" step="1000" min="0">
                            </div>
                        </div>
                    </div>`;
            }).join('')}
        </div>
        <div class="crypto-actions">
            <button class="save-btn" onclick="adminExtSaveCryptoMethods()">
                <i class="fas fa-save"></i> Save crypto settings
            </button>
            <span id="cryptoMethodsStatus" class="crypto-status"></span>
        </div>
    `;
}
async function adminExtSaveCryptoMethods() {
    const payload = {
        enabled: document.getElementById('cryptoEnabledToggle')?.classList.contains('on') || false,
        updatedAt: Date.now()
    };
    for (const key of Object.keys(CRYPTO_CURRENCIES)) {
        payload[key] = {
            name:    CRYPTO_CURRENCIES[key].name,
            network: CRYPTO_CURRENCIES[key].network,
            enabled: document.getElementById('cmEnabled-' + key)?.checked || false,
            address: document.getElementById('cmAddress-' + key)?.value.trim() || '',
            min:     parseFloat(document.getElementById('cmMin-' + key)?.value) || 500,
            max:     parseFloat(document.getElementById('cmMax-' + key)?.value) || 500000
        };
    }
    try {
        await db.collection('settings').doc('cryptoMethods').set(payload, { merge: true });
        const status = document.getElementById('cryptoMethodsStatus');
        if (status) { status.textContent = '✅ Saved'; status.style.color = 'var(--green)'; }
        showToast('Crypto settings saved', 'success');
        await logAdminAction('Updated crypto payment methods');
    } catch (e) {
        showToast('Could not save: ' + e.message, 'error');
    }
}

// ============================================================
//  FORCE LOGOUT
// ============================================================
async function adminExtForceLogout(uid) {
    if (!confirm('Force this user to sign out on their next interaction?')) return;
    try {
        await db.collection('users').doc(uid).update({ forceLogoutAt: Date.now() });
        await logAdminAction(`Force-logout triggered for ${uid}`);
        showToast('Force logout signal sent', 'success');
    } catch (e) {
        showToast('Could not send signal: ' + e.message, 'error');
    }
}

console.log('✅ BD win777 admin-extensions loaded');
