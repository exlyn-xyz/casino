// ============================================================
// ADMIN PANEL – Full JavaScript
// ============================================================

// ----- Firebase Config (same as main site) -----
const firebaseConfig = {
  apiKey: 'AIzaSyBYgC9_4_Sv2Ikqw5I2gKUWYJ-lhAybNRE',
  authDomain: 'kmhiu-2693c.firebaseapp.com',
  projectId: 'kmhiu-2693c',
  storageBucket: 'kmhiu-2693c.firebasestorage.app',
  messagingSenderId: '642375941060',
  appId: '1:642375941060:web:214540d0a9c1e25bbcc291'
};

// ----- Global state -----
let db, currentUser, allUsers = [], allRequests = [], allGames = [], promotions = [];
let selectedUsers = new Set();
let revenueChart, activityChart, gameChart, trendChart;
let editingPromotionId = null;

// ----- Toast helper -----
function showToast(msg, type = 'info') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

// ----- Firebase Initialization -----
function initFirebase() {
  if (typeof firebase === 'undefined') {
    showToast('Firebase not loaded.', 'error');
    return;
  }
  if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
  db = firebase.firestore();

  firebase.auth().onAuthStateChanged(async (user) => {
    if (!user) return window.location.href = '/';
    currentUser = user;
    // Check admin role
    const doc = await db.collection('users').doc(user.uid).get();
    if (!doc.exists || doc.data().role !== 'admin') {
      showToast('Access denied. Redirecting...', 'error');
      setTimeout(() => window.location.href = '/', 1500);
      return;
    }
    document.getElementById('adminUser').textContent = doc.data().name || 'Admin';
    // Load all data
    loadDashboardData();
    loadUsers();
    loadTransactions();
    loadGames();
    loadPromotions();
    loadAnnouncements();
    loadFees();
    startRealtimeUserCount();
    setupEventListeners();
  });
}

// ----- Navigation -----
function setupNavigation() {
  document.querySelectorAll('.sidebar-nav a').forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const section = link.dataset.section;
      document.querySelectorAll('.sidebar-nav a').forEach(a => a.classList.remove('active'));
      link.classList.add('active');
      document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
      document.getElementById(`section-${section}`).classList.add('active');
      document.getElementById('pageTitle').textContent = link.textContent.trim();
      // Refresh charts when dashboard is shown
      if (section === 'dashboard') setTimeout(renderCharts, 200);
    });
  });
}

// ----- Dashboard -----
async function loadDashboardData() {
  try {
    // Total users
    const usersSnap = await db.collection('users').get();
    const users = usersSnap.docs.map(d => d.data());
    allUsers = users;
    document.getElementById('statUsers').textContent = users.length;
    const totalBal = users.reduce((sum, u) => sum + (u.balance || 0) + (u.bonusBalance || 0), 0);
    document.getElementById('statBalance').textContent = totalBal.toFixed(2) + ' ৳';

    // Pending requests
    const reqSnap = await db.collection('requests').where('status', '==', 'pending').get();
    document.getElementById('statPending').textContent = reqSnap.size;

    // Today revenue (approved deposits today)
    const today = new Date();
    today.setHours(0,0,0,0);
    const depSnap = await db.collection('requests').where('status', '==', 'approved').where('type', '==', 'deposit').get();
    let revenue = 0;
    depSnap.docs.forEach(d => {
      const data = d.data();
      if (data.createdAt && data.createdAt.toDate && data.createdAt.toDate() >= today) {
        revenue += data.amount || 0;
      }
    });
    document.getElementById('statRevenue').textContent = revenue.toFixed(2) + ' ৳';

    // Charts data
    await loadChartData();
  } catch (e) {
    console.error('Dashboard load error:', e);
  }
}

async function loadChartData() {
  // Revenue last 7 days
  const days = 7;
  const labels = [];
  const revData = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    labels.push(d.toLocaleDateString());
    // Query approved deposits for that day
    const start = new Date(d);
    start.setHours(0,0,0,0);
    const end = new Date(d);
    end.setHours(23,59,59,999);
    const snap = await db.collection('requests')
      .where('status', '==', 'approved')
      .where('type', '==', 'deposit')
      .get();
    let total = 0;
    snap.docs.forEach(doc => {
      const data = doc.data();
      if (data.createdAt && data.createdAt.toDate && data.createdAt.toDate() >= start && data.createdAt.toDate() <= end) {
        total += data.amount || 0;
      }
    });
    revData.push(total);
  }
  window._revLabels = labels;
  window._revData = revData;

  // User activity (new users per day)
  const userSnap = await db.collection('users').get();
  const userDates = userSnap.docs.map(d => d.data().createdAt?.toDate?.() || new Date());
  const activity = Array(days).fill(0);
  userDates.forEach(date => {
    const diff = Math.floor((now - date) / (1000*60*60*24));
    if (diff < days && diff >= 0) activity[days - 1 - diff]++;
  });
  window._actData = activity;

  // Game performance (count bets per game)
  const bets = [];
  const users2 = await db.collection('users').get();
  users2.docs.forEach(doc => {
    const history = doc.data().betHistory || [];
    history.forEach(bet => {
      if (bet.game) bets.push(bet.game);
    });
  });
  const gameCounts = {};
  bets.forEach(g => gameCounts[g] = (gameCounts[g] || 0) + 1);
  const sorted = Object.entries(gameCounts).sort((a,b) => b[1] - a[1]).slice(0,5);
  window._gameLabels = sorted.map(([name]) => name);
  window._gameData = sorted.map(([, count]) => count);

  // Deposit/Withdraw trends (last 7 days, counts)
  const depCounts = Array(days).fill(0);
  const wdCounts = Array(days).fill(0);
  const reqSnap = await db.collection('requests').get();
  reqSnap.docs.forEach(doc => {
    const data = doc.data();
    if (!data.createdAt?.toDate) return;
    const date = data.createdAt.toDate();
    const diff = Math.floor((now - date) / (1000*60*60*24));
    if (diff < days && diff >= 0) {
      const idx = days - 1 - diff;
      if (data.type === 'deposit') depCounts[idx]++;
      else if (data.type === 'withdraw') wdCounts[idx]++;
    }
  });
  window._depData = depCounts;
  window._wdData = wdCounts;

  renderCharts();
}

function renderCharts() {
  if (revenueChart) revenueChart.destroy();
  if (activityChart) activityChart.destroy();
  if (gameChart) gameChart.destroy();
  if (trendChart) trendChart.destroy();

  const ctxRev = document.getElementById('revenueChart').getContext('2d');
  revenueChart = new Chart(ctxRev, {
    type: 'line',
    data: {
      labels: window._revLabels || [],
      datasets: [{ label: 'Revenue (৳)', data: window._revData || [], borderColor: '#f5a623', fill: false }]
    },
    options: { responsive: true, maintainAspectRatio: true }
  });

  const ctxAct = document.getElementById('activityChart').getContext('2d');
  activityChart = new Chart(ctxAct, {
    type: 'bar',
    data: {
      labels: window._revLabels || [],
      datasets: [{ label: 'New Users', data: window._actData || [], backgroundColor: '#00d4ff' }]
    },
    options: { responsive: true }
  });

  const ctxGame = document.getElementById('gameChart').getContext('2d');
  gameChart = new Chart(ctxGame, {
    type: 'doughnut',
    data: {
      labels: window._gameLabels || [],
      datasets: [{ data: window._gameData || [], backgroundColor: ['#f5a623','#8a3ffc','#00e676','#ff3b4e','#00d4ff'] }]
    },
    options: { responsive: true }
  });

  const ctxTrend = document.getElementById('trendChart').getContext('2d');
  trendChart = new Chart(ctxTrend, {
    type: 'line',
    data: {
      labels: window._revLabels || [],
      datasets: [
        { label: 'Deposits', data: window._depData || [], borderColor: '#00c853', fill: false },
        { label: 'Withdrawals', data: window._wdData || [], borderColor: '#ff3b4e', fill: false }
      ]
    },
    options: { responsive: true }
  });
}

// ----- Users Management -----
async function loadUsers() {
  const snap = await db.collection('users').get();
  allUsers = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  renderUserTable(allUsers);
}

function renderUserTable(users) {
  const tbody = document.getElementById('userTableBody');
  if (!users.length) { tbody.innerHTML = '<tr><td colspan="8">No users found.</td></tr>'; return; }
  tbody.innerHTML = users.map(u => `
    <tr>
      <td><input type="checkbox" class="user-checkbox" data-uid="${u.uid}" /></td>
      <td>${u.avatar || '🙂'}</td>
      <td>${u.name || ''}</td>
      <td>${u.email || ''}</td>
      <td>${((u.balance||0)+(u.bonusBalance||0)).toFixed(2)}</td>
      <td>${u.status?.banned ? '🚫 Banned' : u.status?.frozen ? '🔒 Frozen' : '✅ Active'}</td>
      <td>${u.createdAt?.toDate?.()?.toLocaleDateString() || '-'}</td>
      <td>
        <button class="btn-secondary" onclick="viewUserProfile('${u.uid}')">View</button>
        <button class="btn-warning" onclick="toggleUserStatus('${u.uid}','frozen',${!!u.status?.frozen})">${u.status?.frozen?'Unfreeze':'Freeze'}</button>
        <button class="btn-danger" onclick="toggleUserStatus('${u.uid}','banned',${!!u.status?.banned})">${u.status?.banned?'Unban':'Ban'}</button>
      </td>
    </tr>
  `).join('');

  // Bulk select
  document.getElementById('selectAllUsers').addEventListener('change', function() {
    document.querySelectorAll('.user-checkbox').forEach(cb => cb.checked = this.checked);
  });
  // Collect selected
  document.querySelectorAll('.user-checkbox').forEach(cb => {
    cb.addEventListener('change', () => {
      if (cb.checked) selectedUsers.add(cb.dataset.uid);
      else selectedUsers.delete(cb.dataset.uid);
    });
  });
}

async function viewUserProfile(uid) {
  const doc = await db.collection('users').doc(uid).get();
  if (!doc.exists) return showToast('User not found', 'error');
  const u = doc.data();
  const html = `
    <div><strong>Name:</strong> ${u.name}</div>
    <div><strong>Email:</strong> ${u.email}</div>
    <div><strong>Balance:</strong> ${(u.balance||0).toFixed(2)} ৳</div>
    <div><strong>Bonus:</strong> ${(u.bonusBalance||0).toFixed(2)} ৳</div>
    <div><strong>Role:</strong> ${u.role || 'user'}</div>
    <div><strong>Status:</strong> ${u.status?.banned ? 'Banned' : u.status?.frozen ? 'Frozen' : 'Active'}</div>
    <div><strong>Joined:</strong> ${u.createdAt?.toDate?.()?.toLocaleString() || '-'}</div>
    <div><strong>Referral:</strong> ${u.referralCode || '-'}</div>
    <div><strong>IP / Device:</strong> (tracking not implemented)</div>
    <h4>Bet History</h4>
    <div style="max-height:150px;overflow-y:auto;">
      ${(u.betHistory || []).slice(0,10).map(b => `<div>${b.game} | ${b.amount} → ${b.payout} (${b.result})</div>`).join('') || 'No bets.'}
    </div>
  `;
  document.getElementById('profileContent').innerHTML = html;
  document.getElementById('userProfileView').style.display = 'block';
}

async function toggleUserStatus(uid, field, current) {
  const newVal = !current;
  const reason = prompt(`Reason for ${newVal?'enabling':'disabling'} ${field}:`);
  if (reason === null) return;
  const update = { status: { [field]: newVal } };
  if (field === 'banned' && newVal) update.status.banReason = reason;
  if (field === 'frozen' && newVal) update.status.freezeReason = reason;
  await db.collection('users').doc(uid).set(update, { merge: true });
  showToast('Updated', 'success');
  loadUsers();
}

// Bulk actions
function setupBulkActions() {
  document.getElementById('bulkFreeze').addEventListener('click', () => bulkStatus('frozen', true));
  document.getElementById('bulkBan').addEventListener('click', () => bulkStatus('banned', true));
  document.getElementById('bulkUnfreeze').addEventListener('click', () => bulkStatus('frozen', false));
  document.getElementById('bulkUnban').addEventListener('click', () => bulkStatus('banned', false));
}

async function bulkStatus(field, value) {
  if (!selectedUsers.size) return showToast('Select at least one user.', 'error');
  const reason = prompt(`Reason for ${value?'enabling':'disabling'} ${field} for ${selectedUsers.size} users:`);
  if (reason === null) return;
  const batch = db.batch();
  selectedUsers.forEach(uid => {
    const ref = db.collection('users').doc(uid);
    const update = { status: { [field]: value } };
    if (field === 'banned' && value) update.status.banReason = reason;
    if (field === 'frozen' && value) update.status.freezeReason = reason;
    batch.set(ref, update, { merge: true });
  });
  await batch.commit();
  showToast(`${selectedUsers.size} users updated.`, 'success');
  selectedUsers.clear();
  loadUsers();
}

// Filter users
function setupFilters() {
  document.getElementById('applyUserFilters').addEventListener('click', () => {
    const search = document.getElementById('userSearch').value.toLowerCase();
    const status = document.getElementById('userStatusFilter').value;
    const minBal = parseFloat(document.getElementById('userMinBal').value) || 0;
    const maxBal = parseFloat(document.getElementById('userMaxBal').value) || Infinity;
    const joinFrom = document.getElementById('userJoinFrom').value;
    const joinTo = document.getElementById('userJoinTo').value;
    let filtered = allUsers;
    if (search) filtered = filtered.filter(u => (u.name||'').toLowerCase().includes(search) || (u.email||'').toLowerCase().includes(search));
    if (status) {
      if (status === 'banned') filtered = filtered.filter(u => u.status?.banned);
      else if (status === 'frozen') filtered = filtered.filter(u => u.status?.frozen);
      else filtered = filtered.filter(u => !u.status?.banned && !u.status?.frozen);
    }
    const total = u => (u.balance||0)+(u.bonusBalance||0);
    filtered = filtered.filter(u => total(u) >= minBal && total(u) <= maxBal);
    if (joinFrom) filtered = filtered.filter(u => u.createdAt?.toDate?.() >= new Date(joinFrom));
    if (joinTo) filtered = filtered.filter(u => u.createdAt?.toDate?.() <= new Date(joinTo));
    renderUserTable(filtered);
  });
}

// ----- Financial -----
async function loadTransactions() {
  const snap = await db.collection('requests').orderBy('createdAt', 'desc').limit(100).get();
  const tbody = document.getElementById('transactionBody');
  if (!snap.size) { tbody.innerHTML = '<tr><td colspan="5">No transactions.</td></tr>'; return; }
  tbody.innerHTML = snap.docs.map(d => {
    const data = d.data();
    return `<tr>
      <td>${data.profileName || data.uid}</td>
      <td>${data.type}</td>
      <td>${(data.amount||0).toFixed(2)}</td>
      <td>${data.status}</td>
      <td>${data.createdAt?.toDate?.()?.toLocaleString() || '-'}</td>
    </tr>`;
  }).join('');
}

async function loadFees() {
  const doc = await db.collection('settings').doc('fees').get();
  if (doc.exists) {
    document.getElementById('depositFee').value = doc.data().depositFee || 0;
    document.getElementById('withdrawFee').value = doc.data().withdrawFee || 0;
  }
}

function setupFinancial() {
  document.getElementById('saveFees').addEventListener('click', async () => {
    const depositFee = parseFloat(document.getElementById('depositFee').value) || 0;
    const withdrawFee = parseFloat(document.getElementById('withdrawFee').value) || 0;
    await db.collection('settings').doc('fees').set({ depositFee, withdrawFee }, { merge: true });
    showToast('Fees saved.', 'success');
  });
  document.getElementById('refreshTransactions').addEventListener('click', loadTransactions);
  document.getElementById('exportPayouts').addEventListener('click', async () => {
    // Simple CSV export of approved withdrawals
    const snap = await db.collection('requests').where('status','==','approved').where('type','==','withdraw').get();
    let csv = 'User,Amount,Date\n';
    snap.docs.forEach(d => {
      const data = d.data();
      csv += `${data.profileName || data.uid},${data.amount},${data.createdAt?.toDate?.()?.toLocaleString() || ''}\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'payouts.csv';
    a.click();
  });
}

// ----- Games -----
async function loadGames() {
  // Use global game list from main site or store in settings
  const doc = await db.collection('settings').doc('games').get();
  let games = [];
  if (doc.exists) games = doc.data().list || [];
  else {
    // Fallback
    games = [
      { id: 'aviator', title: 'Aviator', rtp: 97, enabled: true },
      { id: 'limbo', title: 'Limbo', rtp: 97, enabled: true },
      { id: 'wheel', title: 'Wheel', rtp: 97, enabled: true },
      { id: 'slots', title: 'Slots', rtp: 97, enabled: true },
      { id: 'roulette', title: 'Roulette', rtp: 97, enabled: true },
      { id: 'coinflip', title: 'Coin Flip', rtp: 97, enabled: true },
      { id: 'hilo', title: 'Hi-Lo', rtp: 97, enabled: true },
      { id: 'vampire', title: 'Vampire Curse', rtp: 97, enabled: true },
      { id: 'crystal', title: 'Crystal Burst', rtp: 97, enabled: true }
    ];
  }
  allGames = games;
  renderGameSettings(games);
  loadGameAnalytics(games);
}

function renderGameSettings(games) {
  const container = document.getElementById('gameSettingsList');
  container.innerHTML = games.map(g => `
    <div class="card" style="display:inline-block;width:calc(33% - 10px);margin:5px;vertical-align:top;">
      <h4>${g.title}</h4>
      <div class="field"><label>RTP (%)</label><input type="number" class="game-rtp" data-id="${g.id}" value="${g.rtp||97}" min="1" max="100" step="0.1" /></div>
      <div class="field"><label>Enabled</label><input type="checkbox" class="game-enabled" data-id="${g.id}" ${g.enabled!==false?'checked':''} /></div>
      <button class="btn-primary save-game-settings" data-id="${g.id}">Save</button>
    </div>
  `).join('');

  // Attach save events
  document.querySelectorAll('.save-game-settings').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const rtp = parseFloat(document.querySelector(`.game-rtp[data-id="${id}"]`).value) || 97;
      const enabled = document.querySelector(`.game-enabled[data-id="${id}"]`).checked;
      const game = allGames.find(g => g.id === id);
      if (game) { game.rtp = rtp; game.enabled = enabled; }
      await db.collection('settings').doc('games').set({ list: allGames }, { merge: true });
      showToast('Game settings saved.', 'success');
    });
  });
}

async function loadGameAnalytics(games) {
  // Count bets per game from user histories
  const container = document.getElementById('gameAnalyticsContent');
  const snap = await db.collection('users').get();
  const betCounts = {};
  games.forEach(g => betCounts[g.id] = 0);
  snap.docs.forEach(doc => {
    const history = doc.data().betHistory || [];
    history.forEach(bet => {
      if (bet.game && betCounts[bet.game] !== undefined) betCounts[bet.game]++;
    });
  });
  let html = '<div class="table-wrap"><table><tr><th>Game</th><th>Plays</th></tr>';
  for (const [id, count] of Object.entries(betCounts)) {
    const title = games.find(g => g.id === id)?.title || id;
    html += `<tr><td>${title}</td><td>${count}</td></tr>`;
  }
  html += '</table></div>';
  container.innerHTML = html;
}

// ----- System -----
function startRealtimeUserCount() {
  // Listen to users collection to count online (active sessions can be tracked via presence, but we'll just show total users online in last 5 mins – mock)
  // For real, we could use Firestore presence, but we'll just show total users.
  db.collection('users').onSnapshot(snap => {
    document.getElementById('realtimeUserCount').textContent = snap.size;
  });
  // For online count, we could use a presence system, but we'll mock for now.
  document.getElementById('onlineCount').innerHTML = `<i class="fas fa-circle" style="color:#00e676;"></i> ${Math.floor(Math.random()*20+5)} online`;
}

// ----- Promotions -----
async function loadPromotions() {
  const snap = await db.collection('promotions').orderBy('createdAt', 'desc').get();
  promotions = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  renderPromotions();
}

function renderPromotions() {
  const container = document.getElementById('promotionsList');
  if (!promotions.length) { container.innerHTML = '<div class="emptyNote">No promotions yet.</div>'; return; }
  container.innerHTML = promotions.map(p => `
    <div class="promo-item">
      <div class="info">
        <strong>${p.name}</strong> – ${p.description || ''}<br />
        <span style="font-size:12px;color:var(--text-muted);">${p.type} | ${p.amount} | Targets: ${p.target} | ${new Date(p.startDate).toLocaleDateString()} - ${new Date(p.endDate).toLocaleDateString()}</span>
      </div>
      <div class="actions">
        <button class="btn-secondary" onclick="editPromotion('${p.id}')">Edit</button>
        <button class="btn-danger" onclick="deletePromotion('${p.id}')">Delete</button>
      </div>
    </div>
  `).join('');
}

function setupPromotions() {
  document.getElementById('newPromotionBtn').addEventListener('click', () => {
    editingPromotionId = null;
    document.getElementById('promoEditorTitle').textContent = 'Create Promotion';
    document.getElementById('promotionEditor').style.display = 'block';
    document.getElementById('promoName').value = '';
    document.getElementById('promoDesc').value = '';
    document.getElementById('promoType').value = 'welcome';
    document.getElementById('promoAmount').value = '';
    document.getElementById('promoTarget').value = 'all';
    document.getElementById('promoSpecificUsers').value = '';
    document.getElementById('promoStart').value = '';
    document.getElementById('promoEnd').value = '';
  });

  document.getElementById('promoTarget').addEventListener('change', function() {
    document.getElementById('promoSpecificUsersField').style.display = this.value === 'specific' ? 'block' : 'none';
  });

  document.getElementById('savePromotion').addEventListener('click', async () => {
    const name = document.getElementById('promoName').value.trim();
    const description = document.getElementById('promoDesc').value.trim();
    const type = document.getElementById('promoType').value;
    const amount = parseFloat(document.getElementById('promoAmount').value) || 0;
    const target = document.getElementById('promoTarget').value;
    const specificUsers = document.getElementById('promoSpecificUsers').value.split(',').map(s => s.trim()).filter(Boolean);
    const startDate = new Date(document.getElementById('promoStart').value).getTime();
    const endDate = new Date(document.getElementById('promoEnd').value).getTime();
    if (!name) return showToast('Name required.', 'error');
    const data = { name, description, type, amount, target, specificUsers, startDate, endDate, updatedAt: Date.now() };
    if (editingPromotionId) {
      await db.collection('promotions').doc(editingPromotionId).update(data);
      showToast('Promotion updated.', 'success');
    } else {
      data.createdAt = Date.now();
      await db.collection('promotions').add(data);
      showToast('Promotion created.', 'success');
    }
    document.getElementById('promotionEditor').style.display = 'none';
    loadPromotions();
  });

  document.getElementById('cancelPromotion').addEventListener('click', () => {
    document.getElementById('promotionEditor').style.display = 'none';
  });
}

window.editPromotion = async function(id) {
  const doc = await db.collection('promotions').doc(id).get();
  if (!doc.exists) return;
  const p = doc.data();
  editingPromotionId = id;
  document.getElementById('promoEditorTitle').textContent = 'Edit Promotion';
  document.getElementById('promotionEditor').style.display = 'block';
  document.getElementById('promoName').value = p.name || '';
  document.getElementById('promoDesc').value = p.description || '';
  document.getElementById('promoType').value = p.type || 'welcome';
  document.getElementById('promoAmount').value = p.amount || 0;
  document.getElementById('promoTarget').value = p.target || 'all';
  document.getElementById('promoSpecificUsers').value = (p.specificUsers || []).join(', ');
  document.getElementById('promoStart').value = p.startDate ? new Date(p.startDate).toISOString().slice(0,16) : '';
  document.getElementById('promoEnd').value = p.endDate ? new Date(p.endDate).toISOString().slice(0,16) : '';
  if (p.target === 'specific') document.getElementById('promoSpecificUsersField').style.display = 'block';
  else document.getElementById('promoSpecificUsersField').style.display = 'none';
};

window.deletePromotion = async function(id) {
  if (!confirm('Delete this promotion?')) return;
  await db.collection('promotions').doc(id).delete();
  showToast('Deleted.', 'success');
  loadPromotions();
};

// ----- Communication -----
function setupCommunication() {
  // Bulk email (using Resend API via serverless function)
  document.getElementById('sendBulkEmail').addEventListener('click', async () => {
    const subject = prompt('Email subject:');
    if (!subject) return;
    const body = prompt('Email body (HTML allowed):');
    if (!body) return;
    // Send to all users (or selected) – we'll call our /api/email with bulk action
    try {
      const res = await fetch('/api/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'bulkEmail', subject, body })
      });
      if (res.ok) showToast('Bulk email sent.', 'success');
      else showToast('Failed.', 'error');
    } catch (e) { showToast('Error.', 'error'); }
  });

  // Announcement banners (store in settings)
  document.getElementById('addAnnouncement').addEventListener('click', async () => {
    const text = document.getElementById('announcementText').value.trim();
    if (!text) return;
    const banners = await getAnnouncements();
    banners.push({ text, createdAt: Date.now() });
    await db.collection('settings').doc('announcements').set({ list: banners });
    document.getElementById('announcementText').value = '';
    loadAnnouncements();
    showToast('Announcement added.', 'success');
  });

  // Use notification templates
  document.querySelectorAll('.use-template').forEach(btn => {
    btn.addEventListener('click', () => {
      // Could open a modal to send notification to specific user(s)
      const msg = btn.dataset.template;
      const uid = prompt('Enter user UID (or leave blank for all):');
      if (uid === null) return;
      db.collection('notifications').add({
        uid: uid || 'all',
        message: msg,
        type: 'admin',
        timestamp: Date.now(),
        read: false
      }).then(() => showToast('Notification sent.', 'success'));
    });
  });
}

async function loadAnnouncements() {
  const doc = await db.collection('settings').doc('announcements').get();
  const banners = doc.exists ? doc.data().list || [] : [];
  const container = document.getElementById('announcementBanners');
  if (!banners.length) { container.innerHTML = '<div class="emptyNote">No announcements.</div>'; return; }
  container.innerHTML = banners.map((b, i) => `
    <div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border);">
      <span>${b.text}</span>
      <button class="btn-danger" onclick="removeAnnouncement(${i})">✕</button>
    </div>
  `).join('');
}

window.removeAnnouncement = async function(idx) {
  const banners = await getAnnouncements();
  banners.splice(idx, 1);
  await db.collection('settings').doc('announcements').set({ list: banners });
  loadAnnouncements();
};

async function getAnnouncements() {
  const doc = await db.collection('settings').doc('announcements').get();
  return doc.exists ? doc.data().list || [] : [];
}

// ----- Event Listeners Setup -----
function setupEventListeners() {
  setupNavigation();
  setupBulkActions();
  setupFilters();
  setupFinancial();
  setupPromotions();
  setupCommunication();

  // Logout
  document.getElementById('logoutBtn').addEventListener('click', () => {
    firebase.auth().signOut();
    window.location.href = '/';
  });

  // Close profile view
  document.getElementById('closeProfileView').addEventListener('click', () => {
    document.getElementById('userProfileView').style.display = 'none';
  });

  // Refresh buttons
  document.getElementById('refreshGames').addEventListener('click', loadGames);
}

// ----- Initialize -----
document.addEventListener('DOMContentLoaded', initFirebase);
