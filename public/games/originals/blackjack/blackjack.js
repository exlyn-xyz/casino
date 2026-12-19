/* BD win777 Blackjack — Firebase Compat client + server-authoritative gameplay.
 * The browser only renders cards and sends player actions. The API owns the shoe,
 * rules, wallet debits, payouts and game state.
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
  const API = '/api/blackjack';
  const $ = id => document.getElementById(id);
  const money = n => '৳' + Number(n || 0).toLocaleString('en-BD', {minimumFractionDigits:2, maximumFractionDigits:2});
  const state = { user:null, db:null, profileUnsub:null, game:null, busy:false, balance:0, history:[] };

  const ui = {
    balance:$('bjBalance'), bet:$('bjBet'), deal:$('bjDeal'), hit:$('bjHit'), stand:$('bjStand'),
    double:$('bjDouble'), newHand:$('bjNew'), message:$('bjMessage'), status:$('bjStatus'),
    result:$('bjResult'), dealerCards:$('bjDealerCards'), playerCards:$('bjPlayerCards'), playingActions:$('bjPlayingActions'),
    dealerTotal:$('bjDealerTotal'), playerTotal:$('bjPlayerTotal'), history:$('bjHistory'),
    max:$('bjMax'), half:$('bjHalf'), twice:$('bjTwice')
  };

  function say(message, kind='info') {
    ui.message.textContent = message;
    ui.message.dataset.kind = kind;
    ui.status.textContent = message;
  }

  async function api(action, payload={}) {
    if (!state.user) throw new Error('Sign in to play.');
    const token = await state.user.getIdToken();
    const response = await fetch(API, {
      method:'POST',
      headers:{'Content-Type':'application/json', Authorization:`Bearer ${token}`},
      body:JSON.stringify({action, ...payload})
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) throw new Error(data.error || 'Blackjack request failed.');
    return data;
  }

  function handValue(cards=[]) {
    let total=0, aces=0;
    for (const card of cards) {
      if (card.rank === 'A') { total += 11; aces++; }
      else if (['K','Q','J'].includes(card.rank)) total += 10;
      else total += Number(card.rank);
    }
    while (total > 21 && aces > 0) { total -= 10; aces--; }
    return total;
  }

  function makeCard(card, hidden=false) {
    const el=document.createElement('div');
    if (hidden || card.hidden) {
      el.className='bj-card bj-card-back';
      el.setAttribute('aria-label','Face-down card');
      return el;
    }
    const red = card.suit === '♥' || card.suit === '♦';
    el.className='bj-card' + (red?' is-red':'');
    const top=document.createElement('span'); top.className='rank'; top.textContent=card.rank;
    const suit=document.createElement('span'); suit.className='suit'; suit.textContent=card.suit;
    const bottom=document.createElement('span'); bottom.className='rank rank-bottom'; bottom.textContent=card.rank;
    el.append(top,suit,bottom);
    return el;
  }

  function renderHand(target, cards, hideHole=false) {
    target.replaceChildren();
    (cards || []).forEach((card,index)=>target.appendChild(makeCard(card, hideHole && index===1)));
    if (!cards || !cards.length) {
      const empty=document.createElement('span');
      empty.className='bj-empty';
      empty.textContent='Waiting for cards';
      target.appendChild(empty);
    }
  }

  function resultKind(result) {
    if (!result) return '';
    if (result === 'blackjack' || result === 'win') return 'win';
    if (result === 'push') return 'push';
    return 'lose';
  }

  function render() {
    const g=state.game;
    const active=!!g && g.status==='playing';
    renderHand(ui.dealerCards,g?.dealer||[],active);
    renderHand(ui.playerCards,g?.player||[],false);
    ui.dealerTotal.textContent=!g?'—':active?'?':String(g.dealerTotal ?? handValue(g.dealer));
    ui.playerTotal.textContent=g?String(g.playerTotal ?? handValue(g.player)):'—';
    ui.result.textContent=g?.result ? resultLabel(g.result) : '';
    if (g?.result) ui.result.dataset.kind = resultKind(g.result);
    else delete ui.result.dataset.kind;
    ui.deal.hidden=!!g;
    ui.playingActions.hidden=!active;
    ui.newHand.hidden=!g || active;
    ui.hit.disabled=state.busy || !active;
    ui.stand.disabled=state.busy || !active;
    ui.double.disabled=state.busy || !active || (g.player?.length!==2);
    ui.deal.disabled=state.busy || !state.user || active;
    ui.bet.disabled=state.busy || active;
    for (const b of document.querySelectorAll('[data-bet]')) b.disabled=state.busy || active;
    ui.max.disabled=state.busy || active || !state.user;
  }

  function resultLabel(result) {
    return ({
      blackjack: 'Blackjack — you win',
      win: 'You win',
      push: 'Push — bet returned',
      bust: 'Bust — dealer wins',
      dealer_blackjack: 'Dealer blackjack',
      lose: 'Dealer wins'
    })[result] || String(result);
  }

  function setBusy(value) { state.busy=value; render(); }

  async function startHand() {
    if (state.busy || !state.user) return;
    const bet=Number(ui.bet.value);
    if (!Number.isFinite(bet) || Math.round(bet*100)!==bet*100 || bet<10 || bet>1000) {
      say('Enter a valid bet between ৳10 and ৳1,000.','error');
      return;
    }
    setBusy(true); say('Shuffling and dealing…');
    try {
      const data=await api('start',{bet,requestId:crypto.randomUUID()});
      acceptGame(data);
      say(data.status==='playing'?'Your move.':resultLabel(data.result),data.status==='settled'?'success':'info');
    } catch(error) { say(error.message,'error'); }
    finally { setBusy(false); }
  }

  async function playerAction(action) {
    if (state.busy || !state.game || state.game.status!=='playing') return;
    setBusy(true); say('Updating hand…');
    try {
      const data=await api(action,{gameId:state.game.gameId,requestId:crypto.randomUUID()});
      acceptGame(data);
      say(data.status==='playing'?'Your move.':resultLabel(data.result),data.status==='settled'?'success':'info');
    } catch(error) { say(error.message,'error'); }
    finally { setBusy(false); }
  }

  function acceptGame(data) {
    state.game=data;
    if (Number.isFinite(Number(data.balance))) state.balance=Number(data.balance);
    ui.balance.textContent=money(state.balance);
    if (data.status==='settled' && !state.history.some(x=>x.gameId===data.gameId)) {
      state.history.unshift({
        gameId:data.gameId,
        result:data.result,
        bet:data.bet,
        payout:data.payout,
        playerTotal:data.playerTotal,
        dealerTotal:data.dealerTotal
      });
      state.history=state.history.slice(0,10);
      renderHistory();
    }
    render();
  }

  function renderHistory() {
    ui.history.replaceChildren();
    if (!state.history.length) {
      ui.history.textContent='Your completed hands will appear here.';
      return;
    }
    for (const item of state.history) {
      const row=document.createElement('div');
      row.className='history-row';
      const left=document.createElement('span');
      left.textContent=`${resultLabel(item.result)} · ${item.playerTotal} vs ${item.dealerTotal}`;
      const right=document.createElement('b');
      right.textContent=money(item.payout-item.bet);
      right.className=item.payout>=item.bet?'positive':'negative';
      row.append(left,right);
      ui.history.appendChild(row);
    }
  }

  function resetHand() {
    state.game=null;
    ui.result.textContent='';
    delete ui.result.dataset.kind;
    ui.dealerTotal.textContent='—';
    ui.playerTotal.textContent='—';
    renderHand(ui.dealerCards,[]);
    renderHand(ui.playerCards,[]);
    say('Set your bet and deal a new hand.');
    render();
  }

  function bind() {
    ui.deal.addEventListener('click',startHand);
    ui.hit.addEventListener('click',()=>playerAction('hit'));
    ui.stand.addEventListener('click',()=>playerAction('stand'));
    ui.double.addEventListener('click',()=>playerAction('double'));
    ui.newHand.addEventListener('click',resetHand);
    document.querySelectorAll('[data-bet]').forEach(button=>{
      button.addEventListener('click',()=>{ui.bet.value=button.dataset.bet;});
    });
    ui.half.addEventListener('click',()=>{
      ui.bet.value=Math.max(10,Math.floor(Number(ui.bet.value)/2));
    });
    ui.twice.addEventListener('click',()=>{
      ui.bet.value=Math.min(1000,Number(ui.bet.value)*2);
    });
    ui.max.addEventListener('click',()=>{
      ui.bet.value=Math.min(1000,Math.floor(state.balance/10)*10);
    });
  }

  function initFirebase() {
    if (!window.firebase) {
      say('Firebase SDK did not load.');
      ui.deal.disabled=true;
      return;
    }
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
    const auth=firebase.auth();
    state.db=firebase.firestore();
    auth.onAuthStateChanged(async user=>{
      state.user=user;
      state.game=null;
      if (state.profileUnsub) { state.profileUnsub(); state.profileUnsub=null; }
      if (!user) {
        state.balance=0;
        ui.balance.textContent='Sign in';
        say('Sign in to play.');
        render();
        return;
      }
      say('Loading your wallet…');
      state.profileUnsub=state.db.collection('users').doc(user.uid).onSnapshot(snapshot=>{
        if (!snapshot.exists) { say('Wallet profile not found.'); return; }
        const profile=snapshot.data();
        state.balance=Number(profile.balance||0);
        ui.balance.textContent=money(state.balance);
        if (profile.status?.banned || profile.status?.frozen) {
          say('This account cannot play.','error');
          ui.deal.disabled=true;
        }
      },error=>say('Wallet listener error: '+error.message,'error'));
      try {
        const resumed=await api('resume');
        if (resumed.game) {
          state.game=resumed.game;
          ui.balance.textContent=money(state.balance);
          say(state.game.status==='playing'?'Your active hand was restored.':resultLabel(state.game.result));
          render();
        } else {
          resetHand();
        }
      } catch(error) { say(error.message,'error'); }
      render();
    });
  }

  bind();
  render();
  initFirebase();
})();
