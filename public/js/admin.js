// ============================================================
//                     public/js/admin.js
// ============================================================

// ===== ADMIN FUNCTIONS =====
function openProtectedHostPanel() {
    const current = currentProfile();
    if (!current || current.role !== 'admin') { showToast('Admin only', 'error'); return; }
    // Redirect to admin page instead of opening modal
    window.location.href = '/admin.html';
}

// ===== LOAD ALL USERS =====
function loadAllUsersForAdmin() {
    if (!db || currentProfile()?.role !== 'admin') return;
    db.collection('users').get().then(snap => {
        state.allUsers = snap.docs.map(d => d.data());
        renderHostPlayerList();
        renderAdminOverview();
        populateUserSelect();
    }).catch(err => {
        console.warn('Could not load users:', err);
        state.allUsers = [];
        renderHostPlayerList();
        renderAdminOverview();
    });
}

// ===== RENDER HOST PLAYER LIST =====
function renderHostPlayerList() {
    const el = document.getElementById('hostPlayerList');
    if (!el) return;
    const query = (document.getElementById('playerSearch')?.value || '').trim().toLowerCase();
    let users = state.allUsers || [];
    if (query) users = users.filter(p => (p.name || '').toLowerCase().includes(query) || (p.email || '').toLowerCase().includes(query));
    if (!users.length) { el.innerHTML = '<div class="emptyNote">No matching players.</div>'; return; }
    el.innerHTML = users.map(p => {
        const s = p.status || {};
        const totalBal = (p.balance || 0) + (p.bonusBalance || 0);
        return `
            <div class="plyRow">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                    <span class="nm">${p.avatar || '🙂'} ${p.name}${p.role==='admin'?' 👑':''}${s.banned?' 🚫 BANNED':''}${s.frozen?' 🔒 FROZEN':''}${p.bonusBalance > 0 ? ' 🎁' : ''}</span>
                    <span class="bal">${fmt(totalBal)} ৳${p.bonusBalance > 0 ? ' (+'+fmt(p.bonusBalance)+' bonus)' : ''}</span>
                </div>
                <div class="hostNote">${p.email || ''}${s.depositFrozen?' · deposits frozen':''}${s.withdrawFrozen?' · withdrawals frozen':''} · ref: ${p.referralCode||'—'}</div>
                <div class="customAdj">
                    <input type="number" id="adj-${p.uid}" placeholder="Amount" step="1">
                    <button onclick="hostAdjust('${p.uid}', parseFloat(document.getElementById('adj-${p.uid}').value)||0)"><i class="fa-solid fa-plus"></i></button>
                    <button onclick="hostAdjust('${p.uid}', -(parseFloat(document.getElementById('adj-${p.uid}').value)||0))"><i class="fa-solid fa-minus"></i></button>
                </div>
                <div class="btns">
                    <button onclick="hostAdjust('${p.uid}', 100)">+100</button>
                    <button onclick="hostAdjust('${p.uid}', 500)">+500</button>
                    <button onclick="hostAdjust('${p.uid}', 1000)">+1000</button>
                    <button onclick="hostReset('${p.uid}')">Reset</button>
                    <button onclick="hostAddBonus('${p.uid}', 50)">+50 Bonus</button>
                    <button onclick="hostAddBonus('${p.uid}', 100)">+100 Bonus</button>
                    <button class="${s.depositFrozen?'ok':'danger'}" onclick="toggleDepositFreeze('${p.uid}', ${!!s.depositFrozen})">${s.depositFrozen?'✅ Unfreeze dep':'🚫 Freeze dep'}</button>
                    <button class="${s.withdrawFrozen?'ok':'danger'}" onclick="toggleWithdrawFreeze('${p.uid}', ${!!s.withdrawFrozen})">${s.withdrawFrozen?'✅ Unfreeze wd':'🚫 Freeze wd'}</button>
                    <button class="${s.banned?'ok':'danger'}" onclick="toggleBan('${p.uid}', ${!!s.banned})">${s.banned?'✅ Unban':'🚫 Ban'}</button>
                    <button class="${s.frozen?'ok':'danger'}" onclick="toggleFreeze('${p.uid}', ${!!s.frozen})">${s.frozen?'✅ Unfreeze':'🔒 Freeze'}</button>
                </div>
            </div>`;
    }).join('');
}

function hostAdjust(uid, amt) {
    if (!amt) { showToast('Enter a non-zero amount', 'error'); return; }
    db.collection('users').doc(uid).get().then(snap => {
        if (!snap.exists) return;
        const bal = Math.max(0, (snap.data().balance || 0) + amt);
        return db.collection('users').doc(uid).update({ balance: bal });
    }).then(() => { showToast('Balance updated', 'success'); loadAllUsersForAdmin(); }).catch(err => showToast('Could not adjust', 'error'));
}

function hostAddBonus(uid, amt) {
    if (!amt) { showToast('Enter a non-zero amount', 'error'); return; }
    db.collection('users').doc(uid).get().then(snap => {
        if (!snap.exists) return;
        const bonus = (snap.data().bonusBalance || 0) + amt;
        return db.collection('users').doc(uid).update({ bonusBalance: bonus });
    }).then(() => { showToast('Bonus added', 'success'); loadAllUsersForAdmin(); }).catch(err => showToast('Could not add bonus', 'error'));
}

function hostReset(uid) { db.collection('users').doc(uid).update({ balance: 1000, bonusBalance: 0 }).then(() => { showToast('Balance reset', 'success'); loadAllUsersForAdmin(); }).catch(err => showToast('Could not reset balance', 'error')); }

function toggleDepositFreeze(uid, current) { adminSetStatus(uid, 'depositFrozen', !current); }
function toggleWithdrawFreeze(uid, current) { adminSetStatus(uid, 'withdrawFrozen', !current); }
function toggleBan(uid, current) { adminSetStatus(uid, 'banned', !current); }
function toggleFreeze(uid, current) { adminSetStatus(uid, 'frozen', !current); }

function adminSetStatus(uid, field, value) {
    const p = state.allUsers?.find(u => u.uid === uid);
    const reason = prompt(`Reason for ${field} ${value?'on':'off'} for ${p?.name||uid}:`, '');
    if (reason === null) return;
    const update = { status: { [field]: value } };
    if (field === 'banned' && value) update.status.banReason = reason;
    if (field === 'frozen' && value) update.status.freezeReason = reason;
    db.collection('users').doc(uid).set(update, { merge: true }).then(() => {
        showToast('Updated.', 'success');
        loadAllUsersForAdmin();
        pushNotification(uid, `Your account status changed: ${field} ${value ? 'enabled' : 'disabled'}`);
    }).catch(err => showToast('Could not update', 'error'));
}

// ===== REQUESTS =====
function loadRequestsForAdmin() {
    if (!db || currentProfile()?.role !== 'admin') return;
    db.collection('requests').where('status', '==', 'pending').get().then(snap => {
        state.requests = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        renderHostRequestList();
        renderAdminOverview();
    }).catch(err => {
        state.requests = [];
        renderHostRequestList();
    });
}

function renderHostRequestList() {
    const list = state.requests.filter(r => r.status === 'pending');
    const el = document.getElementById('hostRequestList');
    if (!el) return;
    if (!list.length) { el.innerHTML = '<div class="emptyNote">No pending requests.</div>'; return; }
    el.innerHTML = list.map(r =>
        `<div class="reqRow">
            <div class="top"><span><b>${r.profileName}</b> wants to ${r.type} <b style="color:var(--gold)">${fmt(r.amount)}</b> ৳</span></div>
            <div class="hostNote">Method: ${r.method || 'n/a'}${r.trxId ? ` · TX: ${r.trxId}` : ''}${r.withdrawNumber ? ` · Number: ${r.withdrawNumber}` : ''}</div>
            <div class="btns">
                <button class="approveBtn" onclick="resolveRequest('${r.id}', true)">Approve</button>
                <button class="denyBtn" onclick="resolveRequest('${r.id}', false)">Deny</button>
            </div>
        </div>`
    ).join('');
}

function resolveRequest(id, approve) {
    const reqRef = db.collection('requests').doc(id);
    db.runTransaction(async (tx) => {
        const reqSnap = await tx.get(reqRef);
        if (!reqSnap.exists) return;
        const r = reqSnap.data();
        if (r.status !== 'pending') return;
        if (!approve) { tx.update(reqRef, { status: 'denied' }); return; }
        const userRef = db.collection('users').doc(r.uid);
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists) { tx.update(reqRef, { status: 'denied' }); return; }
        const depositor = userSnap.data();
        const bal = depositor.balance || 0;
        if (r.type === 'deposit') {
            let totalCredit = r.amount;
            const isFirstDeposit = !depositor.referralBonusAwarded;
            let bonusCredit = 0;
            if (depositor.emailVerified && bonusSettings.depositBonusEnabled && r.amount >= bonusSettings.minDepositForBonus) {
                let bonusPct = r.amount * (bonusSettings.depositBonusPercent / 100);
                if (bonusPct > bonusSettings.maxBonusAmount) bonusPct = bonusSettings.maxBonusAmount;
                bonusCredit = bonusPct;
            }
            if (state.adminSettings.referralEnabled && !isFirstDeposit && depositor.referredBy) {
                const referrerRef = db.collection('users').doc(depositor.referredBy);
                const referrerSnap = await tx.get(referrerRef);
                if (referrerSnap.exists) {
                    const referrerBonus = r.amount * ((state.adminSettings.referralBonusPercent || 30) / 100);
                    tx.update(referrerRef, { balance: (referrerSnap.data().balance || 0) + referrerBonus });
                }
                tx.update(userRef, { referralBonusAwarded: true });
            }
            if (isFirstDeposit) { tx.update(userRef, { hasClaimedWelcomeBonus: true }); }
            if (bonusCredit > 0) {
                const currentBonus = depositor.bonusBalance || 0;
                tx.update(userRef, { bonusBalance: currentBonus + bonusCredit });
            }
            tx.update(userRef, { balance: bal + totalCredit });
            tx.update(reqRef, { status: 'approved' });
        } else {
            if (bal < r.amount) { tx.update(reqRef, { status: 'denied' }); return; }
            tx.update(userRef, { balance: bal - r.amount });
            tx.update(reqRef, { status: 'approved' });
        }
    }).then(() => {
        showToast('Request resolved.', 'success');
        loadRequestsForAdmin();
        loadAllUsersForAdmin();
    }).catch(err => showToast(err.message || 'Could not resolve', 'error'));
}

// ===== ADMIN OVERVIEW =====
function renderAdminOverview() {
    const el = document.getElementById('adminOverview');
    if (!el) return;
    const users = state.allUsers || [];
    const totalBalance = users.reduce((sum, u) => sum + (u.balance || 0), 0);
    const totalBonus = users.reduce((sum, u) => sum + (u.bonusBalance || 0), 0);
    const banned = users.filter(u => u.status?.banned).length;
    const frozen = users.filter(u => u.status?.frozen).length;
    const pending = (state.requests || []).filter(r => r.status === 'pending').length;
    el.innerHTML = `
        <div class="ov"><div class="n">${users.length}</div><div class="l">Players</div></div>
        <div class="ov"><div class="n">${fmt(totalBalance)}</div><div class="l">Total ৳</div></div>
        <div class="ov"><div class="n">${fmt(totalBonus)}</div><div class="l">Bonus ৳</div></div>
        <div class="ov"><div class="n">${pending}</div><div class="l">Pending</div></div>
        <div class="ov"><div class="n">${banned}</div><div class="l">Banned</div></div>
        <div class="ov"><div class="n">${frozen}</div><div class="l">Frozen</div></div>`;
}

// ===== SITE SETTINGS =====
function renderSiteSettingsForm() {
    const s = state.adminSettings;
    document.getElementById('toggleDeposits').classList.toggle('on', s.allowDeposits !== false);
    document.getElementById('toggleWithdraws').classList.toggle('on', s.allowWithdraws !== false);
    document.getElementById('toggleReferral').classList.toggle('on', s.referralEnabled !== false);
    document.getElementById('settingReferralPct').value = s.referralBonusPercent ?? 30;
    document.getElementById('settingMinBet').value = s.minBet ?? MIN_BET;
    document.getElementById('settingSupportNote').value = s.supportNote || '';
}

function toggleSiteSetting(key) {
    state.adminSettings[key] = state.adminSettings[key] === false ? true : (state.adminSettings[key] === true ? false : !state.adminSettings[key]);
    state.adminSettings[key] = !!state.adminSettings[key];
    renderSiteSettingsForm();
}

function saveGlobalSettings() {
    if (currentProfile()?.role !== 'admin') return;
    const payload = {
        allowDeposits: document.getElementById('toggleDeposits').classList.contains('on'),
        allowWithdraws: document.getElementById('toggleWithdraws').classList.contains('on'),
        referralEnabled: document.getElementById('toggleReferral').classList.contains('on'),
        referralBonusPercent: parseInt(document.getElementById('settingReferralPct').value || '30', 10),
        minBet: Math.max(1, parseInt(document.getElementById('settingMinBet').value || String(MIN_BET), 10)),
        supportNote: document.getElementById('settingSupportNote').value.trim()
    };
    db.collection('settings').doc('global').set(payload, { merge: true }).then(() => {
        state.adminSettings = { ...state.adminSettings, ...payload };
        document.getElementById('settingsSaveStatus').textContent = 'Saved ✓';
        showToast('Site settings saved', 'success');
    }).catch(err => showToast('Could not save settings', 'error'));
}

// ===== RATE LIMIT ADMIN =====
function renderRateLimitForm() {
    document.getElementById('toggleRateLimit').classList.toggle('on', rateLimitState.enabled);
    document.getElementById('rateLimitPerMinute').value = rateLimitState.perMinute;
    document.getElementById('rateLimitCooldown').value = rateLimitState.cooldown;
}

function toggleRateLimit() {
    rateLimitState.enabled = !rateLimitState.enabled;
    renderRateLimitForm();
    try { localStorage.setItem('rateLimitSettings', JSON.stringify(rateLimitState)); } catch (e) {}
}

function saveRateLimitSettings() {
    rateLimitState.perMinute = parseInt(document.getElementById('rateLimitPerMinute').value) || 10;
    rateLimitState.cooldown = parseInt(document.getElementById('rateLimitCooldown').value) || 3;
    rateLimitState.enabled = document.getElementById('toggleRateLimit').classList.contains('on');
    try { localStorage.setItem('rateLimitSettings', JSON.stringify(rateLimitState)); } catch (e) {}
    document.getElementById('rateLimitSaveStatus').textContent = '✅ Rate limit settings saved!';
    showToast('Rate limit settings saved', 'success');
}

// ===== ADMIN GAMES =====
function renderAdminGames() {
    const el = document.getElementById('hostGameList');
    if (!el) return;
    el.innerHTML = (state.games || []).map(g =>
        `<div class="reqRow">
            <div class="top"><span><b>${g.icon || '🎮'} ${g.title}</b> · <span style="color:var(--text-muted)">${g.desc || ''}</span></span><span>${g.enabled===false?'Disabled':'Enabled'}</span></div>
            <div class="btns">
                <button class="approveBtn" onclick="toggleGame('${g.id}')">${g.enabled===false?'Enable':'Disable'}</button>
                <button class="denyBtn" onclick="removeGame('${g.id}')">Remove</button>
            </div>
        </div>`
    ).join('');
}

function addAdminGame() {
    const name = document.getElementById('adminGameName').value.trim();
    const icon = document.getElementById('adminGameIcon').value.trim() || '🎮';
    const desc = document.getElementById('adminGameDesc').value.trim() || 'Custom game';
    if (!name) return;
    const key = slugify(name) || `game-${Date.now()}`;
    state.games.push({ id: key, title: name, desc, icon, enabled: true });
    saveGameCatalogLocally();
    renderLobby();
    renderAdminGames();
    document.getElementById('adminGameName').value = '';
    document.getElementById('adminGameIcon').value = '';
    document.getElementById('adminGameDesc').value = '';
    showToast(`Added ${name}`, 'success');
}

function toggleGame(id) { const game = state.games.find(g => g.id === id); if (!game) return; game.enabled = !game.enabled; saveGameCatalogLocally(); renderLobby(); renderAdminGames(); }

function removeGame(id) { state.games = state.games.filter(g => g.id !== id); saveGameCatalogLocally(); renderLobby(); renderAdminGames(); }

function saveGameCatalogLocally() { try { localStorage.setItem(STORE_KEY, JSON.stringify({ games: state.games })); } catch (e) {} }

// ===== BROADCAST =====
function populateUserSelect() {
    const select = document.getElementById('broadcastTargetSelect');
    if (!select) return;
    select.innerHTML = '<option value="all">All players</option>';
    (state.allUsers || []).forEach(u => {
        const opt = document.createElement('option');
        opt.value = u.uid;
        opt.textContent = u.name + ' (' + u.email + ')';
        select.appendChild(opt);
    });
}

function sendBroadcast() {
    const p = currentProfile();
    if (!p || p.role !== 'admin') { showToast('Admin only', 'error'); return; }
    const select = document.getElementById('broadcastTargetSelect');
    const msg = document.getElementById('broadcastMessageBox').value.trim();
    if (!msg) { showToast('Enter a message', 'error'); return; }
    const target = select.value;
    if (target === 'all') {
        db.collection('users').get().then(snap => {
            const batch = db.batch();
            snap.docs.forEach(doc => {
                const ref = db.collection('notifications').doc();
                batch.set(ref, { uid: doc.id, message: msg, type: 'admin', timestamp: Date.now(), read: false });
            });
            return batch.commit();
        }).then(() => { showToast('Broadcast sent to all players', 'success'); document.getElementById('broadcastMessageBox').value = ''; })
        .catch(err => showToast('Error sending broadcast', 'error'));
    } else {
        db.collection('notifications').add({ uid: target, message: msg, type: 'admin', timestamp: Date.now(), read: false }).then(() => {
            showToast('Notification sent', 'success');
            document.getElementById('broadcastMessageBox').value = '';
        }).catch(err => showToast('Error sending notification', 'error'));
    }
}

function pushNotification(uid, message) {
    if (!db) return;
    db.collection('notifications').add({ uid, message, type: 'system', timestamp: Date.now(), read: false }).catch(() => {});
}

// ===== ADMIN PAGE INIT =====
// This will be called from admin.html
if (document.getElementById('adminOverview')) {
    document.addEventListener('DOMContentLoaded', function() {
        const checkAdmin = setInterval(() => {
            if (firebaseReady) {
                clearInterval(checkAdmin);
                const user = firebase.auth().currentUser;
                if (user) {
                    db.collection('users').doc(user.uid).get().then(doc => {
                        if (doc.exists && doc.data().role === 'admin') {
                            loadAllUsersForAdmin();
                            loadRequestsForAdmin();
                            renderAdminGames();
                            renderSiteSettingsForm();
                            renderBonusSettingsForm();
                            renderRateLimitForm();
                            populateUserSelect();
                            document.getElementById('adminName').textContent = doc.data().name || 'Admin';
                        } else {
                            window.location.href = '/';
                        }
                    });
                } else {
                    window.location.href = '/';
                }
            }
        }, 200);
    });
}

function logoutAdmin() {
    firebase.auth().signOut().then(() => window.location.href = '/');
}

function showTab(tabId) {
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
    document.getElementById('tab-' + tabId).classList.add('active');
    document.querySelectorAll('.admin-sidebar li').forEach(li => li.classList.remove('active'));
    document.querySelector(`.admin-sidebar li[data-tab="${tabId}"]`)?.classList.add('active');
}
