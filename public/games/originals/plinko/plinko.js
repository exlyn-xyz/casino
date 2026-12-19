(() => {
  'use strict';

  const MIN_STAKE = 10;
  const MAX_STAKE_PER_BALL = 1000;
  const MAX_TOTAL_STAKE = 100000;
  const HISTORY_LIMIT = 30;
  const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyBYgC9_4_Sv2Ikqw5I2gKUWYJ-lhAybNRE',
    authDomain: 'kmhiu-2693c.firebaseapp.com',
    projectId: 'kmhiu-2693c',
    storageBucket: 'kmhiu-2693c.firebasestorage.app',
    messagingSenderId: '642375941060',
    appId: '1:642375941060:web:214540d0a9c1e25bbcc291'
  };
  const API_ENDPOINT = '/api/plinko';
  const FIXED_STEP = 1 / 120;
  const GRAVITY = 1580;
  const PEG_RADIUS = 2.6;
  const BALL_RADIUS = 5.1;
  const RESTITUTION = 0.58;
  const LAUNCH_INTERVAL = 145;
  const MULTIPLIERS = {
    8: {
      low: [5.4312, 2.0367, 1.0668, 0.9699, 0.4849, 0.9699, 1.0668, 2.0367, 5.4312],
      medium: [7.7962, 2.9985, 1.1994, 0.8396, 0.2999, 0.8396, 1.1994, 2.9985, 7.7962],
      high: [14.6346, 4.0371, 1.5139, 0.5046, 0.1514, 0.5046, 1.5139, 4.0371, 14.6346],
    },
    12: {
      low: [7.9499, 2.9444, 1.5704, 1.2759, 1.0796, 0.9815, 0.4907, 0.9815, 1.0796, 1.2759, 1.5704, 2.9444, 7.9499],
      medium: [24.3528, 8.1176, 2.9519, 1.4759, 1.0331, 0.8118, 0.3690, 0.8118, 1.0331, 1.4759, 2.9519, 8.1176, 24.3528],
      high: [114.3422, 16.1424, 5.3808, 2.0178, 1.0089, 0.3363, 0.2018, 0.3363, 1.0089, 2.0178, 5.3808, 16.1424, 114.3422],
    },
    16: {
      low: [21.1200, 11.8800, 2.6400, 1.8480, 1.5840, 1.4520, 1.3200, 0.6600, 0.3960, 0.6600, 1.3200, 1.4520, 1.5840, 1.8480, 2.6400, 11.8800, 21.1200],
      medium: [90.8710, 21.8090, 7.2697, 3.6348, 1.8174, 1.2722, 0.9996, 0.7270, 0.4544, 0.7270, 0.9996, 1.2722, 1.8174, 3.6348, 7.2697, 21.8090, 90.8710],
      high: [874.3234, 113.6620, 22.7324, 7.8689, 3.4973, 1.7486, 0.4372, 0.2623, 0.1749, 0.2623, 0.4372, 1.7486, 3.4973, 7.8689, 22.7324, 113.6620, 874.3234],
    },
  };

  const $ = (id) => document.getElementById(id);
  const canvas = $('plinkoBoard');
  const ctx = canvas.getContext('2d');
  const bucketRow = $('bucketRow');
  const stakeInput = $('stakeAmount');
  const stakeButton = $('stakeButton');
  const controlNote = $('controlNote');
  const boardStatus = $('boardStatus');
  const balanceOutput = $('balanceValue');
  const historyList = $('historyList');
  const seedCommitment = $('seedCommitment');
  const fairnessStatus = $('fairnessStatus');

  if (!window.firebase) {
    setTimeout(() => setNote('Firebase could not be loaded. Please refresh the page.', 'error'), 0);
    return;
  }
  if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
  const auth = firebase.auth();
  const db = firebase.firestore();

  let currentUser = null;
  let currentProfile = null;
  let profileUnsubscribe = null;
  let currentSeed = null;
  let walletReady = false;
  let walletBlocked = false;
  let wagersEnabled = false;
  let seedLoading = false;
  let seedCheckComplete = false;
  let processing = false;
  let balance = 0;
  let risk = 'medium';
  let rows = 12;
  let ballsPerDrop = 1;
  let rounds = 0;
  let board = null;
  let activeBalls = [];
  let animationFrame = null;
  let lastFrameTime = 0;
  let batchRemaining = 0;
  let launchTimer = null;
  let nextBallId = 1;
  let history = [];
  let lastHit = -1;
  let totalWagered = 0;
  let totalPaid = 0;
  let collisionSparks = [];
  let droppedCount = 0;
  let bucketHitTimers = new Map();

  const money = (amount) => `৳${Number(amount).toLocaleString('en-BD', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const multiplierText = (value) => `${Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 })}×`;
  const randomBetween = (min, max) => min + Math.random() * (max - min);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const round2 = (value) => Math.round(value * 100) / 100;
  const normalizeStake = (value) => {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    return round2(amount);
  };
  const getMultipliers = () => MULTIPLIERS[rows][risk];
  const getBucketClass = (value) => value >= 8 ? 'tier-high' : value >= 1 ? 'tier-mid' : 'tier-low';
  const isBusy = () => processing || batchRemaining > 0;
  const canPlay = () => walletReady && !walletBlocked && wagersEnabled && Boolean(currentSeed) && !seedLoading && !isBusy();

  function setNote(message, type = '') {
    controlNote.textContent = message;
    controlNote.className = `control-note${type ? ` ${type}` : ''}`;
  }

  function updateBalance() {
    balanceOutput.textContent = walletReady ? money(balance) : currentUser ? 'Loading…' : 'Log in required';
    updateSettingsSummary();
  }

  function updateSessionTotals() {
    $('totalWagered').textContent = money(totalWagered);
    $('totalPaid').textContent = money(totalPaid);
    const net = round2(totalPaid - totalWagered);
    const netNode = $('netResult');
    netNode.textContent = `${net > 0 ? '+' : net < 0 ? '−' : ''}${money(Math.abs(net))}`;
    netNode.classList.toggle('positive', net > 0);
    netNode.classList.toggle('negative', net < 0);
  }

  function renderBuckets() {
    const values = getMultipliers();
    bucketRow.style.setProperty('--bucket-count', values.length);
    bucketRow.innerHTML = '';
    values.forEach((value, index) => {
      const slot = document.createElement('div');
      slot.className = `bucket ${getBucketClass(value)}${index === lastHit ? ' hit' : ''}`;
      slot.textContent = multiplierText(value);
      slot.dataset.index = String(index);
      bucketRow.appendChild(slot);
    });
    $('topMultiplier').textContent = multiplierText(Math.max(...values));
  }

  function updateSettingsSummary() {
    const stake = normalizeStake(stakeInput.value) || 0;
    $('riskValue').textContent = risk.charAt(0).toUpperCase() + risk.slice(1);
    $('rowsValue').textContent = String(rows);
    $('ballCountValue').textContent = `${ballsPerDrop} ${ballsPerDrop === 1 ? 'ball' : 'balls'}`;
    $('summaryStake').textContent = money(stake);
    $('summaryTotal').textContent = money(stake * ballsPerDrop);
    document.querySelectorAll('[data-risk]').forEach((button) => {
      const selected = button.dataset.risk === risk;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
      button.disabled = isBusy();
    });
    document.querySelectorAll('[data-balls]').forEach((button) => {
      const selected = Number(button.dataset.balls) === ballsPerDrop;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
      button.disabled = isBusy();
    });
    $('rowsRange').disabled = isBusy();
    stakeInput.disabled = isBusy();
    document.querySelectorAll('[data-adjust]').forEach((button) => { button.disabled = isBusy() || !walletReady; });
    stakeButton.disabled = !canPlay();
    renderBuckets();
    updateStakeButtonLabel();
  }

  function updateStakeButtonLabel() {
    const label = stakeButton.querySelector('[data-stake-label]') || stakeButton.querySelector('span');
    if (!label) return;
    if (processing) label.textContent = 'Processing…';
    else if (batchRemaining > 0) label.textContent = `Dropping ${batchRemaining}…`;
    else if (!currentUser) label.textContent = 'Log in to play';
    else if (!walletReady) label.textContent = 'Connecting wallet…';
    else if (walletBlocked) label.textContent = 'Account unavailable';
    else if (!wagersEnabled && !seedLoading && seedCheckComplete) label.textContent = 'Wagers disabled';
    else if (seedLoading || !currentSeed) label.textContent = 'Preparing round…';
    else label.textContent = ballsPerDrop === 1 ? 'Stake' : `Stake ${ballsPerDrop} balls`;
  }

  function updateLiveCount() {
    const count = activeBalls.length;
    $('ballsInPlay').textContent = `${count} ${count === 1 ? 'ball' : 'balls'} in play`;
  }

  function buildBoardGeometry(width, height) {
    const sidePad = Math.max(13, width * 0.035);
    const dx = Math.min(43, (width - sidePad * 2) / (rows + 1));
    const top = 31;
    const slotTop = height - 48;
    const firstPegY = top + 10;
    const dy = rows > 1 ? (slotTop - firstPegY - 13) / (rows - 1) : 30;
    const center = width / 2;
    const pegs = [];
    for (let row = 0; row < rows; row += 1) {
      const y = firstPegY + row * dy;
      for (let col = 0; col <= row; col += 1) {
        pegs.push({ x: center + (col - row / 2) * dx, y, row, col });
      }
    }
    return {
      width, height, center, top, slotTop, bottom: height - 8, dx, dy,
      left: center - (rows / 2 + 0.53) * dx,
      right: center + (rows / 2 + 0.53) * dx,
      pegs,
      binStart: center - ((rows + 1) * dx) / 2
    };
  }

  function resizeBoard() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const oldBoard = board;
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    board = buildBoardGeometry(rect.width, rect.height);
    board.dpr = dpr;
    if (oldBoard && activeBalls.length) {
      const sx = board.width / oldBoard.width;
      const sy = board.height / oldBoard.height;
      activeBalls.forEach((ball) => {
        ball.x *= sx;
        ball.y *= sy;
        ball.vx *= sx;
        ball.vy *= sy;
        ball.trail = ball.trail.map((point) => ({ x: point.x * sx, y: point.y * sy }));
      });
    }
    drawBoard();
  }

  function drawBoard() {
    if (!board) return;
    const { width, height, center, top, slotTop, dx, pegs, left, right, binStart } = board;
    ctx.clearRect(0, 0, width, height);

    // Low-contrast floor guides make the board legible without competing with the balls.
    ctx.save();
    ctx.strokeStyle = 'rgba(170, 205, 181, .055)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 5; i += 1) {
      const y = top + (slotTop - top) * i / 6;
      ctx.beginPath(); ctx.moveTo(Math.max(8, left - 8), y); ctx.lineTo(Math.min(width - 8, right + 8), y); ctx.stroke();
    }
    ctx.restore();

    // Side rails.
    ctx.save();
    ctx.strokeStyle = 'rgba(100, 143, 112, .42)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(left, top - 4); ctx.lineTo(left, slotTop + 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(right, top - 4); ctx.lineTo(right, slotTop + 2); ctx.stroke();
    ctx.restore();

    // Actual peg positions used by the collision simulation.
    pegs.forEach((peg) => {
      ctx.beginPath();
      ctx.arc(peg.x, peg.y, PEG_RADIUS + .6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 230, 118, .13)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(peg.x, peg.y, PEG_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = '#b6c7bb';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(peg.x - .7, peg.y - .8, .8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,.78)';
      ctx.fill();
    });

    // Bucket separator walls.
    ctx.save();
    ctx.strokeStyle = 'rgba(114, 157, 123, .55)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i <= rows + 1; i += 1) {
      const x = binStart + i * dx;
      ctx.beginPath(); ctx.moveTo(x, slotTop - 1); ctx.lineTo(x, height - 4); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0,230,118,.22)';
    ctx.beginPath(); ctx.moveTo(binStart, slotTop); ctx.lineTo(binStart + (rows + 1) * dx, slotTop); ctx.stroke();
    ctx.restore();

    // Small launch indicator.
    ctx.save();
    ctx.strokeStyle = 'rgba(0,230,118,.42)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(center - 7, top - 13); ctx.lineTo(center + 7, top - 13); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(center, top - 18); ctx.lineTo(center, top - 8); ctx.stroke();
    ctx.restore();

    collisionSparks = collisionSparks.filter((spark) => spark.life > 0);
    collisionSparks.forEach(drawSpark);
    activeBalls.forEach(drawBall);
  }

  function drawSpark(spark) {
    ctx.save();
    ctx.globalAlpha = clamp(spark.life / spark.maxLife, 0, 1);
    ctx.fillStyle = '#c7ffdc';
    ctx.beginPath(); ctx.arc(spark.x, spark.y, 1.2 + (1 - spark.life / spark.maxLife) * 1.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawBall(ball) {
    if (ball.trail.length > 1) {
      ctx.save();
      for (let i = 1; i < ball.trail.length; i += 1) {
        const a = i / ball.trail.length;
        ctx.beginPath();
        ctx.moveTo(ball.trail[i - 1].x, ball.trail[i - 1].y);
        ctx.lineTo(ball.trail[i].x, ball.trail[i].y);
        ctx.strokeStyle = `rgba(0,230,118,${a * .22})`;
        ctx.lineWidth = 1 + a * 2;
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.save();
    ctx.shadowColor = 'rgba(0,230,118,.74)';
    ctx.shadowBlur = 13;
    const gradient = ctx.createRadialGradient(ball.x - 2, ball.y - 3, 1, ball.x, ball.y, BALL_RADIUS + 1);
    gradient.addColorStop(0, '#f3fff7');
    gradient.addColorStop(.38, '#a4ffc6');
    gradient.addColorStop(1, '#00a95b');
    ctx.beginPath(); ctx.arc(ball.x, ball.y, BALL_RADIUS, 0, Math.PI * 2); ctx.fillStyle = gradient; ctx.fill();
    ctx.restore();
  }

  function createBall(result) {
    if (!board) return;
    const center = board.center;
    const ball = {
      id: nextBallId++,
      stake: Number(result.stake),
      payout: Number(result.payout),
      multiplier: Number(result.multiplier),
      net: Number(result.net),
      targetSlot: Number(result.slot),
      path: Array.isArray(result.path) ? result.path.slice() : [],
      guideRows: 0,
      rightCount: 0,
      x: center + randomBetween(-1.8, 1.8),
      y: board.top - BALL_RADIUS - 10,
      vx: randomBetween(-27, 27),
      vy: randomBetween(10, 35),
      radius: BALL_RADIUS,
      trail: [],
      slot: null,
      age: 0,
      bounceCount: 0
    };
    activeBalls.push(ball);
    updateLiveCount();
    boardStatus.textContent = 'BALLS IN MOTION';
    ensureAnimationLoop();
  }

  function addCollisionSpark(x, y) {
    if (collisionSparks.length > 90) collisionSparks.shift();
    collisionSparks.push({ x, y, life: .18, maxLife: .18 });
  }

  function collideWithPeg(ball, peg) {
    const dx = ball.x - peg.x;
    const dy = ball.y - peg.y;
    const minDistance = ball.radius + PEG_RADIUS;
    const distanceSquared = dx * dx + dy * dy;
    if (distanceSquared >= minDistance * minDistance) return;
    const distance = Math.sqrt(Math.max(distanceSquared, .0001));
    const nx = dx / distance;
    const ny = dy / distance;
    const overlap = minDistance - distance;
    ball.x += nx * (overlap + .06);
    ball.y += ny * (overlap + .06);
    const velocityAlongNormal = ball.vx * nx + ball.vy * ny;
    if (velocityAlongNormal < 0) {
      ball.vx -= (1 + RESTITUTION) * velocityAlongNormal * nx;
      ball.vy -= (1 + RESTITUTION) * velocityAlongNormal * ny;
      // Slight tangential friction gives each peg contact a physical deflection.
      const tangentX = -ny;
      const tangentY = nx;
      const tangentVelocity = ball.vx * tangentX + ball.vy * tangentY;
      ball.vx -= tangentVelocity * tangentX * .035;
      ball.vy -= tangentVelocity * tangentY * .035;
      ball.bounceCount += 1;
      if (ball.bounceCount % 3 === 0) addCollisionSpark(peg.x, peg.y);
    }
  }

  function getSlotFromX(x) {
    const local = (x - board.binStart) / board.dx;
    return clamp(Math.floor(local), 0, rows);
  }

  function guideBall(ball, dt) {
    if (!ball.path || ball.path.length !== rows || ball.slot !== null) return;
    const firstPegY = board.top + 10;
    const progress = clamp((ball.y - firstPegY) / Math.max(1, board.slotTop - firstPegY), 0, 1);
    const decisions = Math.min(rows, Math.floor(progress * rows + 0.35));
    while (ball.guideRows < decisions) {
      if (ball.path[ball.guideRows] === 1) ball.rightCount += 1;
      ball.guideRows += 1;
    }

    const routeX = board.center + (ball.rightCount - ball.guideRows / 2) * board.dx;
    const slotCenter = board.binStart + (ball.targetSlot + 0.5) * board.dx;
    const finalBlend = clamp((progress - 0.68) / 0.32, 0, 1);
    const targetX = routeX + (slotCenter - routeX) * finalBlend;
    const steering = 7 + finalBlend * 15;
    const acceleration = clamp((targetX - ball.x) * steering, -520, 520);
    ball.vx = clamp(ball.vx + acceleration * dt, -440, 440);
  }

  function stepBall(ball, dt) {
    ball.age += dt;
    ball.vy += GRAVITY * dt;
    ball.vx *= Math.pow(.999, dt * 60);
    ball.vy = Math.min(ball.vy, 980);
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    if (ball.slot === null) {
      // Keep the ball inside the triangular peg field before it reaches the bins.
      if (ball.x - ball.radius < board.left) {
        ball.x = board.left + ball.radius;
        ball.vx = Math.abs(ball.vx) * .62;
      } else if (ball.x + ball.radius > board.right) {
        ball.x = board.right - ball.radius;
        ball.vx = -Math.abs(ball.vx) * .62;
      }

      for (let i = 0; i < board.pegs.length; i += 1) {
        const peg = board.pegs[i];
        if (Math.abs(ball.y - peg.y) < ball.radius + PEG_RADIUS + 2 && Math.abs(ball.x - peg.x) < ball.radius + PEG_RADIUS + 2) {
          collideWithPeg(ball, peg);
        }
      }

      // A gentle guide keeps the physical animation aligned with the server's
      // committed left/right path. Peg collisions and gravity remain active.
      guideBall(ball, dt);

      if (ball.y >= board.slotTop) {
        ball.slot = ball.targetSlot;
        const slotCenter = board.binStart + (ball.slot + .5) * board.dx;
        ball.x = slotCenter;
        ball.vx *= .24;
        ball.vy = Math.max(120, ball.vy * .48);
      }
    } else {
      // Once a ball enters a bin, side walls contain it in that physical slot.
      const slotLeft = board.binStart + ball.slot * board.dx;
      const slotRight = slotLeft + board.dx;
      if (ball.x - ball.radius < slotLeft + 1) {
        ball.x = slotLeft + BALL_RADIUS + 1;
        ball.vx = Math.abs(ball.vx) * .2;
      } else if (ball.x + ball.radius > slotRight - 1) {
        ball.x = slotRight - BALL_RADIUS - 1;
        ball.vx = -Math.abs(ball.vx) * .2;
      }
      const targetX = (slotLeft + slotRight) / 2;
      ball.x += (targetX - ball.x) * Math.min(1, dt * 2.8);
    }

    if (ball.trail.length === 9) ball.trail.shift();
    ball.trail.push({ x: ball.x, y: ball.y });
    return ball.y >= board.height - BALL_RADIUS - 4 || ball.age > 9;
  }

  function addHistory(entry) {
    history.unshift(entry);
    history = history.slice(0, HISTORY_LIMIT);
    $('historyCount').textContent = `${history.length} / ${HISTORY_LIMIT}`;
    historyList.innerHTML = '';
    history.forEach((item) => {
      const row = document.createElement('div');
      row.className = `history-item ${item.net >= 0 ? 'win' : 'loss'}`;
      const detail = document.createElement('span');
      detail.className = 'history-detail';
      detail.textContent = `Ball #${item.id} · ${item.rows} rows · ${item.risk} risk · ${money(item.stake)}`;
      const multiplier = document.createElement('strong');
      multiplier.textContent = multiplierText(item.multiplier);
      const result = document.createElement('strong');
      result.className = 'history-result';
      result.textContent = `${item.net >= 0 ? '+' : '−'}${money(Math.abs(item.net))}`;
      row.append(detail, multiplier, result);
      historyList.appendChild(row);
    });
  }

  function flashBucket(slot) {
    lastHit = slot;
    const bucket = bucketRow.querySelector(`[data-index="${slot}"]`);
    if (bucket) {
      bucket.classList.remove('hit');
      // Force a reflow so repeated hits retrigger the short impact animation.
      void bucket.offsetWidth;
      bucket.classList.add('hit');
      window.setTimeout(() => bucket.classList.remove('hit'), 460);
    }
  }

  function finishBall(ball) {
    // Payout and multiplier are supplied by the authenticated server response.
    const multiplier = ball.multiplier;
    const payout = ball.payout;
    const net = round2(payout - ball.stake);
    totalPaid = round2(totalPaid + payout);
    rounds += 1;
    droppedCount += 1;
    flashBucket(ball.slot);
    updateSessionTotals();
    $('roundCount').textContent = String(rounds);
    boardStatus.textContent = `LANDED · ${multiplierText(multiplier)}`;
    setNote(`${money(payout)} payout · ${net >= 0 ? 'net +' : 'net '}${money(Math.abs(net))}`, net >= 0 ? 'success' : '');
    addHistory({ id: ball.id, stake: ball.stake, multiplier, net, rows, risk });
    batchRemaining = Math.max(0, batchRemaining - 1);
    updateSettingsSummary();
    if (batchRemaining === 0) {
      boardStatus.textContent = 'READY FOR DROP';
      setNote(`Round settled · ${rounds} balls completed`, 'success');
      seedCheckComplete = false;
      fetchNextSeed().catch((error) => {
        fairnessStatus.textContent = 'Could not prepare the next fairness seed';
        setNote(error.message || 'Could not prepare the next round.', 'error');
      });
    }
  }

  function physicsFrame(now) {
    if (!board) { animationFrame = null; return; }
    const elapsed = lastFrameTime ? Math.min(.04, (now - lastFrameTime) / 1000) : FIXED_STEP;
    lastFrameTime = now;
    let remaining = elapsed;
    while (remaining > 0) {
      const dt = Math.min(FIXED_STEP, remaining);
      for (let i = activeBalls.length - 1; i >= 0; i -= 1) {
        const ball = activeBalls[i];
        if (stepBall(ball, dt)) {
          activeBalls.splice(i, 1);
          finishBall(ball);
        }
      }
      for (let i = collisionSparks.length - 1; i >= 0; i -= 1) {
        collisionSparks[i].life -= dt;
        if (collisionSparks[i].life <= 0) collisionSparks.splice(i, 1);
      }
      remaining -= dt;
    }
    drawBoard();
    updateLiveCount();
    if (activeBalls.length || batchRemaining > 0) {
      animationFrame = requestAnimationFrame(physicsFrame);
    } else {
      animationFrame = null;
      lastFrameTime = 0;
    }
  }

  function ensureAnimationLoop() {
    if (animationFrame === null) {
      lastFrameTime = 0;
      animationFrame = requestAnimationFrame(physicsFrame);
    }
  }

  function randomHex(byteLength = 32) {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  async function apiRequest(payload) {
    if (!currentUser) throw new Error('Log in to use your wallet');
    const token = await currentUser.getIdToken();
    const response = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      const error = new Error(data.error || 'Plinko request failed');
      error.status = response.status;
      throw error;
    }
    return data;
  }

  async function fetchNextSeed() {
    if (!currentUser || walletBlocked || seedLoading) return;
    seedLoading = true;
    currentSeed = null;
    updateSettingsSummary();
    fairnessStatus.textContent = 'Preparing a committed server seed…';
    seedCommitment.textContent = 'Preparing…';
    let seedCheckSucceeded = false;
    try {
      const data = await apiRequest({ action: 'seed' });
      seedCheckSucceeded = true;
      wagersEnabled = data.wagersEnabled === true;
      if (!wagersEnabled) {
        currentSeed = null;
        seedCommitment.textContent = 'Wagers disabled';
        fairnessStatus.textContent = 'Wallet connected. Real-money wagers are disabled until the payout schedule is approved.';
        setNote('Wallet connected. Plinko wagers are disabled by the operator until the payout schedule is reviewed.');
        return;
      }
      currentSeed = { id: data.seedId, hash: data.serverSeedHash, expiresAt: data.expiresAt };
      seedCommitment.textContent = `${data.serverSeedHash.slice(0, 24)}…`;
      fairnessStatus.textContent = 'Server seed committed. A new round is ready.';
    } finally {
      seedLoading = false;
      seedCheckComplete = seedCheckSucceeded;
      updateSettingsSummary();
    }
  }

  async function verifyRoundProof(data) {
    if (!window.crypto?.subtle || !data.serverSeed || !data.serverSeedHash) return null;
    const encoder = new TextEncoder();
    const serverSeedBytes = new Uint8Array(data.serverSeed.match(/.{2}/g).map((hex) => parseInt(hex, 16)));
    const hashBuffer = await crypto.subtle.digest('SHA-256', encoder.encode(data.serverSeed));
    const hashHex = Array.from(new Uint8Array(hashBuffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
    if (hashHex !== data.serverSeedHash) return false;

    const key = await crypto.subtle.importKey('raw', serverSeedBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const multipliers = MULTIPLIERS[data.rows]?.[data.risk];
    if (!multipliers) return false;

    for (const ball of data.balls || []) {
      const message = encoder.encode(`${data.clientSeed}:${data.roundId}:${ball.index}`);
      const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, message));
      const expectedPath = [];
      let expectedSlot = 0;
      for (let row = 0; row < data.rows; row += 1) {
        const direction = (signature[Math.floor(row / 8)] >> (row % 8)) & 1;
        expectedPath.push(direction);
        expectedSlot += direction;
      }
      const samePath = expectedPath.length === ball.path.length && expectedPath.every((bit, index) => bit === ball.path[index]);
      if (!samePath || expectedSlot !== ball.slot || multipliers[expectedSlot] !== ball.multiplier) return false;
    }
    return true;
  }

  async function requestPlayWithRecovery(payload) {
    try {
      return await apiRequest(payload);
    } catch (error) {
      if (error.status === 409 && /seed expired|seed has already been used/i.test(error.message)) {
        await fetchNextSeed();
        if (!currentSeed) throw error;
        payload.seedId = currentSeed.id;
        return apiRequest(payload);
      }
      if (!error.status || error.status >= 500) {
        // Reusing the same request ID makes this retry safe if the first request
        // already reserved the stake but the response was interrupted.
        try {
          return await apiRequest(payload);
        } catch (retryError) {
          try {
            return await apiRequest({ action: 'status', requestId: payload.requestId });
          } catch (_) {
            throw retryError;
          }
        }
      }
      throw error;
    }
  }

  async function placeStake() {
    if (isBusy()) return;
    if (!currentUser || !walletReady) { setNote('Log in to use your BD win777 wallet.', 'error'); return; }
    if (walletBlocked) { setNote('This account cannot place Plinko wagers.', 'error'); return; }
    if (!currentSeed) {
      setNote('Preparing the fairness seed. Try again in a moment.', 'error');
      return;
    }

    const stake = normalizeStake(stakeInput.value);
    if (!stake) { setNote('Enter a valid stake amount.', 'error'); stakeInput.focus(); return; }
    if (stake < MIN_STAKE) { setNote(`Minimum stake is ${money(MIN_STAKE)} per ball.`, 'error'); stakeInput.focus(); return; }
    if (stake > MAX_STAKE_PER_BALL) { setNote(`Maximum stake is ${money(MAX_STAKE_PER_BALL)} per ball.`, 'error'); stakeInput.focus(); return; }
    const totalStake = round2(stake * ballsPerDrop);
    if (totalStake > MAX_TOTAL_STAKE) { setNote(`Maximum total stake is ${money(MAX_TOTAL_STAKE)} per round.`, 'error'); stakeInput.focus(); return; }
    if (totalStake > balance) { setNote('Insufficient wallet balance for this round.', 'error'); stakeInput.focus(); return; }

    processing = true;
    updateSettingsSummary();
    setNote('Submitting wager to BD win777…');
    boardStatus.textContent = 'WAGER PROCESSING';

    const payload = {
      action: 'play',
      seedId: currentSeed.id,
      requestId: crypto.randomUUID(),
      clientSeed: randomHex(32),
      stake,
      ballCount: ballsPerDrop,
      rows,
      risk
    };

    try {
      const result = await requestPlayWithRecovery(payload);
      if (!Array.isArray(result.balls) || result.balls.length !== ballsPerDrop) {
        throw new Error('Server returned an incomplete round. Contact support before placing another wager.');
      }

      currentSeed = null;
      balance = Number(result.balance);
      walletReady = Number.isFinite(balance);
      totalWagered = round2(totalWagered + Number(result.totalStake));
      updateBalance();
      updateSessionTotals();

      const verified = await verifyRoundProof(result).catch(() => null);
      if (verified === true) {
        fairnessStatus.textContent = `Last round verified · ${result.serverSeedHash.slice(0, 16)}…`;
      } else if (verified === false) {
        fairnessStatus.textContent = 'Round proof did not match the published result. Contact support.';
        setNote('Round proof verification failed. Do not place another wager until reviewed.', 'error');
      } else {
        fairnessStatus.textContent = 'Round settled. Open this page over HTTPS to verify the proof in-browser.';
      }

      processing = false;
      batchRemaining = result.balls.length;
      updateSettingsSummary();
      setNote(`${money(result.totalStake)} wager accepted · ${result.balls.length} ${result.balls.length === 1 ? 'ball' : 'balls'} settling`);
      boardStatus.textContent = 'BALLS IN MOTION';

      let launched = 0;
      const launchNext = () => {
        if (launched >= result.balls.length) return;
        createBall(result.balls[launched]);
        launched += 1;
        if (launched < result.balls.length) launchTimer = window.setTimeout(launchNext, LAUNCH_INTERVAL);
        else launchTimer = null;
      };
      launchNext();
      ensureAnimationLoop();
    } catch (error) {
      processing = false;
      updateSettingsSummary();
      boardStatus.textContent = 'WAGER NOT CONFIRMED';
      setNote(error.message || 'Wager could not be completed.', 'error');
      // If the seed was consumed but the browser got no response, a fresh
      // commitment is required before another wager can be submitted.
      if (!currentSeed && currentUser && !walletBlocked) {
        fetchNextSeed().catch(() => {});
      }
    }
  }

  function connectWallet(user) {
    if (profileUnsubscribe) {
      profileUnsubscribe();
      profileUnsubscribe = null;
    }
    currentUser = user;
    currentProfile = null;
    currentSeed = null;
    walletReady = false;
    walletBlocked = false;
    wagersEnabled = false;
    seedLoading = false;
    seedCheckComplete = false;
    balance = 0;
    updateBalance();

    if (!user) {
      fairnessStatus.textContent = 'Log in to connect your wallet';
      seedCommitment.textContent = 'Login required';
      setNote('Log in to BD win777 to play with your wallet balance.', 'error');
      return;
    }

    setNote('Connecting to your BD win777 wallet…');
    const userRef = db.collection('users').doc(user.uid);
    profileUnsubscribe = userRef.onSnapshot((snapshot) => {
      if (!snapshot.exists) {
        walletReady = false;
        setNote('Your BD win777 profile could not be found.', 'error');
        updateBalance();
        return;
      }
      currentProfile = snapshot.data();
      balance = Number(currentProfile.balance || 0);
      walletBlocked = Boolean(currentProfile.status?.banned || currentProfile.status?.frozen);
      walletReady = Number.isFinite(balance);
      updateBalance();
      if (walletBlocked) {
        setNote(currentProfile.status?.banned ? 'This account is banned.' : 'This account is frozen.', 'error');
        fairnessStatus.textContent = 'Wallet access is restricted';
      } else if (walletReady && !currentSeed && !seedLoading && !seedCheckComplete && !isBusy()) {
        fetchNextSeed().catch((error) => setNote(error.message || 'Could not prepare fairness seed.', 'error'));
      }
    }, (error) => {
      walletReady = false;
      setNote('Unable to read wallet balance. Check your connection.', 'error');
      console.error('[plinko] wallet listener:', error);
      updateBalance();
    });
  }

  document.querySelectorAll('[data-risk]').forEach((button) => {
    button.addEventListener('click', () => {
      if (isBusy()) return;
      risk = button.dataset.risk;
      updateSettingsSummary();
    });
  });

  document.querySelectorAll('[data-balls]').forEach((button) => {
    button.addEventListener('click', () => {
      if (isBusy()) return;
      ballsPerDrop = Number(button.dataset.balls);
      updateSettingsSummary();
    });
  });

  document.querySelectorAll('[data-adjust]').forEach((button) => {
    button.addEventListener('click', () => {
      if (isBusy()) return;
      const current = normalizeStake(stakeInput.value) || 1;
      const action = button.dataset.adjust;
      const maxPerBall = Math.min(balance / ballsPerDrop, MAX_STAKE_PER_BALL);
      const next = action === 'half' ? Math.max(1, current / 2) : action === 'double' ? current * 2 : maxPerBall;
      stakeInput.value = String(Math.min(maxPerBall, round2(next)));
      updateSettingsSummary();
    });
  });

  stakeInput.addEventListener('input', updateSettingsSummary);
  $('rowsRange').addEventListener('input', (event) => {
    if (isBusy()) return;
    rows = Number(event.target.value);
    updateSettingsSummary();
    resizeBoard();
  });
  stakeButton.addEventListener('click', placeStake);
  window.addEventListener('resize', resizeBoard, { passive: true });

  updateBalance();
  updateSessionTotals();
  updateSettingsSummary();
  updateLiveCount();
  stakeButton.disabled = true;
  auth.onAuthStateChanged(connectWallet);
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(resizeBoard);
    observer.observe($('boardWrap'));
  } else {
    window.addEventListener('load', resizeBoard, { once: true });
  }
  requestAnimationFrame(resizeBoard);
})();
