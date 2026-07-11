/* ================================= STATE / PERSISTENCE ================================= */
const STORE_KEY = 'partyCasinoStateV3';
const AVATARS = ['🦄','🐯','🐸','🐼','🦊','🐵','🐧','🐶','🐱','🦁','🐨','🐙'];
const ADMIN_ROUTE_CODE = '2133adminsss';
const firebaseConfig = {
  apiKey: 'AIzaSyBYgC9_4_Sv2Ikqw5I2gKUWYJ-lhAybNRE',
  authDomain: 'kmhiu-2693c.firebaseapp.com',
  projectId: 'kmhiu-2693c',
  storageBucket: 'kmhiu-2693c.firebasestorage.app',
  messagingSenderId: '642375941060',
  appId: '1:642375941060:web:214540d0a9c1e25bbcc291'
};
let state = createInitialState();
let db = null;
let firebaseReady = false;

function createInitialState(){
  return {
    profiles: [],
    currentProfileId: null,
    requests: [],
    authMode: 'login',
    games: [
      { id:'aviator', title:'Aviator', desc:'Cash out before it flies away', icon:'✈️', enabled:true },
      { id:'wheel', title:'Spin the Wheel', desc:'Land a multiplier segment', icon:'🎡', enabled:true },
      { id:'slots', title:'Slots', desc:'Match three symbols', icon:'🎰', enabled:true },
      { id:'hilo', title:'Hi-Lo', desc:'Guess higher or lower', icon:'🃏', enabled:true },
      { id:'roulette', title:'Roulette', desc:'Pick red/black or even', icon:'🎲', enabled:true },
      { id:'coinflip', title:'Coin Flip', desc:'Heads or tails for a quick win', icon:'🪙', enabled:true },
      { id:'vampire', title:'Vampire Curse', desc:'Match dark symbols', icon:'🧛', enabled:true },
      { id:'crystal', title:'Crystal Burst', desc:'Shatter a crystal combo', icon:'💎', enabled:true }
    ],
    adminSettings: { hostName:'', allowWithdraws:true, outcomes:{} }
  };
}
function newStats(){ return { wagered:0, won:0, biggestWin:0, streak:0, longestStreak:0, gamesPlayed:0 }; }
function loadState(){
  try{
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const loaded = JSON.parse(raw);
      const merged = { ...createInitialState(), ...loaded, games: loaded.games?.length ? loaded.games : createInitialState().games };
      return merged;
    }
  }catch(e){}
  return createInitialState();
}
function saveState(){
  try{ localStorage.setItem(STORE_KEY, JSON.stringify(state)); }catch(e){}
  syncToFirebase();
}
function currentProfile(){ return state.profiles.find(p=>p.id===state.currentProfileId) || null; }
function fmt(n){ return (n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function slugify(text){ return (text||'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/(^-|-$)/g,''); }

function initFirebase(){
  const hasRealConfig = firebaseConfig.projectId && firebaseConfig.projectId !== 'YOUR_PROJECT_ID';
  if (!hasRealConfig || typeof firebase === 'undefined') return;
  firebase.initializeApp(firebaseConfig);
  db = firebase.firestore();
  firebaseReady = true;
  db.collection('partyCasino').doc('state').get().then((snap)=>{
    if (snap.exists) {
      const data = snap.data();
      if (data) {
        state = { ...state, ...data, games: data.games?.length ? data.games : state.games };
        renderLobby(); refreshHeader(); renderHostPlayerList(); renderHostRequestList(); renderAdminGames();
      }
    }
    saveState();
  }).catch(()=>{});
}
function syncToFirebase(){
  if (!firebaseReady || !db) return;
  db.collection('partyCasino').doc('state').set({ state, updatedAt: Date.now() }, { merge:true }).catch(()=>{});
}

function setAuthMode(mode){ state.authMode = mode; renderAuthForm(); }
function renderAuthForm(){
  const el = document.getElementById('authForm');
  if (!el) return;
  const isRegister = state.authMode === 'register';
  const loginBtn = document.getElementById('authModeLoginBtn');
  const registerBtn = document.getElementById('authModeRegisterBtn');
  if (loginBtn) loginBtn.classList.toggle('active', !isRegister);
  if (registerBtn) registerBtn.classList.toggle('active', isRegister);
  el.innerHTML = `
    <div class="authGrid">
      ${isRegister ? `<div class="authField"><label>Name</label><input id="authName" placeholder="Your full name"></div>` : ''}
      <div class="authField"><label>Phone</label><input id="authPhone" placeholder="Phone number"></div>
      ${isRegister ? `<div class="authField"><label>Email</label><input id="authEmail" placeholder="Email address"></div>` : ''}
      ${isRegister ? `<div class="authField"><label>Currency</label><select id="authCurrency"><option value="BDT">BDT</option><option value="USD">USD</option><option value="EUR">EUR</option></select></div>` : ''}
      <div class="authField"><label>Password</label><input id="authPassword" type="password" placeholder="Password"></div>
      ${isRegister ? `<div class="authField"><label>Confirm password</label><input id="authConfirm" type="password" placeholder="Confirm password"></div>` : ''}
    </div>
    <div class="hostRow">
      <button class="betBtn" style="padding:10px 14px;" onclick="${isRegister ? 'registerAccount()' : 'loginAccount()'}">${isRegister ? 'Create account' : 'Login'}</button>
    </div>`;
}

// 🛠️ Fixed: Register with Firebase Auth & Zero Initial Balance
async function registerAccount(){
  const name = document.getElementById('authName') ? document.getElementById('authName').value.trim() : '';
  const phone = document.getElementById('authPhone').value.trim();
  const email = document.getElementById('authEmail') ? document.getElementById('authEmail').value.trim() : '';
  const currency = document.getElementById('authCurrency') ? document.getElementById('authCurrency').value : 'BDT';
  const password = document.getElementById('authPassword').value;
  const confirm = document.getElementById('authConfirm') ? document.getElementById('authConfirm').value : password;
  
  if (!phone || !password || (state.authMode === 'register' && (!name || !email || password !== confirm))) { 
    showToast('Please complete the registration form correctly.'); return; 
  }
  if (state.profiles.some(p=>p.phone === phone)) { 
    showToast('That phone number is already registered.'); return; 
  }

  // Firebase Authentication Integration
  if (firebaseReady && typeof firebase.auth === 'function') {
    try {
      await firebase.auth().createUserWithEmailAndPassword(email, password);
    } catch (error) {
      showToast(error.message);
      return;
    }
  }

  const av = AVATARS[Math.floor(Math.random()*AVATARS.length)];
  const isAdmin = (email.toLowerCase() === 'tawfiqff64@gmail.com');
  
  // 🛠️ Fixed: Balance is now 0
  const profile = { id:'p'+Date.now(), name, phone, email, currency, password, avatar:av, balance:0, isHost:isAdmin, stats:newStats(), betHistory:[] };
  
  state.profiles.push(profile);
  state.currentProfileId = profile.id;
  if(isAdmin) state.adminSettings.hostName = profile.name;
  saveState();
  renderLobby(); refreshHeader();
  showToast('Account created successfully');
}

// 🛠️ Fixed: Login with Firebase Auth
async function loginAccount(){
  const phone = document.getElementById('authPhone').value.trim();
  const password = document.getElementById('authPassword').value;
  const profile = state.profiles.find(p=>p.phone===phone && p.password===password);
  
  if (!profile) { showToast('Invalid phone or password'); return; }

  // Firebase Authentication Integration
  if (firebaseReady && typeof firebase.auth === 'function' && profile.email) {
    try {
      await firebase.auth().signInWithEmailAndPassword(profile.email, password);
    } catch (error) {
      showToast(error.message);
      return;
    }
  }

  state.currentProfileId = profile.id;
  saveState();
  renderLobby(); refreshHeader();
  showToast('Welcome back');
}

function addFriend(){
  const name = prompt("Friend's name?");
  if (!name || !name.trim()) return;
  const av = AVATARS[Math.floor(Math.random()*AVATARS.length)];
  const p = { id:'p'+Date.now(), name:name.trim(), avatar:av, balance:0, isHost:false, stats:newStats(), betHistory:[] };
  state.profiles.push(p);
  state.currentProfileId = p.id;
  saveState();
  renderLobby(); refreshHeader();
}
function switchProfile(id){
  state.currentProfileId = id;
  saveState();
  renderLobby(); refreshHeader();
  closeModal('switchModal');
  showToast('Switched to ' + currentProfile().name);
}

function getEnabledGames(){ return (state.games || []).filter(g=>g.enabled !== false); }
function renderLobby(){
  const onboard = document.getElementById('onboardCard');
  const profilesCard = document.getElementById('profilesCard');
  const gamesCard = document.getElementById('gamesCard');
  checkAdminRoute();
  if (!currentProfile()){
    onboard.style.display='block'; profilesCard.style.display='none'; gamesCard.style.display='none';
    renderAuthForm();
    return;
  }
  onboard.style.display='none'; profilesCard.style.display='block'; gamesCard.style.display='block';
  const rowHTML = state.profiles.map(p=>`
    <div class="profileChip ${p.id===state.currentProfileId?'active':''} ${p.isHost?'host':''}" onclick="switchProfile('${p.id}')">
      <div class="av">${p.avatar}</div>
      <div class="info"><div class="nm">${p.name}</div><div class="bal">${fmt(p.balance)} ${p.currency || 'BDT'}</div></div>
    </div>`).join('') + `<button class="addChip" onclick="addFriend()">+ Add friend</button>`;
  document.getElementById('profileRow').innerHTML = rowHTML;
  document.getElementById('switchProfileRow').innerHTML = rowHTML;
  const p = currentProfile();
  const userPanel = document.getElementById('userPanel');
  if (userPanel) {
    const historyRows = (p.betHistory || []).slice(0, 8).map(item => `<div class="historyItem"><span>${item.game} · ${item.result}</span><span>${item.amount.toFixed(2)} / ${item.payout.toFixed(2)}</span></div>`).join('');
    userPanel.innerHTML = `<div class="hostNote">Account: ${p.name} · ${p.phone} · ${p.currency || 'BDT'}</div><div class="historyList">${historyRows || '<div class="emptyNote">No bets placed yet.</div>'}</div>`;
  }
  renderGameGrid();
  renderSportsFeed();
}
function renderGameGrid(){
  const grid = document.getElementById('gameGrid');
  if (!grid) return;
  const enabledGames = getEnabledGames();
  grid.innerHTML = enabledGames.map(g=>`<div class="gameCard ${g.enabled===false?'disabled':''}" onclick="${g.enabled===false?'':`enterGame('${g.id}')`}">
    <div class="icon">${g.icon || '🎮'}</div>
    <div class="title">${g.title}</div>
    <div class="desc">${g.desc || 'New game'}</div>
    <span class="pill">${g.id}</span>
  </div>`).join('');
}

// 🛠️ Fixed: Strict Admin Verification for tawfiq@gmail.com
function refreshHeader(){
  const p = currentProfile();
  if (!p){
    document.getElementById('whoName').textContent='Guest';
    document.getElementById('whoAv').textContent='🙂';
    document.getElementById('balance').textContent='0.00 ৳';
    document.getElementById('hostBtn').style.display='none';
    return;
  }
  
  if (p.email && p.email.toLowerCase() === 'tawfiqff64@gmail.com') {
    document.getElementById('hostBtn').style.display = 'flex'; openModal('hostModal');
  } else {
    p.isHost = false; 
  }

  document.getElementById('whoName').textContent = p.name;
  document.getElementById('whoAv').textContent = p.avatar;
  document.getElementById('balance').textContent = fmt(p.balance) + ' ৳';
  
  document.getElementById('hostBtn').style.display = p.isHost ? 'flex' : 'none';
  renderLobby();
}

/* balance helpers used by all games */
function spendBalance(n){
  const p = currentProfile();
  if (!p || p.balance < n) return false;
  p.balance -= n;
  recordWager(n);
  saveState(); refreshHeader();
  return true;
}
function addBalance(n){
  const p = currentProfile();
  if (!p) return;
  p.balance += n;
  saveState(); refreshHeader();
}
function recordWager(amount){ const p=currentProfile(); if(!p) return; p.stats.wagered+=amount; p.stats.gamesPlayed++; }
function recordWin(amount){
  const p=currentProfile(); if(!p) return;
  p.stats.won += amount;
  if (amount > p.stats.biggestWin) p.stats.biggestWin = amount;
  p.stats.streak++;
  if (p.stats.streak > p.stats.longestStreak) p.stats.longestStreak = p.stats.streak;
  saveState();
}
function recordLoss(){ const p=currentProfile(); if(!p) return; p.stats.streak=0; saveState(); }
function logBetEntry(game, amount, result, payout, detail){
  const p = currentProfile();
  if (!p) return;
  p.betHistory = [{ id:'h'+Date.now(), game, amount, result, payout, detail, time:new Date().toLocaleString() }, ...(p.betHistory || [])].slice(0, 20);
  saveState();
}
function renderStats(){
  const p = currentProfile(); if (!p) return;
  document.getElementById('statsTitle').textContent = `📊 ${p.name}'s Session Stats`;
  document.getElementById('statBiggest').textContent = fmt(p.stats.biggestWin);
  document.getElementById('statStreak').textContent = p.stats.longestStreak;
  document.getElementById('statWagered').textContent = fmt(p.stats.wagered);
  document.getElementById('statWon').textContent = fmt(p.stats.won);
  document.getElementById('statGames').textContent = p.stats.gamesPlayed;
  const net = p.stats.won - p.stats.wagered;
  const netEl = document.getElementById('statNet');
  netEl.textContent = (net>=0?'+':'') + fmt(net);
  netEl.style.color = net>=0 ? 'var(--green)' : 'var(--red)';
}

/* ================================= NAVIGATION ================================= */
function goHome(){
  document.querySelectorAll('.screen').forEach(s=>s.classList.remove('active'));
  document.getElementById('screen-lobby').classList.add('active');
  stopEngine();
  renderLobby();
}
function enterGame(name){
  if (!currentProfile()){ showToast('Set up a profile first'); return; }
  const target = document.getElementById('screen-'+name);
  if (!target) { showToast('That game is not available yet'); return; }
  document.querySelectorAll('.screen').forEach(s=>s.classList.remove('active'));
  target.classList.add('active');
  if (name==='aviator'){ resizeCanvas(); }
}

/* ================================= MODALS / TOAST ================================= */
function openModal(id){ document.getElementById(id).classList.add('show'); }
function closeModal(id){ document.getElementById(id).classList.remove('show'); }
document.querySelectorAll('.modalOverlay').forEach(m=>{ m.addEventListener('click', e=>{ if(e.target===m) m.classList.remove('show'); }); });
document.getElementById('statsBtn').onclick = ()=>{ renderStats(); openModal('statsModal'); };
document.getElementById('hostBtn').onclick = ()=>{ openProtectedHostPanel(); };
document.getElementById('depBtn').onclick = ()=>{ if(!currentProfile()){ showToast('Set up a profile first'); return;} openModal('depModal'); };
function showToast(msg){ const t=document.getElementById('toast'); t.textContent=msg; t.classList.add('show'); setTimeout(()=>t.classList.remove('show'), 2200); }
function openProtectedHostPanel(){
  const current = currentProfile();
  if (!current || !current.isHost) {
    showToast('Only the host can open the admin panel');
    return;
  }
  const route = window.location.search.replace(/^\?/, '');
  if (route !== ADMIN_ROUTE_CODE) {
    const url = new URL(window.location.href);
    url.searchParams.set('admin', ADMIN_ROUTE_CODE);
    window.history.replaceState({}, '', url);
    showToast('Admin route enabled');
  }
  renderHostPlayerList(); renderHostRequestList(); renderAdminGames(); openModal('hostModal');
}
function checkAdminRoute(){
  const params = new URLSearchParams(window.location.search);
  const admin = params.get('admin');
  const hostBtn = document.getElementById('hostBtn');
  if (hostBtn) hostBtn.style.display = (admin === ADMIN_ROUTE_CODE && currentProfile()?.isHost) ? 'flex' : 'none';
}

/* ================================= DEPOSIT / WITHDRAW ================================= */
let depMode='deposit';
let selectedPayment='bkash';
function selectPaymentMethod(method){
  selectedPayment = method;
  document.querySelectorAll('.methodCard').forEach(card => {
    const label = card.textContent.trim().toLowerCase();
    card.classList.toggle('active', label.includes(method));
  });
  renderPaymentGuide();
}
function renderPaymentGuide(){
  const guide = document.getElementById('paymentGuide');
  const labels = {
    bkash: { name:'bKash', number:'01700000000', steps:['Open bKash app','Choose Send Money','Send to merchant number','Use the exact amount shown','Save the transaction ID'] },
    nagad: { name:'Nagad', number:'01900000000', steps:['Open Nagad app','Go to Send Money','Send to merchant number','Confirm the amount','Keep the reference number'] },
    rocket: { name:'Rocket', number:'01800000000', steps:['Open Rocket app','Select Send Money','Send to merchant number','Enter the exact amount','Copy the transaction reference'] }
  };
  const meta = labels[selectedPayment] || labels.bkash;
  guide.innerHTML = `<div class="adminBadge">${meta.name} instructions</div><div class="guideStep"><b>1</b><span>Send to <b>${meta.number}</b> using the exact amount requested.</span></div><div class="guideStep"><b>2</b><span>${meta.steps[1]}</span></div><div class="guideStep"><b>3</b><span>${meta.steps[2]}</span></div><div class="guideStep"><b>4</b><span>${meta.steps[3]}</span></div><div class="guideStep"><b>5</b><span>${meta.steps[4]}</span></div>`;
}
function switchDepTab(mode){
  depMode = mode;
  document.getElementById('depTabD').classList.toggle('active', mode === 'deposit');
  document.getElementById('depTabW').classList.toggle('active', mode === 'withdraw');
  document.getElementById('withdrawField').style.display = mode === 'withdraw' ? 'grid' : 'none';
  document.getElementById('trxField').style.display = mode === 'deposit' ? 'grid' : 'none';
  document.getElementById('amountLabel').textContent = mode === 'withdraw' ? 'Withdraw amount (৳)' : 'Amount (৳)';
  renderPaymentGuide();
}
function submitDepositRequest(){
  const amt = parseFloat(document.getElementById('depAmt').value);
  const trx = document.getElementById('trxId').value.trim();
  if (!amt || amt <= 0) { showToast('Please enter a valid amount'); return; }
  const p = currentProfile();
  if (!p) return;
  if (depMode === 'deposit') {
    if (amt < 200) { showToast('Minimum deposit is 200 ৳'); return; }
    if (!trx) { showToast('Please enter a transaction ID for deposits'); return; }
  } else {
    if (amt < 1000) { showToast('Minimum withdrawal is 1000 ৳'); return; }
    if (p.balance < amt) { showToast('Insufficient balance'); return; }
  }
  state.requests.push({ id:'r' + Date.now(), profileId:p.id, profileName:p.name, type:depMode, amount:amt, method:selectedPayment, trxId:depMode === 'deposit' ? trx : '', withdrawNumber:document.getElementById('withdrawNumber').value.trim(), status:'pending' });
  saveState();
  document.getElementById('depAmt').value = '';
  document.getElementById('trxId').value = '';
  document.getElementById('withdrawNumber').value = '';
  closeModal('depModal');
  showToast(`Request sent to the host: ${depMode} ${fmt(amt)} ৳ 🎉`);
}
function renderHostRequestList(){
  const list = state.requests.filter(r => r.status === 'pending');
  const el = document.getElementById('hostRequestList');
  if (!list.length) { el.innerHTML = '<div class="emptyNote">No pending requests.</div>'; return; }
  el.innerHTML = list.map(r => `
    <div class="reqRow">
      <div class="top"><span><b>${r.profileName}</b> wants to ${r.type} <b style="color:var(--gold)">${fmt(r.amount)}</b> ৳</span></div>
      <div class="hostNote">Method: ${r.method || 'n/a'} · TX: ${r.trxId || 'n/a'}${r.withdrawNumber ? ` · Number: ${r.withdrawNumber}` : ''}</div>
      <div class="btns">
        <button class="approveBtn" onclick="resolveRequest('${r.id}', true)">Approve</button>
        <button class="denyBtn" onclick="resolveRequest('${r.id}', false)">Deny</button>
      </div>
    </div>`).join('');
}
function resolveRequest(id, approve){
  const r = state.requests.find(x => x.id === id);
  if (!r) return;
  if (approve) {
    const p = state.profiles.find(x => x.id === r.profileId);
    if (!p) { r.status = 'denied'; }
    else if (r.type === 'deposit') { p.balance += r.amount; r.status = 'approved'; }
    else if (p.balance >= r.amount) { p.balance -= r.amount; r.status = 'approved'; }
    else { r.status = 'denied'; showToast(`${p.name} does not have enough balance for this withdrawal.`); }
  } else { r.status = 'denied'; }
  saveState(); refreshHeader(); renderHostRequestList(); renderHostPlayerList();
}

/* ================================= ADMIN GAME MANAGEMENT ================================= */
function renderSportsFeed(){
  const sportsEl = document.getElementById('sportsGrid');
  if (!sportsEl) return;
  const feed = [
    { league:'Premier League', match:'Arsenal vs Chelsea', home:'Arsenal', away:'Chelsea', odds:{home:1.82, draw:3.4, away:4.2} },
    { league:'La Liga', match:'Real Madrid vs Barca', home:'Real Madrid', away:'Barca', odds:{home:1.71, draw:3.6, away:4.1} },
    { league:'Bangladesh Premier', match:'Dhaka vs Chittagong', home:'Dhaka', away:'Chittagong', odds:{home:1.95, draw:3.25, away:3.8} }
  ];
  sportsEl.innerHTML = feed.map(item => `
    <div class="sportsCard">
      <div class="top"><span>${item.league}</span><span style="color:var(--gold)">House edge 4%</span></div>
      <div style="font-size:12px;color:var(--muted)">${item.match}</div>
      <div class="oddsRow">
        <button class="oddBtn" onclick="placeSportsBet('${item.home}', ${item.odds.home})">${item.home}<strong>${item.odds.home.toFixed(2)}</strong></button>
        <button class="oddBtn" onclick="placeSportsBet('Draw', ${item.odds.draw})">Draw<strong>${item.odds.draw.toFixed(2)}</strong></button>
        <button class="oddBtn" onclick="placeSportsBet('${item.away}', ${item.odds.away})">${item.away}<strong>${item.odds.away.toFixed(2)}</strong></button>
      </div>
    </div>`).join('');
}
function placeSportsBet(selection, odds){
  const p = currentProfile();
  if (!p) return;
  const bet = Math.min(50, p.balance * 0.1);
  if (!spendBalance(bet)) { showToast('Insufficient balance'); return; }
  addBalance(bet * odds);
  recordWin(bet * odds);
  showToast(`Sports bet placed on ${selection} at ${odds.toFixed(2)}x`);
}
function renderAdminGames(){
  const el = document.getElementById('hostGameList');
  if (!el) return;
  el.innerHTML = (state.games || []).map(g=>`
    <div class="reqRow">
      <div class="top"><span><b>${g.icon || '🎮'} ${g.title}</b> · <span style="color:var(--muted)">${g.desc || ''}</span></span><span>${g.enabled===false?'Disabled':'Enabled'}</span></div>
      <div class="btns">
        <button class="approveBtn" onclick="toggleGame('${g.id}')">${g.enabled===false?'Enable':'Disable'}</button>
        <button class="denyBtn" onclick="removeGame('${g.id}')">Remove</button>
      </div>
    </div>`).join('');
}
function addAdminGame(){
  const name = document.getElementById('adminGameName').value.trim();
  const icon = document.getElementById('adminGameIcon').value.trim() || '🎮';
  const desc = document.getElementById('adminGameDesc').value.trim() || 'Custom game';
  if (!name) return;
  const key = slugify(name) || `game-${Date.now()}`;
  state.games.push({ id:key, title:name, desc, icon, enabled:true });
  saveState(); renderLobby(); renderAdminGames();
  document.getElementById('adminGameName').value=''; document.getElementById('adminGameIcon').value=''; document.getElementById('adminGameDesc').value='';
  showToast(`Added ${name}`);
}
function toggleGame(id){
  const game = state.games.find(g=>g.id===id);
  if (!game) return;
  game.enabled = !game.enabled;
  saveState(); renderLobby(); renderAdminGames();
}
function removeGame(id){
  state.games = state.games.filter(g=>g.id!==id);
  saveState(); renderLobby(); renderAdminGames();
}

/* ================================= HOST PANEL: players ================================= */
function renderHostPlayerList(){
  const el = document.getElementById('hostPlayerList');
  el.innerHTML = state.profiles.map(p=>`
    <div class="plyRow">
      <span class="nm">${p.avatar} ${p.name}${p.isHost?' 👑':''}</span>
      <span class="bal">${fmt(p.balance)} chips</span>
      <div class="btns">
        <button onclick="hostAdjust('${p.id}', 10)">+10</button>
        <button onclick="hostAdjust('${p.id}', 100)">+100</button>
        <button onclick="hostAdjust('${p.id}', -10)">−10</button>
        <button onclick="hostReset('${p.id}')" title="Reset to 1000">↺</button>
      </div>
    </div>`).join('');
}
function hostAdjust(id, amt){ const p=state.profiles.find(x=>x.id===id); if(!p) return; p.balance=Math.max(0,p.balance+amt); saveState(); refreshHeader(); renderHostPlayerList(); }
function hostReset(id){ const p=state.profiles.find(x=>x.id===id); if(!p) return; p.balance=1000; saveState(); refreshHeader(); renderHostPlayerList(); }

/* ================================= VAMPIRE / CRYSTAL ================================= */
const vampireSymbols=['🧛','🦇','🩸','💀'];
const crystalSymbols=['💎','🔷','🌈','✨'];
let vampireAmount=5;
function vampireSliderChange(v){ vampireAmount=Math.max(0.1,parseFloat(v)); document.getElementById('vampireAmtLabel').textContent=vampireAmount.toFixed(2); }
function crystalSliderChange(v){ crystalAmount=Math.max(0.1,parseFloat(v)); document.getElementById('crystalAmtLabel').textContent=crystalAmount.toFixed(2); }
function makeVampireBoard(){ const board=[]; for(let i=0;i<9;i++) board.push(vampireSymbols[Math.floor(Math.random()*vampireSymbols.length)]); return board; }
function renderVampireBoard(board){ document.getElementById('vampireBoard').innerHTML = board.map(cell=>`<div class="vampireCell">${cell}</div>`).join(''); }
function spinVampire(){ if(!spendBalance(vampireAmount)){ document.getElementById('vampireResult').textContent='Not enough balance'; return; } const board=makeVampireBoard(); renderVampireBoard(board); const win = board[0]===board[1]&&board[1]===board[2] || board[3]===board[4]&&board[4]===board[5] || board[6]===board[7]&&board[7]===board[8]; if(win){ const payout=vampireAmount*3.5; addBalance(payout); recordWin(payout); document.getElementById('vampireResult').textContent=`🧛 Vampire curse hit! +${payout.toFixed(2)} ৳`; } else { recordLoss(); document.getElementById('vampireResult').textContent='No match — try again'; } }
function renderCrystalBoard(){ const board=[]; for(let i=0;i<9;i++) board.push(crystalSymbols[Math.floor(Math.random()*crystalSymbols.length)]); document.getElementById('crystalGrid').innerHTML=board.map(c=>`<div class="crystalCell">${c}</div>`).join(''); return board; }
function spinCrystal(){ if(!spendBalance(crystalAmount)){ document.getElementById('crystalResult').textContent='Not enough balance'; return; } const board=renderCrystalBoard(); const win = board[0]===board[1]&&board[1]===board[2] || board[3]===board[4]&&board[4]===board[5] || board[6]===board[7]&&board[7]===board[8]; if(win){ const payout=crystalAmount*4.2; addBalance(payout); recordWin(payout); document.getElementById('crystalResult').textContent=`💎 Crystal burst! +${payout.toFixed(2)} ৳`; } else { recordLoss(); document.getElementById('crystalResult').textContent='The crystals faded — try again'; } }
let crystalAmount=5;

/* ================================= SOUND ================================= */
let soundOn=true; let actx=null;
function ensureAudio(){ if(!actx){ actx = new (window.AudioContext||window.webkitAudioContext)(); } return actx; }
document.getElementById('soundBtn').onclick = ()=>{ soundOn=!soundOn; document.getElementById('soundBtn').textContent=soundOn?'🔊':'🔇'; if(!soundOn) stopEngine(); };
let engineOsc=null;
function startEngine(){ if(!soundOn) return; const ac=ensureAudio(); stopEngine(); engineOsc=ac.createOscillator(); const gain=ac.createGain(); engineOsc.type='sawtooth'; engineOsc.frequency.value=90; gain.gain.value=0.035; engineOsc.connect(gain).connect(ac.destination); engineOsc.start(); }
function updateEnginePitch(mult){ if(engineOsc) engineOsc.frequency.setTargetAtTime(90+Math.min(mult,20)*10, ensureAudio().currentTime,0.05); }
function stopEngine(){ if(engineOsc){ try{engineOsc.stop();}catch(e){} engineOsc=null; } }
function playTone(freq,dur,type='sine',vol=0.15,delay=0){ if(!soundOn) return; const ac=ensureAudio(); const o=ac.createOscillator(),g=ac.createGain(); o.type=type; o.frequency.value=freq; g.gain.value=vol; o.connect(g).connect(ac.destination); const t0=ac.currentTime+delay; o.start(t0); g.gain.exponentialRampToValueAtTime(0.001,t0+dur); o.stop(t0+dur); }
function playCashoutSound(){ [660,880,1100].forEach((f,i)=>playTone(f,0.18,'triangle',0.12,i*0.07)); }
function playCrashSound(){ if(!soundOn) return; const ac=ensureAudio(); const bufSize=ac.sampleRate*0.4; const buf=ac.createBuffer(1,bufSize,ac.sampleRate); const data=buf.getChannelData(0); for(let i=0;i<bufSize;i++) data[i]=(Math.random()*2-1)*(1-i/bufSize); const noise=ac.createBufferSource(); noise.buffer=buf; const g=ac.createGain(); g.gain.value=0.25; noise.connect(g).connect(ac.destination); noise.start(); playTone(70,0.5,'square',0.2,0); }
function playSpinSound(){ playTone(220,0.08,'square',0.05); }
function playWinSound(){ [523,659,784,1046].forEach((f,i)=>playTone(f,0.2,'triangle',0.1,i*0.09)); }
function playLoseSound(){ playTone(140,0.35,'sawtooth',0.12); }
function playClickSound(){ playTone(300,0.05,'square',0.05); }

/* ================================= HOST RIG STATE ================================= */
const hostState = { aviatorForceCrash:null, wheelForceIndex:null, slotsForce:null, hiloForce:null };

/* ================================= AVIATOR ================================= */
const GAME = { state:'waiting', mult:1, startTime:0, crashPoint:1 };
const history = [];
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
function resizeCanvas(){ const wrap=cv.parentElement; if(!wrap.clientWidth) return; cv.width=wrap.clientWidth*devicePixelRatio; cv.height=wrap.clientHeight*devicePixelRatio; cv.style.width=wrap.clientWidth+'px'; cv.style.height=wrap.clientHeight+'px'; ctx.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0); drawCurve(GAME.mult); }
window.addEventListener('resize', resizeCanvas);
const avSlots = [{ amount:1.00, placed:false, cashedOut:false, cashoutAt:null, auto:false, autoTarget:2.00 }, { amount:5.00, placed:false, cashedOut:false, cashoutAt:null, auto:false, autoTarget:2.00 }];
function makeCrashPoint(){ if(hostState.aviatorForceCrash!=null){ const v=hostState.aviatorForceCrash; hostState.aviatorForceCrash=null; document.getElementById('hostAvStatus').textContent='No rig set — next crash is random.'; return Math.max(1.00,v); } const r=Math.random(); if(r<0.03) return 1.00; let cp=0.97/(1-Math.min(r,0.9999)); return Math.max(1.00,Math.min(Math.floor(cp*100)/100,500)); }
function tierClass(m){ if(m<2) return 'c-low'; if(m<10) return 'c-mid'; return 'c-high'; }
function pushHistory(m){ history.unshift(m); if(history.length>25) history.pop(); document.getElementById('history').innerHTML=history.map(m=>`<div class="hchip ${tierClass(m)}">${m.toFixed(2)}x</div>`).join(''); }
function renderAvPanelStructure(i){ const s=avSlots[i]; const el=document.getElementById('panel'+i); const flying=GAME.state==='flying'; const betting=GAME.state==='waiting'; let btnHTML; if (s.placed && flying && !s.cashedOut){ btnHTML=`<button class="betBtn cashout" id="cashBtn${i}" onclick="cashOut(${i})">CASH OUT<small id="potential${i}">${(s.amount*GAME.mult).toFixed(2)} chips</small></button>`; } else if (s.placed && !flying){ btnHTML=`<button class="betBtn cancel" onclick="cancelBet(${i})">CANCEL<small>${s.amount.toFixed(2)} chips</small></button>`; } else if (s.placed && flying && s.cashedOut){ btnHTML=`<button class="betBtn" disabled>CASHED ${s.cashoutAt.toFixed(2)}x<small>+${(s.amount*s.cashoutAt).toFixed(2)} chips</small></button>`; } else if (!betting){ btnHTML=`<button class="betBtn cancel" disabled>NEXT ROUND<small>wait for betting phase</small></button>`; } else { btnHTML=`<button class="betBtn" onclick="placeBet(${i})">BET<small>${s.amount.toFixed(2)} chips</small></button>`; } el.innerHTML=`<div class="amtRow"><button onclick="adjustAmt(${i},-1)">−</button><input type="number" step="0.10" min="0.10" value="${s.amount.toFixed(2)}" onchange="setAmt(${i}, this.value)" ${s.placed?'disabled':''}><button onclick="adjustAmt(${i},1)">+</button></div><input type="range" min="0.1" max="200" step="0.1" value="${s.amount}" oninput="setAmt(${i}, this.value)" ${s.placed?'disabled':''}><div class="quickRow"><button onclick="setAmt(${i}, 1)">1</button><button onclick="setAmt(${i}, 5)">5</button><button onclick="setAmt(${i}, 20)">20</button><button onclick="setAmt(${i}, 100)">100</button></div>${btnHTML}<div class="autoRow"><label><div class="switch ${s.auto?'on':''}" onclick="toggleAuto(${i})"><div class="knob"></div></div> Auto cash out at</label><input class="autoAmt" type="number" step="0.1" min="1.01" value="${s.autoTarget.toFixed(2)}" onchange="setAutoTarget(${i}, this.value)"></div>`; }
function renderAvPanels(){ for(let i=0;i<2;i++) renderAvPanelStructure(i); }
function updateAvPanelValue(i){ const s=avSlots[i]; if(!(s.placed && GAME.state==='flying' && !s.cashedOut)) return; const el=document.getElementById('potential'+i); if(el) el.textContent=(s.amount*GAME.mult).toFixed(2)+' chips'; }
function adjustAmt(i,dir){ if(avSlots[i].placed) return; avSlots[i].amount=Math.max(0.10,+(avSlots[i].amount+dir*(avSlots[i].amount>=10?5:1)).toFixed(2)); renderAvPanelStructure(i); }
function setAmt(i,v){ if(avSlots[i].placed) return; avSlots[i].amount=Math.max(0.10, +(parseFloat(v)||0.10).toFixed(2)); renderAvPanelStructure(i); }
function setAutoTarget(i,v){ avSlots[i].autoTarget=Math.max(1.01,+(parseFloat(v)||1.01).toFixed(2)); }
function toggleAuto(i){ avSlots[i].auto=!avSlots[i].auto; renderAvPanelStructure(i); }
function placeBet(i){ const s=avSlots[i]; if(s.placed || GAME.state!=='waiting') return; if(!spendBalance(s.amount)){ flashMessage('Not enough chips'); return; } s.placed=true; s.cashedOut=false; s.cashoutAt=null; playClickSound(); renderAvPanelStructure(i); }
function cancelBet(i){ const s=avSlots[i]; if(!s.placed || GAME.state!=='waiting') return; addBalance(s.amount); s.placed=false; renderAvPanelStructure(i); }
function cashOut(i){ const s=avSlots[i]; if(!s.placed || s.cashedOut || GAME.state!=='flying') return; s.cashedOut=true; s.cashoutAt=GAME.mult; const payout=s.amount*GAME.mult; addBalance(payout); recordWin(payout); playCashoutSound(); renderAvPanelStructure(i); }
function flashMessage(msg){ const st=document.getElementById('status'); st.textContent=msg; setTimeout(()=>{ if(GAME.state) updateStatusText(); },1200); }
function updateStatusText(){ const st=document.getElementById('status'); st.textContent = GAME.state==='waiting' ? 'NEXT ROUND STARTING…' : ''; }
const BETTING_MS=5000, CRASHED_MS=2500;
function startWaiting(){ GAME.state='waiting'; GAME.mult=1; document.getElementById('multOverlay').classList.remove('crashedState'); document.getElementById('multNum').classList.remove('crashed'); document.getElementById('multNum').textContent='1.00x'; document.getElementById('status').textContent='NEXT ROUND STARTING…'; renderAvPanels(); drawCurve(1); let remaining=BETTING_MS; const bar=setInterval(()=>{ remaining-=100; document.getElementById('status').textContent=`NEXT ROUND IN ${Math.max(0,remaining/1000).toFixed(1)}s`; if(remaining<=0){ clearInterval(bar); startFlying(); } },100); }
function startFlying(){ GAME.state='flying'; GAME.crashPoint=makeCrashPoint(); GAME.startTime=performance.now(); document.getElementById('status').textContent=''; renderAvPanels(); startEngine(); requestAnimationFrame(tick); }
function growth(t){ return Math.pow(Math.E, 0.17*t); }
function tick(now){ if(GAME.state!=='flying') return; const t=(now-GAME.startTime)/1000; GAME.mult=Math.max(1,growth(t)); updateEnginePitch(GAME.mult); if(GAME.mult>=GAME.crashPoint){ GAME.mult=GAME.crashPoint; drawCurve(GAME.mult); document.getElementById('multNum').textContent=GAME.mult.toFixed(2)+'x'; doCrash(); return; } avSlots.forEach((s,i)=>{ if(s.placed && !s.cashedOut && s.auto && GAME.mult>=s.autoTarget) cashOut(i); else updateAvPanelValue(i); }); document.getElementById('multNum').textContent=GAME.mult.toFixed(2)+'x'; drawCurve(GAME.mult); requestAnimationFrame(tick); }
function doCrash(){ GAME.state='crashed'; stopEngine(); playCrashSound(); pushHistory(GAME.crashPoint); document.getElementById('multOverlay').classList.add('crashedState'); document.getElementById('multNum').classList.add('crashed'); document.getElementById('status').textContent='FLEW AWAY'; avSlots.forEach(s=>{ if(s.placed && !s.cashedOut) recordLoss(); }); const flash=document.getElementById('flash'); flash.style.transition='none'; flash.style.opacity='0.35'; requestAnimationFrame(()=>{ flash.style.transition='opacity .6s'; flash.style.opacity='0'; }); setTimeout(()=>{ avSlots.forEach(s=>{ s.placed=false; s.cashedOut=false; s.cashoutAt=null; }); startWaiting(); }, CRASHED_MS); }
function drawCurve(mult){ const w=cv.clientWidth, h=cv.clientHeight; if(!w||!h) return; ctx.clearRect(0,0,w,h); ctx.save(); ctx.globalAlpha=0.06; ctx.strokeStyle='#fff'; const cx=w*0.08, cy=h*0.95; for(let a=0;a<10;a++){ ctx.beginPath(); ctx.moveTo(cx,cy); const ang=-Math.PI/2+(a-4.5)*0.12; ctx.lineTo(cx+Math.cos(ang)*Math.max(w,h)*1.4, cy+Math.sin(ang)*Math.max(w,h)*1.4); ctx.stroke(); } ctx.restore(); const padL=w*0.06,padB=h*0.08,padT=h*0.10,padR=w*0.06; const plotW=w-padL-padR, plotH=h-padT-padB; const maxT=Math.log(Math.max(mult,1.01))/0.17; const viewT=Math.max(maxT*1.05,1); const viewMult=Math.max(mult*1.15,2); function pt(t){ const m=growth(t); const x=padL+(t/viewT)*plotW; const y=h-padB-(Math.min(m,viewMult)-1)/(viewMult-1)*plotH; return [x,y]; } ctx.beginPath(); const steps=60; ctx.moveTo(padL,h-padB); let lastX=padL,lastY=h-padB; for(let i=0;i<=steps;i++){ const t=(i/steps)*maxT; const [x,y]=pt(t); ctx.lineTo(x,y); lastX=x; lastY=y; } ctx.lineTo(lastX,h-padB); ctx.closePath(); const grad=ctx.createLinearGradient(0,padT,0,h-padB); grad.addColorStop(0,'rgba(230,57,70,0.85)'); grad.addColorStop(1,'rgba(230,57,70,0.05)'); ctx.fillStyle=grad; ctx.fill(); ctx.beginPath(); ctx.moveTo(padL,h-padB); for(let i=0;i<=steps;i++){ const t=(i/steps)*maxT; const [x,y]=pt(t); ctx.lineTo(x,y); } ctx.strokeStyle='#ff3b4e'; ctx.lineWidth=3; ctx.stroke(); ctx.save(); ctx.translate(lastX,lastY); const dt=0.001; const [px,py]=pt(Math.max(0,maxT-dt)); const angle=Math.atan2(lastY-py,lastX-px); ctx.rotate(angle); ctx.font='22px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillText('✈️',0,0); ctx.restore(); }
renderAvPanels(); startWaiting();

/* ================================= WHEEL ================================= */
const wheelSegs = [{label:'0x',mult:0,color:'#3a4453'},{label:'1.5x',mult:1.5,color:'#22303f'},{label:'2x',mult:2,color:'#8a3ffc'},{label:'0x',mult:0,color:'#3a4453'},{label:'3x',mult:3,color:'#e63946'},{label:'1x',mult:1,color:'#22303f'},{label:'5x',mult:5,color:'#ffb100'},{label:'0x',mult:0,color:'#3a4453'},{label:'2x',mult:2,color:'#8a3ffc'},{label:'10x',mult:10,color:'#00c853'}];
let wheelAmount=5;
function buildWheelSVG(){ const svg=document.getElementById('wheelSvg'); const n=wheelSegs.length,cx=100,cy=100,r=95; let html=''; for(let i=0;i<n;i++){ const a0=(i/n)*2*Math.PI-Math.PI/2; const a1=((i+1)/n)*2*Math.PI-Math.PI/2; const x0=cx+r*Math.cos(a0),y0=cy+r*Math.sin(a0); const x1=cx+r*Math.cos(a1),y1=cy+r*Math.sin(a1); html+=`<path d="M${cx},${cy} L${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 0,1 ${x1.toFixed(2)},${y1.toFixed(2)} Z" fill="${wheelSegs[i].color}" stroke="#0e1116" stroke-width="1"/>`; const mid=(a0+a1)/2; const tx=cx+r*0.65*Math.cos(mid),ty=cy+r*0.65*Math.sin(mid); html+=`<text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" fill="#fff" font-size="11" font-weight="700" text-anchor="middle" dominant-baseline="middle" transform="rotate(${(mid*180/Math.PI+90).toFixed(1)} ${tx.toFixed(2)} ${ty.toFixed(2)})">${wheelSegs[i].label}</text>`; } svg.innerHTML=html; }
buildWheelSVG();
function wheelSliderChange(v){ wheelAmount=Math.max(0.1,parseFloat(v)); document.getElementById('wheelAmtLabel').textContent=wheelAmount.toFixed(2); }
function wheelAdjust(dir){ wheelAmount=Math.max(0.1,+(wheelAmount+dir*(wheelAmount>=10?5:1)).toFixed(2)); document.getElementById('wheelSlider').value=wheelAmount; document.getElementById('wheelAmtLabel').textContent=wheelAmount.toFixed(2); }
let wheelSpinning=false, wheelRotation=0;
function spinWheel(){ if(wheelSpinning) return; if(!spendBalance(wheelAmount)){ document.getElementById('wheelResult').textContent='Not enough chips'; return; } wheelSpinning=true; document.getElementById('wheelSpinBtn').disabled=true; document.getElementById('wheelResult').textContent='Spinning…'; playSpinSound(); let targetIndex; if(hostState.wheelForceIndex!=null){ targetIndex=hostState.wheelForceIndex; hostState.wheelForceIndex=null; document.getElementById('hostWheelStatus').textContent='No rig set — next spin is random.'; } else { targetIndex=Math.floor(Math.random()*wheelSegs.length); } const n=wheelSegs.length; const segAngle=360/n; const targetCenter=targetIndex*segAngle+segAngle/2; const spins=5; const finalRotation=wheelRotation+spins*360+(360-targetCenter)-(wheelRotation%360); wheelRotation=finalRotation; document.getElementById('wheelSvg').style.transform=`rotate(${finalRotation}deg)`; setTimeout(()=>{ const seg=wheelSegs[targetIndex]; const payout=wheelAmount*seg.mult; if(payout>0){ addBalance(payout); recordWin(payout); playWinSound(); document.getElementById('wheelResult').textContent=`🎉 Landed on ${seg.label} — won ${payout.toFixed(2)} chips!`; document.getElementById('wheelResult').style.color='var(--green)'; } else { recordLoss(); playLoseSound(); document.getElementById('wheelResult').textContent=`Landed on ${seg.label} — better luck next spin!`; document.getElementById('wheelResult').style.color='var(--red)'; } wheelSpinning=false; document.getElementById('wheelSpinBtn').disabled=false; }, 4100); }
(function populateHostWheelSel(){ const sel=document.getElementById('hostWheelSel'); sel.innerHTML='<option value="">Random</option>'+wheelSegs.map((s,i)=>`<option value="${i}">${s.label} (segment ${i+1})</option>`).join(''); })();

/* ================================= SLOTS ================================= */
const slotSymbols=['🍒','🍋','🔔','⭐','💎','7️⃣']; const slotPayouts={'🍒':2,'🍋':3,'🔔':5,'⭐':8,'💎':15,'7️⃣':50}; let slotsAmount=5, slotsSpinning=false;
function slotsSliderChange(v){ slotsAmount=Math.max(0.1,parseFloat(v)); document.getElementById('slotsAmtLabel').textContent=slotsAmount.toFixed(2); }
function slotsAdjust(dir){ slotsAmount=Math.max(0.1,+(slotsAmount+dir*(slotsAmount>=10?5:1)).toFixed(2)); document.getElementById('slotsSlider').value=slotsAmount; document.getElementById('slotsAmtLabel').textContent=slotsAmount.toFixed(2); }
function randSymbol(){ return slotSymbols[Math.floor(Math.random()*slotSymbols.length)]; }
function spinSlots(){ if(slotsSpinning) return; if(!spendBalance(slotsAmount)){ document.getElementById('slotsResult').textContent='Not enough chips'; return; } slotsSpinning=true; document.getElementById('slotsSpinBtn').disabled=true; document.getElementById('slotsResult').textContent='Spinning…'; const reels=[0,1,2].map(i=>document.getElementById('reel'+i)); reels.forEach(r=>r.classList.add('spin')); let final; const force=hostState.slotsForce; if(force==='jackpot'){ final=['7️⃣','7️⃣','7️⃣']; } else if(force==='win'){ const s=randSymbol(); final=[s,s,s]; } else if(force==='lose'){ let a=randSymbol(), b=randSymbol(); while(b===a) b=randSymbol(); final=[a,b,randSymbol()]; while(final[2]===final[0] && final[0]===final[1]) final[2]=randSymbol(); } else { final=[randSymbol(),randSymbol(),randSymbol()]; } if(force){ hostState.slotsForce=null; document.getElementById('hostSlotsStatus').textContent='No rig set — next spin is random.'; } const spinInterval=setInterval(()=>{ reels.forEach(r=>r.textContent=randSymbol()); playSpinSound(); },90); let stopped=0; [0,1,2].forEach((i)=>{ setTimeout(()=>{ reels[i].classList.remove('spin'); reels[i].textContent=final[i]; stopped++; if(stopped===3){ clearInterval(spinInterval); evalSlots(final); } }, 900+i*400); }); }
function evalSlots(final){ let payout=0; if(final[0]===final[1] && final[1]===final[2]) payout=slotsAmount*slotPayouts[final[0]]; if(payout>0){ addBalance(payout); recordWin(payout); playWinSound(); document.getElementById('slotsResult').textContent=final[0]==='7️⃣'?`💎 JACK কাঠগড়ায়! +${payout.toFixed(2)} chips!`:`🎉 Won ${payout.toFixed(2)} chips!`; document.getElementById('slotsResult').style.color='var(--green)'; } else { recordLoss(); playLoseSound(); document.getElementById('slotsResult').textContent='No match — spin again!'; document.getElementById('slotsResult').style.color='var(--red)'; } slotsSpinning=false; document.getElementById('slotsSpinBtn').disabled=false; }

/* ================================= HI-LO ================================= */
const CARD_VALUES=['2','3','4','5','6','7','8','9','10','J','Q','K','A']; const CARD_SUITS=['♠','♥','♦','♣']; let hiloCurrent=null,hiloPot=0,hiloStreak=0,hiloPlaying=false;
function renderCard(card){ const box=document.getElementById('hiloCard'); box.textContent=card.label+card.suit; box.className='cardBox '+((card.suit==='♥'||card.suit==='♦')?'red':'black'); }
function randomCard(){ const v=Math.floor(Math.random()*13); const s=CARD_SUITS[Math.floor(Math.random()*4)]; return { value:v,label:CARD_VALUES[v],suit:s }; }
function hiloStart(){ if(hiloPlaying) return; const amt=Math.max(0.1, parseFloat(document.getElementById('hiloAmt').value)||0.1); if(!spendBalance(amt)){ document.getElementById('hiloCard').textContent='💸'; return; } hiloPot=amt; hiloStreak=0; hiloPlaying=true; hiloCurrent=randomCard(); renderCard(hiloCurrent); document.getElementById('hiloPot').textContent=hiloPot.toFixed(2); document.getElementById('hiloStreak').textContent=hiloStreak; document.getElementById('hiloBetRow').style.display='none'; document.getElementById('hiloPlayRow').style.display='flex'; document.getElementById('hiloCashout').style.display='block'; playClickSound(); }
function hiloGuess(dir){ if(!hiloPlaying) return; let nextVal; const force=hostState.hiloForce; if(force==='higher') nextVal=Math.min(12,hiloCurrent.value+1+Math.floor(Math.random()*2)); else if(force==='lower') nextVal=Math.max(0,hiloCurrent.value-1-Math.floor(Math.random()*2)); else nextVal=Math.floor(Math.random()*13); if(force){ hostState.hiloForce=null; document.getElementById('hostHiloStatus').textContent='No rig set — next card is random.'; } const nextCard={ value:nextVal, label:CARD_VALUES[nextVal], suit:CARD_SUITS[Math.floor(Math.random()*4)] }; const correct=(dir==='higher'&&nextVal>hiloCurrent.value)||(dir==='lower'&&nextVal<hiloCurrent.value); const tie=nextVal===hiloCurrent.value; setTimeout(()=>{ renderCard(nextCard); hiloCurrent=nextCard; if(tie){ document.getElementById('hiloCard').textContent+=' (push)'; return; } if(correct){ hiloStreak++; hiloPot*=1.9; document.getElementById('hiloPot').textContent=hiloPot.toFixed(2); document.getElementById('hiloStreak').textContent=hiloStreak; playCashoutSound(); } else { recordLoss(); playLoseSound(); hiloPot=0; hiloPlaying=false; document.getElementById('hiloPot').textContent='0.00'; document.getElementById('hiloBetRow').style.display='flex'; document.getElementById('hiloPlayRow').style.display='none'; document.getElementById('hiloCashout').style.display='none'; } },200); }
function hiloCashOut(){ if(!hiloPlaying || hiloPot<=0) return; addBalance(hiloPot); recordWin(hiloPot); playWinSound(); hiloPlaying=false; hiloPot=0; document.getElementById('hiloPot').textContent='0.00'; document.getElementById('hiloBetRow').style.display='flex'; document.getElementById('hiloPlayRow').style.display='none'; document.getElementById('hiloCashout').style.display='none'; }

/* ================================= ROULETTE ================================= */
let rouletteAmount=5, rouletteChoice='red', rouletteSpinning=false; let rouletteRotation=0;
function rouletteSliderChange(v){ rouletteAmount=Math.max(0.1,parseFloat(v)); document.getElementById('rouletteAmtLabel').textContent=rouletteAmount.toFixed(2); }
function setRouletteChoice(choice){ rouletteChoice=choice; document.querySelectorAll('#rouletteRedBtn,#rouletteBlackBtn,#rouletteEvenBtn').forEach(btn=>btn.classList.toggle('active',btn.id===`${choice==='red'?'rouletteRedBtn':choice==='black'?'rouletteBlackBtn':'rouletteEvenBtn'}`)); }
function spinRoulette(){ if(rouletteSpinning) return; if(!spendBalance(rouletteAmount)){ document.getElementById('rouletteResult').textContent='Not enough chips'; return; } rouletteSpinning=true; document.getElementById('rouletteSpinBtn').disabled=true; document.getElementById('rouletteResult').textContent='Spinning…'; playSpinSound(); const result = Math.floor(Math.random()*3); const colorResult = result===0?'red':result===1?'black':'green'; const win = (rouletteChoice==='red' && colorResult==='red') || (rouletteChoice==='black' && colorResult==='black') || (rouletteChoice==='even' && result%2===0 && colorResult!=='green'); const payout = win ? rouletteAmount*1.95 : 0; rouletteRotation += 1080 + Math.floor(Math.random()*360); document.getElementById('rouletteWheel').style.transform=`rotate(${rouletteRotation}deg)`; setTimeout(()=>{ if(win){ addBalance(payout); recordWin(payout); playWinSound(); document.getElementById('rouletteResult').textContent=`🎉 ${rouletteChoice} hit — won ${payout.toFixed(2)} chips`; document.getElementById('rouletteResult').style.color='var(--green)'; } else { recordLoss(); playLoseSound(); document.getElementById('rouletteResult').textContent='Missed — try again'; document.getElementById('rouletteResult').style.color='var(--red)'; } rouletteSpinning=false; document.getElementById('rouletteSpinBtn').disabled=false; }, 3800); }

/* ================================= COIN FLIP ================================= */
let coinAmount=5, coinChoice='heads';
function coinSliderChange(v){ coinAmount=Math.max(0.1,parseFloat(v)); document.getElementById('coinAmtLabel').textContent=coinAmount.toFixed(2); }
function setCoinChoice(choice){ coinChoice=choice; document.getElementById('coinHeadsBtn').classList.toggle('active', choice==='heads'); document.getElementById('coinTailsBtn').classList.toggle('active', choice==='tails'); }
function flipCoin(){ if(!spendBalance(coinAmount)){ document.getElementById('coinResult').textContent='Not enough chips'; return; } const face=Math.random() < 0.5 ? 'heads' : 'tails'; const coin=document.getElementById('coinFace'); coin.textContent='🪙'; coin.className='coin '+face; playSpinSound(); setTimeout(()=>{ const win = face===coinChoice; if(win){ const payout=coinAmount*1.95; addBalance(payout); recordWin(payout); playWinSound(); document.getElementById('coinResult').textContent=`🎉 ${face.toUpperCase()}! You won ${payout.toFixed(2)} chips`; document.getElementById('coinResult').style.color='var(--green)'; } else { recordLoss(); playLoseSound(); document.getElementById('coinResult').textContent=`😬 ${face.toUpperCase()}! Try again`; document.getElementById('coinResult').style.color='var(--red)'; } }, 900); }

/* ================================= HOST RIG ACTIONS ================================= */
function hostSetAviator(){ const v=parseFloat(document.getElementById('hostAvCrash').value); if(!v||v<1) return; hostState.aviatorForceCrash=v; document.getElementById('hostAvStatus').textContent=`Rigged: next round will crash at exactly ${v.toFixed(2)}x`; }
function hostClearAviator(){ hostState.aviatorForceCrash=null; document.getElementById('hostAvStatus').textContent='No rig set — next crash is random.'; }
function hostSetWheel(){ const v=document.getElementById('hostWheelSel').value; if(v==='') return; hostState.wheelForceIndex=parseInt(v); document.getElementById('hostWheelStatus').textContent=`Rigged: next spin lands on ${wheelSegs[v].label}`; }
function hostClearWheel(){ hostState.wheelForceIndex=null; document.getElementById('hostWheelStatus').textContent='No rig set — next spin is random.'; }
function hostSetSlots(){ const v=document.getElementById('hostSlotsSel').value; if(v==='') return; hostState.slotsForce=v; document.getElementById('hostSlotsStatus').textContent=`Rigged: next spin will ${v==='jackpot'?'hit the 7️⃣ jackpot':v==='win'?'be a win':'be a loss'}`; }
function hostClearSlots(){ hostState.slotsForce=null; document.getElementById('hostSlotsStatus').textContent='No rig set — next spin is random.'; }
function hostSetHilo(){ const v=document.getElementById('hostHiloSel').value; if(v==='') return; hostState.hiloForce=v; document.getElementById('hostHiloStatus').textContent=`Rigged: next card will be ${v}`; }
function hostClearHilo(){ hostState.hiloForce=null; document.getElementById('hostHiloStatus').textContent='No rig set — next card is random.'; }

/* ================================= INIT ================================= */
state = loadState();
renderLobby(); refreshHeader(); renderHostPlayerList(); renderHostRequestList(); renderAdminGames();
checkAdminRoute();
initFirebase();