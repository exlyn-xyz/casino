// api/blackjack.js — server-authoritative blackjack for BD win777.
// Uses users/{uid}.balance. Real wagers remain OFF until explicitly enabled.
const crypto=require('crypto');
const express=require('express');
const serverless=require('serverless-http');
const admin=require('firebase-admin');
if(!admin.apps.length){
 const raw=process.env.FIREBASE_SERVICE_ACCOUNT;
 if(!raw)throw new Error('FIREBASE_SERVICE_ACCOUNT is required');
 admin.initializeApp({credential:admin.credential.cert(JSON.parse(raw)),projectId:'kmhiu-2693c'});
}
const db=admin.firestore(),app=express();
app.use(express.json({limit:'16kb'}));
const ENABLED=process.env.BLACKJACK_ENABLE_REAL_WAGERS==='true';
const FEE_RATE=0.036; // 3.6% per wager; target is approximate, strategy/rules dependent.
const MIN=10,MAX=5000,MAX_PAYOUT=100000;
const suits=['♠','♥','♦','♣'],ranks=['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
const money=n=>Math.round((n+Number.EPSILON)*100)/100;
const http=(status,msg)=>Object.assign(new Error(msg),{status});
function deck(){
 const a=[];for(let d=0;d<6;d++)for(const suit of suits)for(const rank of ranks)a.push({suit,rank});
 for(let i=a.length-1;i>0;i--){const j=crypto.randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}return a;
}
function val(cards){let n=0,aces=0;for(const c of cards){if(c.rank==='A'){n+=11;aces++}else n+=['K','Q','J'].includes(c.rank)?10:Number(c.rank)}while(n>21&&aces){n-=10;aces--}return n}
function natural(cards){return cards.length===2&&val(cards)===21}
function draw(g){if(!g.deck.length)g.deck=deck();return g.deck.pop()}
function dealerPlay(g){while(val(g.dealer)<17)g.dealer.push(draw(g))}
function settlement(g){
 const p=val(g.player),d=val(g.dealer);let payout=0,result='';
 if(p>21){result='BUST — DEALER WINS'}
 else if(natural(g.player)&&!natural(g.dealer)){payout=money(g.totalStake*2.5);result='BLACKJACK — YOU WIN'}
 else if(natural(g.dealer)&&!natural(g.player)){payout=0;result='DEALER BLACKJACK'}
 else if(d>21||p>d){payout=money(g.totalStake*2);result=d>21?'DEALER BUST — YOU WIN':'YOU WIN'}
 else if(p===d){payout=money(g.totalStake);result='PUSH — BET RETURNED'}
 else result='DEALER WINS';
 g.status='settled';g.payout=payout;g.message=result;g.settledAt=Date.now();return g;
}
async function auth(req){
 const h=req.headers.authorization||'';if(!h.startsWith('Bearer '))throw http(401,'Sign in to play');
 try{return await admin.auth().verifyIdToken(h.slice(7))}catch{throw http(401,'Session expired. Sign in again')}
}
function safe(g){if(!g)return null;const x={...g};delete x.deck;return x}
app.post('/',async(req,res)=>{
 try{
  const decoded=await auth(req),uid=decoded.uid,{action}=req.body||{};
  if(!['start','hit','stand','double','resume'].includes(action))throw http(400,'Invalid action');
  const userRef=db.collection('users').doc(uid);
  const activeRef=db.collection('blackjackGames').doc(uid);
  if(action==='resume'){
   const s=await activeRef.get();return res.json({success:true,game:s.exists?safe(s.data()):null});
  }
  if(!ENABLED)throw http(503,'Blackjack real-wallet wagers are disabled by the operator pending approval and staging tests.');
  const requestId=String(req.body.requestId||'');
  if(!/^[\w-]{12,100}$/.test(requestId))throw http(400,'Invalid request ID');
  const requestRef=db.collection('blackjackRequests').doc(uid+'_'+requestId);
  let out;
  await db.runTransaction(async tx=>{
   const [us,gs,rs]=await Promise.all([tx.get(userRef),tx.get(activeRef),tx.get(requestRef)]);
   if(rs.exists){out=rs.data().game;return;}
   if(!us.exists)throw http(404,'Wallet profile not found');
   const ud=us.data();if(ud.banned||ud.frozen)throw http(403,'This account cannot play');
   let g=gs.exists?gs.data():null;
   let walletBalance=Number(ud.balance||0);
   if(action==='start'){ 
    if(g&&g.status==='playing')throw http(409,'Finish your current hand first');
    const stake=Number(req.body.stake);
    if(!Number.isFinite(stake)||stake<MIN||stake>MAX)throw http(400,`Bet must be between ৳${MIN} and ৳${MAX}`);
    const fee=money(stake*FEE_RATE),debit=money(stake+fee);
    if(Number(ud.balance||0)<debit)throw http(400,'Insufficient balance for bet and table fee');
    const id=crypto.randomUUID(),cards=deck();
    g={id,uid,status:'playing',createdAt:Date.now(),stake,totalStake:stake,totalFee:fee,player:[],dealer:[],deck:cards,actionsTaken:0,doubled:false,payout:0,message:'',requestId};
    g.player.push(draw(g),draw(g));g.dealer.push(draw(g),draw(g));
    walletBalance=money(walletBalance-debit);
    tx.set(db.collection('walletTransactions').doc(),{uid,type:'blackjack_stake',amount:-debit,stake,fee,gameId:id,createdAt:admin.firestore.FieldValue.serverTimestamp()});
    if(natural(g.player)||natural(g.dealer)){
      dealerPlay(g);settlement(g);
      walletBalance=money(walletBalance+g.payout);
      if(g.payout>MAX_PAYOUT)throw http(400,'Payout exceeds table limit');
      tx.set(db.collection('walletTransactions').doc(),{uid,type:'blackjack_payout',amount:g.payout,gameId:id,createdAt:admin.firestore.FieldValue.serverTimestamp()});
    }
    tx.update(userRef,{balance:walletBalance});
    tx.set(activeRef,g);out=safe(g);tx.create(requestRef,{game:out,createdAt:admin.firestore.FieldValue.serverTimestamp()});return;
   }
   if(!g||g.status!=='playing'||g.id!==req.body.gameId)throw http(409,'No matching active hand');
   if(g.lastRequestId===requestId){out=safe(g);return}
   if(action==='hit'){
    g.player.push(draw(g));g.actionsTaken++;
    if(val(g.player)>21){settlement(g)}
    else if(val(g.player)===21){dealerPlay(g);settlement(g)}
   }else if(action==='stand'){
    dealerPlay(g);settlement(g);g.actionsTaken++;
   }else if(action==='double'){
    if(g.actionsTaken!==0||g.doubled)throw http(400,'Double is only available on your first two cards');
    const extra=money(g.stake),fee=money(extra*FEE_RATE),debit=money(extra+fee);
    if(Number(ud.balance||0)<debit)throw http(400,'Insufficient balance to double');
    g.totalStake=money(g.totalStake+extra);g.totalFee=money(g.totalFee+fee);g.doubled=true;
    walletBalance=money(walletBalance-debit);
    tx.set(db.collection('walletTransactions').doc(),{uid,type:'blackjack_stake',amount:-debit,stake:extra,fee,gameId:g.id,createdAt:admin.firestore.FieldValue.serverTimestamp()});
    g.player.push(draw(g));g.actionsTaken++;
    if(val(g.player)<=21)dealerPlay(g);
    settlement(g);
   }
   g.lastRequestId=requestId;
   if(g.status==='settled'){
    if(g.payout>MAX_PAYOUT)throw http(400,'Payout exceeds table limit');
    if(g.payout>0){
      walletBalance=money(walletBalance+g.payout);
      tx.set(db.collection('walletTransactions').doc(),{uid,type:'blackjack_payout',amount:g.payout,gameId:g.id,createdAt:admin.firestore.FieldValue.serverTimestamp()});
    }
   }
   if(action==='double' || (action!=='double' && g.status==='settled' && g.payout>0))tx.update(userRef,{balance:walletBalance});
   tx.set(activeRef,g);out=safe(g);tx.create(requestRef,{game:out,createdAt:admin.firestore.FieldValue.serverTimestamp()});
  });
  res.json({success:true,game:out});
 }catch(e){res.status(e.status||500).json({success:false,error:e.message||'Blackjack request failed'})}
});
module.exports=serverless(app);