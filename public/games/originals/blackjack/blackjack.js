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
const API='/api/blackjack', $=id=>document.getElementById(id);
const fmt=n=>'৳'+Number(n||0).toLocaleString('en-BD',{minimumFractionDigits:2,maximumFractionDigits:2});
let user=null,db=null,unsub=null,game=null,busy=false;
const balance=$('balance'),deal=$('deal'),hit=$('hit'),stand=$('stand'),double=$('double'),status=$('status');
if(!window.firebase){status.textContent='Firebase failed to load';return}
if(!firebase.apps.length)firebase.initializeApp(FIREBASE_CONFIG);
const auth=firebase.auth();db=firebase.firestore();
function note(t){status.textContent=t}
function renderCards(target,cards,hideHole=false){
 const el=$(target);el.innerHTML='';
 (cards||[]).forEach((c,i)=>{const d=document.createElement('div');d.className='card '+('♥♦'.includes(c.suit)?'red':'');
 if(hideHole&&i===1){d.className='card back';d.textContent='';}
 else d.innerHTML=`<span>${c.rank}</span><span class="suit">${c.suit}</span><span>${c.rank}</span>`;
 el.appendChild(d)});
}
function value(cards){let total=0,aces=0;(cards||[]).forEach(c=>{if(c.rank==='A'){total+=11;aces++}else total+=['K','Q','J'].includes(c.rank)?10:Number(c.rank)});while(total>21&&aces){total-=10;aces--}return total}
function sync(){
 const active=game&&game.status==='playing';
 renderCards('playerCards',game?.player||[]);
 renderCards('dealerCards',game?.dealer||[],active);
 $('playerValue').textContent=game?value(game.player):'—';
 $('dealerValue').textContent=game?(active?'?':value(game.dealer)):'—';
 $('betValue').textContent=game?fmt(game.totalStake):fmt(0);
 $('feeValue').textContent=game?`Fee: ${fmt(game.totalFee)}`:'Fee: ৳0';
 $('result').textContent=game?.message||'';
 deal.disabled=busy||!!active||!user;
 hit.disabled=busy||!active;
 stand.disabled=busy||!active;
 double.disabled=busy||!active||game.actionsTaken!==0||game.doubled;
}
async function request(payload){
 if(!user)throw new Error('Please sign in first');
 const token=await user.getIdToken();
 const r=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify(payload)});
 const d=await r.json().catch(()=>({}));if(!r.ok||!d.success)throw new Error(d.error||'Request failed');return d;
}
async function act(action){
 if(busy)return;busy=true;sync();note('Processing securely…');
 try{const d=await request({action,gameId:game.id,requestId:crypto.randomUUID()});
 game=d.game;note(game.status==='playing'?'Your turn':game.message||'Hand settled');sync();}
 catch(e){note(e.message)}finally{busy=false;sync()}
}
deal.addEventListener('click',async()=>{
 if(busy)return;const stake=Number($('bet').value);
 if(!Number.isFinite(stake)||stake<10||stake>5000){note('Bet must be between ৳10 and ৳5,000');return}
 busy=true;sync();note('Shuffling and dealing…');
 try{const d=await request({action:'start',stake,requestId:crypto.randomUUID()});game=d.game;sync();note(game.status==='playing'?'Your turn':game.message||'Hand settled')}
 catch(e){note(e.message)}finally{busy=false;sync()}
});
hit.addEventListener('click',()=>act('hit'));stand.addEventListener('click',()=>act('stand'));double.addEventListener('click',()=>act('double'));
document.querySelectorAll('[data-bet]').forEach(b=>b.addEventListener('click',()=>{$('bet').value=b.dataset.bet}));
auth.onAuthStateChanged(u=>{
 user=u;if(unsub)unsub();game=null;
 if(!u){balance.textContent='৳—';note('Sign in to join the table');sync();return}
 unsub=db.collection('users').doc(u.uid).onSnapshot(s=>{const n=s.exists?Number(s.data().balance||0):0;balance.textContent=fmt(n)});
 request({action:'resume'}).then(d=>{game=d.game||null;note(game?(game.status==='playing'?'Resumed active hand':game.message||'Last hand'):'Ready to play');sync()}).catch(e=>note(e.message));
});
sync();
})();