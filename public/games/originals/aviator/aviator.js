/* BD win777 Aviator — Firebase Compat client + server-authoritative gameplay.
 * The browser only renders the plane and sends player actions. The API owns the
 * rounds, provably fair crash points, wallet debits, payouts and game state.
 */
(() => {
  'use strict';

  const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyBYgC9_4_Sv2Ikqw5I2gKUWYJ-lhAybNRE',
    authDomain: 'kmhiu-2693c.firebaseapp.com',
    projectId: 'kmhiu-2693c',
    storageBucket: 'kmhiu-2693c.firebasestorage.app',
    messagingSenderId: '642375941060',
    appId: '1:642375941060:web:214540d0a9c1e25bbcc291'
  };
  const API = '/api/aviator';
  const MULTIPLIER_RATE = 0.10;
  const POLL_MS = 500;
  const $ = id => document.getElementById(id);
  const money = n => '৳' + Number(n || 0).toLocaleString('en-BD', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });

  const state = {
    user: null,
    balance: 0,
    serverOffset: 0,
    roundId: null,
    status: 'connecting',
    bettingEndsAt: 0,
    crashAt: 0,
    crashPoint: null,
    multiplier: 1,
    bet: null,
    history: [],
    busy: false,
    pollTimer: null,
    animFrame: null
  };

  const ui = {
    balance: $('avBalance'),
    canvas: $('avCanvas'),
    status: $('avStatus'),
    multiplier: $('avMultiplier'),
    crash: $('avCrash'),
    betOutcome: $('avBetOutcome'),
    bet: $('avBet'),
    action: $('avAction'),
    message: $('avMessage'),
    history: $('avHistory'),
    half: $('avHalf'),
    twice: $('avTwice'),
    max: $('avMax')
  };

  const ctx = ui.canvas.getContext('2d');

  function say(msg, kind = 'info') {
    ui.message.textContent = msg;
    ui.message.dataset.kind = kind;
  }

  function serverNow() { return Date.now() + state.serverOffset; }

  async function api(action, payload = {}) {
    if (!state.user) throw new Error('Sign in to play.');
    const token = await state.user.getIdToken();
    const res = await fetch(API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ action, ...payload })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.error || 'Request failed.');
    return data;
  }

  // ==========================================================================
  // Canvas rendering
  // ==========================================================================
  function resize() {
    const rect = ui.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    ui.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    ui.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawGrid(w, h) {
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 40) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y < h; y += 40) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
  }

  // Position curve: plane moves right + up as time passes. Slows asymptotically.
  function planePos(elapsedMs, w, h) {
    const progress = 1 - Math.exp(-elapsedMs / 18000);
    const x = 60 + progress * (w - 140);
    const y = h - 60 - progress * (h - 120);
    return { x, y, progress };
  }

  function drawPlane(x, y, crashed = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-Math.PI / 7);

    ctx.fillStyle = crashed ? '#7A3030' : '#FF4D4D';
    ctx.beginPath();
    ctx.moveTo(22, 0);
    ctx.lineTo(-10, -9);
    ctx.lineTo(-10, 9);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = crashed ? '#5C2222' : '#FF6B6B';
    ctx.beginPath();
    ctx.moveTo(-4, -4);
    ctx.lineTo(-18, -13);
    ctx.lineTo(-10, -2);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(-4, 4);
    ctx.lineTo(-18, 13);
    ctx.lineTo(-10, 2);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function drawTrail(elapsedMs, w, h, crashed) {
    if (elapsedMs <= 0) return;
    const end = planePos(elapsedMs, w, h);
    ctx.strokeStyle = crashed
      ? 'rgba(255, 77, 77, 0.35)'
      : 'rgba(255, 77, 77, 0.65)';
    ctx.lineWidth = 3;
    ctx.setLineDash([9, 7]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(60, h - 60);
    const steps = 60;
    for (let i = 1; i <= steps; i++) {
      const t = (i / steps) * elapsedMs;
      const p = planePos(t, w, h);
      ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function renderScene(mode) {
    const w = ui.canvas.width / (window.devicePixelRatio || 1);
    const h = ui.canvas.height / (window.devicePixelRatio || 1);

    ctx.clearRect(0, 0, w, h);
    drawGrid(w, h);

    if (mode === 'idle') {
      drawPlane(60, h - 60, false);
      return;
    }
    if (mode === 'flying') {
      const elapsed = Math.max(0, serverNow() - state.bettingEndsAt);
      drawTrail(elapsed, w, h, false);
      const p = planePos(elapsed, w, h);
      drawPlane(p.x, p.y, false);
      return;
    }
    if (mode === 'crashed') {
      const flightMs = Math.max(0, state.crashAt - state.bettingEndsAt);
      drawTrail(flightMs, w, h, true);
      const p = planePos(flightMs, w, h);
      drawPlane(p.x, p.y, true);
      return;
    }
  }

  // ==========================================================================
  // State updates
  // ==========================================================================
  function applyServerResponse(data) {
    if (data.state) {
      state.roundId = data.state.roundId;
      state.status = data.state.status;
      state.serverOffset = data.state.serverTime - Date.now();
      state.bettingEndsAt = data.state.bettingEndsAt || 0;
      if (data.state.multiplier != null) state.multiplier = data.state.multiplier;
      if (data.state.crashPoint != null) state.crashPoint = data.state.crashPoint;
      if (data.state.crashAt != null) state.crashAt = data.state.crashAt;
    }
    if (data.bet !== undefined) state.bet = data.bet;
    if (data.balance != null) state.balance = Number(data.balance);
    if (data.history) state.history = data.history;
  }

  function renderHistory() {
    ui.history.replaceChildren();
    if (!state.history.length) {
      ui.history.textContent = 'Waiting for rounds…';
      return;
    }
    for (const cp of state.history.slice(0, 20)) {
      const el = document.createElement('span');
      el.className = 'av-history-item'
        + (cp >= 2 ? ' high' : cp < 1.5 ? ' low' : '');
      el.textContent = cp.toFixed(2) + '×';
      ui.history.appendChild(el);
    }
  }

  function renderUI() {
    if (!state.user) {
      ui.balance.textContent = 'Sign in';
      ui.action.textContent = 'Sign in to play';
      ui.action.className = 'av-btn av-disabled';
      ui.action.disabled = true;
      ui.status.textContent = 'Sign in to play';
      return;
    }

    ui.balance.textContent = money(state.balance);

    if (state.status === 'betting') {
      const remaining = Math.max(0, state.bettingEndsAt - serverNow());
      ui.status.textContent = `Betting closes in ${(remaining / 1000).toFixed(1)}s`;
      ui.multiplier.textContent = '1.00×';
      ui.multiplier.classList.remove('av-crashed');
      ui.crash.hidden = true;
      ui.betOutcome.hidden = true;

      if (state.bet) {
        ui.action.textContent = `Bet placed · ${money(state.bet.amount)}`;
        ui.action.className = 'av-btn av-disabled';
        ui.action.disabled = true;
      } else {
        ui.action.textContent = 'Place bet';
        ui.action.className = 'av-btn av-primary';
        ui.action.disabled = state.busy;
      }
      ui.bet.disabled = !!state.bet;
      ui.half.disabled = !!state.bet;
      ui.twice.disabled = !!state.bet;
      ui.max.disabled = !!state.bet;
      document.querySelectorAll('[data-bet]').forEach(b => b.disabled = !!state.bet);

    } else if (state.status === 'flying') {
      ui.status.textContent = 'Plane is flying';
      ui.multiplier.textContent = state.multiplier.toFixed(2) + '×';
      ui.multiplier.classList.remove('av-crashed');
      ui.crash.hidden = true;
      ui.betOutcome.hidden = true;
      ui.bet.disabled = true;
      ui.half.disabled = true;
      ui.twice.disabled = true;
      ui.max.disabled = true;
      document.querySelectorAll('[data-bet]').forEach(b => b.disabled = true);

      if (state.bet && !state.bet.cashedOut) {
        const potential = state.bet.amount * state.multiplier;
        ui.action.textContent = `Cash out ${money(potential)}`;
        ui.action.className = 'av-btn av-cashout';
        ui.action.disabled = state.busy;
      } else if (state.bet && state.bet.cashedOut) {
        ui.action.textContent = `Cashed out at ${state.bet.cashoutMultiplier.toFixed(2)}×`;
        ui.action.className = 'av-btn av-disabled';
        ui.action.disabled = true;
      } else {
        ui.action.textContent = 'Waiting for next round';
        ui.action.className = 'av-btn av-disabled';
        ui.action.disabled = true;
      }

    } else if (state.status === 'crashed') {
      ui.status.textContent = 'Flew away';
      ui.multiplier.textContent = (state.crashPoint || 0).toFixed(2) + '×';
      ui.multiplier.classList.add('av-crashed');
      ui.crash.hidden = false;
      ui.crash.textContent = `FLEW AWAY ${(state.crashPoint || 0).toFixed(2)}×`;
      ui.bet.disabled = true;
      ui.half.disabled = true;
      ui.twice.disabled = true;
      ui.max.disabled = true;
      document.querySelectorAll('[data-bet]').forEach(b => b.disabled = true);

      ui.action.textContent = 'Waiting for next round';
      ui.action.className = 'av-btn av-disabled';
      ui.action.disabled = true;

      if (state.bet) {
        ui.betOutcome.hidden = false;
        if (state.bet.cashedOut) {
          ui.betOutcome.textContent = `You cashed out at ${state.bet.cashoutMultiplier.toFixed(2)}× for ${money(state.bet.payout)}`;
          ui.betOutcome.className = 'av-bet-outcome won';
        } else {
          ui.betOutcome.textContent = `Your bet of ${money(state.bet.amount)} was lost`;
          ui.betOutcome.className = 'av-bet-outcome lost';
        }
      } else {
        ui.betOutcome.hidden = true;
      }

    } else {
      ui.status.textContent = 'Connecting…';
      ui.action.textContent = 'Connecting…';
      ui.action.className = 'av-btn av-disabled';
      ui.action.disabled = true;
    }
  }

  // ==========================================================================
  // Polling
  // ==========================================================================
  async function poll() {
    try {
      const data = await api('state');
      applyServerResponse(data);
      renderUI();
      renderHistory();

      // Local prediction during flight
      if (state.status === 'flying') {
        const elapsed = Math.max(0, serverNow() - state.bettingEndsAt);
        const local = Math.exp(MULTIPLIER_RATE * elapsed / 1000);
        state.multiplier = Math.max(state.multiplier, local);
      }
    } catch (e) {
      console.error('Poll error:', e);
    }
  }

  // ==========================================================================
  // Animation loop
  // ==========================================================================
  function animate() {
    if (state.user && state.status === 'flying') {
      const elapsed = Math.max(0, serverNow() - state.bettingEndsAt);
      const local = Math.exp(MULTIPLIER_RATE * elapsed / 1000);
      state.multiplier = Math.max(state.multiplier, local);

      ui.multiplier.textContent = state.multiplier.toFixed(2) + '×';

      if (state.bet && !state.bet.cashedOut) {
        const potential = state.bet.amount * state.multiplier;
        ui.action.textContent = `Cash out ${money(potential)}`;
      }
      renderScene('flying');
    } else if (state.user && state.status === 'betting') {
      renderScene('idle');
    } else if (state.user && state.status === 'crashed') {
      renderScene('crashed');
    } else {
      const w = ui.canvas.width / (window.devicePixelRatio || 1);
      const h = ui.canvas.height / (window.devicePixelRatio || 1);
      ctx.clearRect(0, 0, w, h);
      drawGrid(w, h);
      drawPlane(60, h - 60, false);
    }
    state.animFrame = requestAnimationFrame(animate);
  }

  // ==========================================================================
  // User actions
  // ==========================================================================
  async function placeBet() {
    if (state.busy || !state.user) return;
    if (state.status !== 'betting') {
      say('Betting is closed for this round.', 'error');
      return;
    }
    if (state.bet) {
      say('You already have a bet in this round.', 'error');
      return;
    }
    const amount = Number(ui.bet.value);
    if (!Number.isFinite(amount) || amount < 10 || amount > 1000) {
      say('Enter a bet between ৳10 and ৳1,000.', 'error');
      return;
    }
    state.busy = true;
    renderUI();
    try {
      const data = await api('bet', { amount });
      state.balance = Number(data.balance);
      state.bet = {
        betId: data.betId,
        amount: Number(data.amount),
        cashedOut: false,
        cashoutMultiplier: null,
        payout: null
      };
      say('Bet placed.', 'success');
      renderUI();
    } catch (e) {
      say(e.message, 'error');
    } finally {
      state.busy = false;
      renderUI();
    }
  }

  async function cashout() {
    if (state.busy || !state.user || !state.bet || state.bet.cashedOut) return;
    if (state.status !== 'flying') {
      say('Not flying right now.', 'error');
      return;
    }
    state.busy = true;
    renderUI();
    try {
      const data = await api('cashout');
      state.balance = Number(data.balance);
      state.bet.cashedOut = true;
      state.bet.cashoutMultiplier = data.multiplier;
      state.bet.payout = data.payout;
      say(
        `Cashed out at ${data.multiplier.toFixed(2)}× for ${money(data.payout)}`,
        'success'
      );
      renderUI();
    } catch (e) {
      say(e.message, 'error');
    } finally {
      state.busy = false;
      renderUI();
    }
  }

  function handleAction() {
    if (state.busy || !state.user) return;
    if (state.status === 'betting' && !state.bet) return placeBet();
    if (state.status === 'flying' && state.bet && !state.bet.cashedOut) return cashout();
  }

  // ==========================================================================
  // Bind
  // ==========================================================================
  function bind() {
    ui.action.addEventListener('click', handleAction);

    document.querySelectorAll('[data-bet]').forEach(b => {
      b.addEventListener('click', () => { ui.bet.value = b.dataset.bet; });
    });
    ui.half.addEventListener('click', () => {
      ui.bet.value = Math.max(10, Math.floor(Number(ui.bet.value) / 2));
    });
    ui.twice.addEventListener('click', () => {
      ui.bet.value = Math.min(1000, Number(ui.bet.value) * 2);
    });
    ui.max.addEventListener('click', () => {
      ui.bet.value = Math.min(1000, Math.max(10, Math.floor(state.balance / 10) * 10));
    });

    window.addEventListener('resize', resize);

    // Press spacebar to place bet / cash out
    window.addEventListener('keydown', e => {
      if (e.code === 'Space' && !e.target.closest('input,button,textarea')) {
        e.preventDefault();
        handleAction();
      }
    });
  }

  // ==========================================================================
  // Firebase
  // ==========================================================================
  function initFirebase() {
    if (!window.firebase) {
      say('Firebase SDK did not load.');
      return;
    }
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
    const auth = firebase.auth();

    auth.onAuthStateChanged(async user => {
      state.user = user;
      state.bet = null;
      state.history = [];
      state.roundId = null;
      state.status = 'connecting';

      if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }

      if (!user) {
        state.balance = 0;
        renderUI();
        renderHistory();
        say('Sign in to play.');
        return;
      }

      say('Connecting to the round…');
      await poll();
      state.pollTimer = setInterval(poll, POLL_MS);
    });
  }

  // ==========================================================================
  // Boot
  // ==========================================================================
  bind();
  resize();
  renderUI();
  renderHistory();
  animate();
  initFirebase();
})();
