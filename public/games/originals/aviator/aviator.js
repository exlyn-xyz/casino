/* BD win777 Aviator — Firebase Compat client + server-authoritative gameplay.
 * The browser only renders the plane and sends player actions. The API owns the
 * rounds, provably fair crash points, wallet debits, payouts and game state.
 *
 * Latency handling:
 * - Client sends `clientTime` (its best estimate of server time) with every
 *   bet/cashout so the server can honour clicks that arrived late.
 * - Server grants a 500ms grace for bets and 700ms for cashouts.
 * - Client polls state every 300ms during flight for fast crash detection.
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
  const POLL_FLYING_MS = 300;
  const POLL_IDLE_MS = 500;
  const MAX_VISIBLE_MULT = 100;
  const MAX_FLIGHT_MS = 46000; // 100× → top of screen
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
    animFrame: null,
    // Crash animation state
    crashSeenAt: 0,
    crashServerAt: 0,
    crashFlightMs: 0,
    // Detected status text
    statusText: ''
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
  function dpr() { return window.devicePixelRatio || 1; }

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

  // =========================================================================
  // Canvas rendering
  // =========================================================================
  function resize() {
    const rect = ui.canvas.getBoundingClientRect();
    const d = dpr();
    ui.canvas.width = Math.max(1, Math.floor(rect.width * d));
    ui.canvas.height = Math.max(1, Math.floor(rect.height * d));
    ctx.setTransform(d, 0, 0, d, 0, 0);
  }

  function drawGrid(w, h) {
    const margin = 44;
    const levels = [2, 5, 10, 20, 50, 100];

    ctx.save();
    ctx.font = '600 11px "Proxima Nova", Montserrat, sans-serif';
    ctx.textBaseline = 'middle';

    for (const mult of levels) {
      const normalized = Math.min(
        (Math.sqrt(mult) - 1) / (Math.sqrt(MAX_VISIBLE_MULT) - 1),
        1
      );
      const y = h - margin - normalized * (h - margin * 2);

      ctx.strokeStyle = 'rgba(255,255,255,0.055)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,0.32)';
      ctx.fillText(mult + '×', 10, y - 6);
    }

    // Baseline
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.moveTo(0, h - margin);
    ctx.lineTo(w, h - margin);
    ctx.stroke();

    ctx.restore();
  }

  function planePos(elapsedMs, w, h) {
    const margin = 44;
    const progress = Math.min(elapsedMs / MAX_FLIGHT_MS, 1);
    const mult = Math.exp(MULTIPLIER_RATE * elapsedMs / 1000);
    const normalized = Math.min(
      (Math.sqrt(mult) - 1) / (Math.sqrt(MAX_VISIBLE_MULT) - 1),
      1
    );

    const x = margin + progress * (w - margin * 2);
    const yFromBottom = normalized * (h - margin * 2);
    const y = h - margin - yFromBottom;
    return { x, y };
  }

  function drawTrail(elapsedMs, w, h, crashed) {
    if (elapsedMs <= 0) return;
    const dotCount = 30;
    const color = crashed
      ? 'rgba(255, 59, 59, 0.35)'
      : 'rgba(255, 255, 255, 0.65)';

    ctx.save();
    for (let i = 0; i < dotCount; i++) {
      const t = (i / (dotCount - 1)) * elapsedMs;
      const p = planePos(t, w, h);
      const radius = 1.5 + (i / dotCount) * 1.5;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPlaneShape(crashed) {
    const primary = crashed ? '#5C2222' : '#E53935';
    const secondary = crashed ? '#3A1515' : '#B71C1C';
    const white = crashed ? '#909090' : '#FFFFFF';

    // Fuselage — elongated triangle pointing right
    ctx.fillStyle = primary;
    ctx.beginPath();
    ctx.moveTo(26, 0);
    ctx.lineTo(-14, -10);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-14, 10);
    ctx.closePath();
    ctx.fill();

    // Top wing (white)
    ctx.fillStyle = white;
    ctx.beginPath();
    ctx.moveTo(8, -1);
    ctx.lineTo(-8, -13);
    ctx.lineTo(-3, -2);
    ctx.closePath();
    ctx.fill();

    // Bottom wing (darker)
    ctx.fillStyle = secondary;
    ctx.beginPath();
    ctx.moveTo(8, 1);
    ctx.lineTo(-8, 13);
    ctx.lineTo(-3, 2);
    ctx.closePath();
    ctx.fill();

    // Cockpit
    ctx.fillStyle = crashed ? '#1A1A1A' : '#0F0A1E';
    ctx.beginPath();
    ctx.arc(4, -2, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawPlane(x, y, angle, crashed) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    drawPlaneShape(crashed);
    ctx.restore();
  }

  function renderScene(mode) {
    const w = ui.canvas.width / dpr();
    const h = ui.canvas.height / dpr();

    ctx.clearRect(0, 0, w, h);
    drawGrid(w, h);

    if (mode === 'idle') {
      // Plane parked at bottom-left
      const p = planePos(0, w, h);
      drawPlane(p.x, p.y, 0, false);
      return;
    }

    if (mode === 'flying') {
      const elapsed = Math.max(0, serverNow() - state.bettingEndsAt);
      drawTrail(elapsed, w, h, false);
      const p = planePos(elapsed, w, h);
      // Angle from a small delta
      const p2 = planePos(elapsed + 20, w, h);
      const angle = Math.atan2(p2.y - p.y, p2.x - p.x);
      drawPlane(p.x, p.y, angle, false);
      return;
    }

    if (mode === 'crashed') {
      const flightMs = state.crashFlightMs;
      drawTrail(flightMs, w, h, true);

      const p = planePos(flightMs, w, h);
      const sinceCrash = Math.max(0, serverNow() - state.crashServerAt);
      const t = Math.min(sinceCrash / 1000, 1); // 0..1 over 1s

      // Spin off-screen to the top-right
      const x = p.x + t * 400;
      const y = p.y - t * 260;
      const angle = t * Math.PI * 4;

      if (t < 1) {
        drawPlane(x, y, angle, true);
      }
      return;
    }
  }

  // =========================================================================
  // State application
  // =========================================================================
  function applyServerResponse(data) {
    const prevStatus = state.status;
    const prevRoundId = state.roundId;

    if (data.state) {
      const s = data.state;
      state.roundId = s.roundId;
      state.status = s.status;
      state.serverOffset = s.serverTime - Date.now();
      state.bettingEndsAt = s.bettingEndsAt || 0;

      if (s.multiplier != null) state.multiplier = Math.max(state.multiplier, s.multiplier);

      if (s.status === 'crashed') {
        // Record crash timings once, when we first see this crash
        if (prevStatus !== 'crashed' || prevRoundId !== s.roundId) {
          state.crashPoint = s.crashPoint;
          state.crashAt = s.crashAt;
          state.crashServerAt = s.serverTime;
          state.crashSeenAt = Date.now();
          state.crashFlightMs = Math.max(0, s.crashAt - s.bettingEndsAt);
          state.multiplier = s.crashPoint;
        }
      } else if (s.status === 'betting' && prevRoundId !== s.roundId) {
        // Fresh round — reset per-round state
        state.multiplier = 1;
        state.crashPoint = null;
        state.crashAt = 0;
        state.crashServerAt = 0;
        state.crashFlightMs = 0;
        state.crashSeenAt = 0;
      }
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
      const locked = !!state.bet;
      ui.bet.disabled = locked;
      ui.half.disabled = locked;
      ui.twice.disabled = locked;
      ui.max.disabled = locked;
      document.querySelectorAll('[data-bet]').forEach(b => b.disabled = locked);

    } else if (state.status === 'flying') {
      ui.status.textContent = 'Plane is flying';
      ui.multiplier.classList.remove('av-crashed');
      ui.crash.hidden = true;
      ui.betOutcome.hidden = true;

      ui.bet.disabled = true;
      ui.half.disabled = true;
      ui.twice.disabled = true;
      ui.max.disabled = true;
      document.querySelectorAll('[data-bet]').forEach(b => b.disabled = true);

      if (state.bet && !state.bet.cashedOut) {
        ui.action.textContent = `Cash out ${state.multiplier.toFixed(2)}×`;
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
      ui.crash.textContent = `Flew away ${(state.crashPoint || 0).toFixed(2)}×`;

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
        } else if (state.busy) {
          // Cashout request still in flight — don't show a fake loss
          ui.betOutcome.textContent = 'Processing cashout…';
          ui.betOutcome.className = 'av-bet-outcome processing';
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

  // =========================================================================
  // Polling
  // =========================================================================
  async function poll() {
    try {
      const data = await api('state');
      applyServerResponse(data);
      renderUI();
      renderHistory();
    } catch (e) {
      console.error('Poll error:', e);
    }
  }

  function scheduleNextPoll() {
    if (state.pollTimer) { clearTimeout(state.pollTimer); state.pollTimer = null; }
    if (!state.user) return;
    const interval = state.status === 'flying' ? POLL_FLYING_MS : POLL_IDLE_MS;
    state.pollTimer = setTimeout(async () => {
      await poll();
      scheduleNextPoll();
    }, interval);
  }

  // =========================================================================
  // Animation loop
  // =========================================================================
  function animate() {
    if (state.user && state.status === 'flying') {
      const elapsed = Math.max(0, serverNow() - state.bettingEndsAt);
      const local = Math.exp(MULTIPLIER_RATE * elapsed / 1000);
      state.multiplier = Math.max(state.multiplier, local);

      ui.multiplier.textContent = state.multiplier.toFixed(2) + '×';
      if (state.bet && !state.bet.cashedOut) {
        ui.action.textContent = `Cash out ${state.multiplier.toFixed(2)}×`;
      }
      renderScene('flying');
    } else if (state.user && state.status === 'betting') {
      renderScene('idle');
    } else if (state.user && state.status === 'crashed') {
      renderScene('crashed');
    } else {
      const w = ui.canvas.width / dpr();
      const h = ui.canvas.height / dpr();
      ctx.clearRect(0, 0, w, h);
      drawGrid(w, h);
      const p = planePos(0, w, h);
      drawPlane(p.x, p.y, 0, false);
    }
    state.animFrame = requestAnimationFrame(animate);
  }

  // =========================================================================
  // Actions
  // =========================================================================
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

    // Send clientTime so server can honour late clicks within its grace window.
    const clientTime = serverNow();

    try {
      const data = await api('bet', {
        amount,
        roundId: state.roundId,
        clientTime
      });
      state.balance = Number(data.balance);
      state.bet = {
        betId: data.betId,
        amount: Number(data.amount),
        cashedOut: false,
        cashoutMultiplier: null,
        payout: null
      };
      say('Bet placed.', 'success');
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

    // Freeze the moment of the click. Server trusts this up to its grace window.
    const clientTime = serverNow();
    const claimedMultiplier = state.multiplier;

    try {
      const data = await api('cashout', {
        roundId: state.roundId,
        clientTime
      });
      state.balance = Number(data.balance);
      state.bet.cashedOut = true;
      state.bet.cashoutMultiplier = data.multiplier;
      state.bet.payout = data.payout;
      say(
        `Cashed out at ${data.multiplier.toFixed(2)}× for ${money(data.payout)}`,
        'success'
      );
    } catch (e) {
      // If the server says the plane already flew away, sync state immediately
      // so the UI reflects reality instead of the stale local view.
      say(e.message, 'error');
      await poll();
      // If the server accepted a prior cashout on a race, reflect it
      if (state.bet && !state.bet.cashedOut && claimedMultiplier < state.multiplier) {
        // No action — the poll already brought us the real state
      }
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

  // =========================================================================
  // Bind
  // =========================================================================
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

    window.addEventListener('keydown', e => {
      if (e.code === 'Space' && !e.target.closest('input,button,textarea')) {
        e.preventDefault();
        handleAction();
      }
    });
  }

  // =========================================================================
  // Firebase boot
  // =========================================================================
  function initFirebase() {
    if (!window.firebase) { say('Firebase SDK did not load.'); return; }
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
    const auth = firebase.auth();

    auth.onAuthStateChanged(async user => {
      state.user = user;
      state.bet = null;
      state.history = [];
      state.roundId = null;
      state.status = 'connecting';
      state.multiplier = 1;
      state.crashPoint = null;
      state.crashAt = 0;
      state.crashServerAt = 0;
      state.crashFlightMs = 0;

      if (state.pollTimer) { clearTimeout(state.pollTimer); state.pollTimer = null; }

      if (!user) {
        state.balance = 0;
        renderUI();
        renderHistory();
        say('Sign in to play.');
        return;
      }

      say('Connecting to the round…');
      await poll();
      scheduleNextPoll();
    });
  }

  // =========================================================================
  // Boot
  // =========================================================================
  bind();
  resize();
  renderUI();
  renderHistory();
  animate();
  initFirebase();
})();
