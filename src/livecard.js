// Live HTML card inside the WhatsApp chat bubble (GenAI primitive).
// Correct wire format (public docs: RennZSync rich-webui, Zaileys htmlApp,
// Tederby WEBVIEW_PAYLOAD empirical spec):
//   botForwardedMessage > richResponseMessage > unifiedResponse.data
//   data = base64(JSON { response_id, sections:[{ view_model:{ primitive:
//     { __typename:'GenAIaeacdsnwHtmlPrimitive', payload:<html>,
//       trusted_sources:[] },
//     __typename:'GenAISingleLayoutViewModel' } }] })
// The typename is WhatsApp's obfuscated identifier and the HTML field is
// `payload` — 'GenAIHtmlCardPrimitive'/'html_content' renders as a tiny
// empty bubble on Android (seen live). contextInfo must be clean
// (forwardingScore 0, isForwarded false, forwardOrigin 1=CHAT) or the
// client shows a Download/security prompt instead of the card; an
// identical MESSAGE_EDIT follow-up (bypassDownload, default ON) forces
// immediate render. WhatsApp Android renders the HTML offline in the
// bubble (JS/canvas/touch work; no network, no storage, cannot talk back
// to the bot). iOS/Web do not render it, so callers keep a fallback for
// relay failure only. Own clean implementation on stock Baileys 7.3.0
// proto + relayMessage — no fork, no third-party package.
import crypto from 'node:crypto';

export const LIVE_CARD_TYPENAME = 'GenAIaeacdsnwHtmlPrimitive';
export const LIVE_CARD_MAX_BYTES = 64 * 1024;
const DEFAULT_BOT_JID = '867051314767696@bot'; // Meta AI forward identity

export function buildLiveCardMessage(html, { title = 'XBOT', botJid = DEFAULT_BOT_JID, responseId } = {}) {
  if (typeof html !== 'string' || !html.trim()) throw new TypeError('live card html required');
  if (Buffer.byteLength(html, 'utf8') > LIVE_CARD_MAX_BYTES) throw new Error('live card html too large');
  const uuid = responseId || crypto.randomUUID();
  const unified = {
    response_id: uuid,
    sections: [{
      view_model: {
        primitive: { __typename: LIVE_CARD_TYPENAME, payload: html, trusted_sources: [] },
        __typename: 'GenAISingleLayoutViewModel',
      },
    }],
  };
  return {
    messageContextInfo: {
      deviceListMetadata: {},
      deviceListMetadataVersion: 2,
      botMetadata: { botResponseId: uuid },
    },
    botForwardedMessage: {
      message: {
        richResponseMessage: {
          messageType: 1, // AI_RICH_RESPONSE_TYPE_STANDARD
          submessages: [{ messageType: 2, messageText: title }], // AI_RICH_RESPONSE_TEXT
          unifiedResponse: { data: Buffer.from(JSON.stringify(unified), 'utf8').toString('base64') },
          contextInfo: {
            forwardingScore: 0,
            isForwarded: false,
            forwardedAiBotMessageInfo: { botJid },
            forwardOrigin: 1, // CHAT — clean origin, no Download prompt
          },
        },
      },
    },
  };
}

// Send the card via relayMessage, messageId = response_id UUID.
// bypassDownload (default ON): right after the card, relay an identical
// MESSAGE_EDIT (protocolMessage type 14) of the same message — WhatsApp
// then renders the card immediately instead of showing the
// "can't verify the security of this media / Download" prompt (seen live
// with it off). Cost: the card reloads if the recipient opens the
// keyboard; game cards have no text inputs, so state is safe in practice.
export async function sendLiveCard(sock, jid, html, { title = 'XBOT', bypassDownload = true } = {}) {
  if (!sock?.relayMessage) throw new Error('live card needs sock.relayMessage');
  const responseId = crypto.randomUUID();
  const message = buildLiveCardMessage(html, { title, responseId });
  await sock.relayMessage(jid, message, { messageId: responseId });
  if (bypassDownload) {
    await sock.relayMessage(jid, {
      protocolMessage: {
        key: { remoteJid: jid, fromMe: true, id: responseId },
        type: 14, // MESSAGE_EDIT
        editedMessage: message,
        timestampMs: Date.now(),
      },
    }, {}).catch(() => {});
  }
  return { key: { remoteJid: jid, fromMe: true, id: responseId } };
}

// ---------- super 3D modern game card (self-contained, offline) ----------
const CSS = `*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;height:560px;overflow:hidden;font-family:system-ui,sans-serif;color:#fff;
background:radial-gradient(120% 90% at 20% 0%,#123524 0%,#07130c 45%,#040805 100%);perspective:900px}
.orb{position:absolute;border-radius:50%;filter:blur(38px);opacity:.55}
.o1{width:220px;height:220px;background:#9ce800;top:-70px;right:-50px}
.o2{width:180px;height:180px;background:#06b6d4;bottom:-60px;left:-40px}
.stage{position:relative;height:100%;display:flex;flex-direction:column;align-items:center;
padding:18px 14px;transform-style:preserve-3d}
h1{margin:2px 0 0;font-size:26px;letter-spacing:.5px;text-shadow:0 4px 18px #9ce80088}
.sub{color:#b7f36b;font-size:13px;margin:4px 0 10px}
.card{background:linear-gradient(145deg,#ffffff1f,#ffffff08);border:1px solid #ffffff2e;
border-radius:24px;padding:14px;box-shadow:0 24px 50px #000a,inset 0 1px 0 #ffffff40;
transform:rotateX(4deg);backdrop-filter:blur(8px)}
.board{display:grid;gap:8px}
.cell{border:0;border-radius:16px;background:linear-gradient(145deg,#1d2b20,#0d1710);
color:#fff;font-size:30px;height:72px;box-shadow:0 8px 0 #0009,inset 0 1px 0 #ffffff33;cursor:pointer}
.cell:active{transform:translateY(5px);box-shadow:0 3px 0 #0009}
.cell:disabled{opacity:.92}
.status{min-height:24px;font-weight:700;margin:12px 0 4px;text-align:center}
.btn{border:0;border-radius:999px;padding:11px 22px;font-weight:800;font-size:15px;cursor:pointer;
background:linear-gradient(90deg,#9ce800,#d9f99d);color:#102006;box-shadow:0 8px 22px #9ce80055}
.small{font-size:12px;color:#cfe8c0;text-align:center}
canvas{border-radius:18px;background:#0a1a10;box-shadow:inset 0 0 0 1px #ffffff22}
.pad{display:grid;grid-template-columns:repeat(3,54px);gap:6px;justify-content:center;margin-top:8px}
.pad button{height:44px;font-size:19px;border-radius:14px}
.mem{grid-template-columns:repeat(4,64px)} .mem .cell{height:64px;font-size:28px}
.c4{grid-template-columns:repeat(7,40px);gap:5px} .c4 .cell{height:40px;font-size:24px;border-radius:50%}
.g2048{grid-template-columns:repeat(4,66px)} .g2048 .cell{height:66px;font-size:24px;font-weight:900}
.chess{grid-template-columns:repeat(8,38px);gap:0} .chess .cell{height:38px;font-size:25px;border-radius:0;box-shadow:none}
.chess .l{background:#e8edc9;color:#111} .chess .d{background:#5b8c4a;color:#111}
.chess .sel{outline:3px solid #9ce800;outline-offset:-3px}`;

const JS = `
const $=id=>document.getElementById(id),B=$('board'),S=$('status');
const say=t=>S.textContent=t,rand=n=>Math.floor(Math.random()*n);
function cells(n,cls,fn){B.className='board '+cls;B.innerHTML='';
 for(let i=0;i<n;i++){const b=document.createElement('button');b.className='cell';b.onclick=()=>fn(i,b);B.appendChild(b)}return[...B.children]}
const G={
ttt(){let b,over;const L=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
 const win=x=>{for(const[a,c,d]of L)if(x[a]&&x[a]===x[c]&&x[a]===x[d])return x[a];return x.every(Boolean)?'draw':null};
 const bot=()=>{const f=b.map((c,i)=>c?null:i).filter(i=>i!==null);
  const w=m=>f.find(i=>{const t=[...b];t[i]=m;return win(t)===m});
  return w('O')??w('X')??(f.includes(4)?4:[0,2,6,8].find(i=>f.includes(i))??f[rand(f.length)])};
 const cs=cells(9,'',i=>{if(over||b[i])return;b[i]='X';let w=win(b);
  if(!w){b[bot()]='O';w=win(b)}over=!!w;draw();
  say(w==='X'?'🎉 You win!':w==='O'?'🤖 Bot wins!':w==='draw'?'🤝 Draw!':'Your turn ❌')});
 B.style.gridTemplateColumns='repeat(3,84px)';
 const draw=()=>cs.forEach((c,i)=>{c.textContent=b[i]==='X'?'❌':b[i]==='O'?'⭕':'';c.disabled=over||!!b[i]});
 const reset=()=>{b=Array(9).fill('');over=false;draw();say('Your turn — you are ❌')};
 $('new').onclick=reset;reset()},
connect4(){let g,over;const R=6,C=7;
 const drop=(x,col,m)=>{for(let r=R-1;r>=0;r--)if(!x[r][col]){x[r][col]=m;return r}return-1};
 const win=(x,m)=>{for(const[dr,dc]of[[0,1],[1,0],[1,1],[1,-1]])for(let r=0;r<R;r++)for(let c=0;c<C;c++){
  if(x[r][c]!==m)continue;let n=0;for(let k=0;k<4;k++){const rr=r+dr*k,cc=c+dc*k;
  if(rr<0||rr>=R||cc<0||cc>=C||x[rr][cc]!==m)break;n++}if(n===4)return true}return false};
 const open=()=>[...Array(C).keys()].filter(c=>!g[0][c]);
 const bot=()=>{for(const m of['O','X'])for(const c of open()){const x=g.map(r=>[...r]);drop(x,c,m);if(win(x,m))return c}
  const o=open();return o.includes(3)&&Math.random()<.6?3:o[rand(o.length)]};
 const cs=cells(42,'c4',i=>{if(over||drop(g,i%C,'X')<0)return;
  if(win(g,'X')){over=true;draw();return say('🎉 You connect 4!')}
  if(!open().length){over=true;draw();return say('🤝 Draw!')}
  drop(g,bot(),'O');if(win(g,'O')){over=true;draw();return say('🤖 Bot connects 4!')}
  draw();say('Your turn 🔴 tap a column')});
 const draw=()=>cs.forEach((c,i)=>{const v=g[Math.floor(i/C)][i%C];
  c.textContent=v==='X'?'🔴':v==='O'?'🟡':'⚪';c.disabled=over});
 const reset=()=>{g=Array.from({length:R},()=>Array(C).fill(''));over=false;draw();say('Your turn 🔴 tap a column')};
 $('new').onclick=reset;reset()},
memory(){const icons=['🍎','🚗','⚽','🎸','🐶','🌙','⭐','🍕'];let deck,open,found,moves,lock;
 const cs=cells(16,'mem',i=>{if(lock||found.has(i)||open.includes(i))return;open.push(i);draw();
  if(open.length===2){moves++;const[a,b]=open;
   if(deck[a]===deck[b]){found.add(a);found.add(b);open=[];draw();
    say(found.size===16?'🎉 All pairs in '+moves+' moves!':'✅ Pair! Moves '+moves)}
   else{lock=true;setTimeout(()=>{open=[];lock=false;draw();say('Moves '+moves)},650)}}});
 const draw=()=>cs.forEach((c,i)=>c.textContent=found.has(i)||open.includes(i)?deck[i]:'❓');
 const reset=()=>{deck=[...icons,...icons].sort(()=>Math.random()-.5);open=[];found=new Set();moves=0;lock=false;draw();say('Match all pairs 🧠')};
 $('new').onclick=reset;reset()},
'2048'(){let g,score;const col={2:'#3b4a7a',4:'#3652ff',8:'#7c3aed',16:'#db2777',32:'#ea580c',64:'#dc2626',128:'#ca8a04',256:'#65a30d',512:'#059669',1024:'#0891b2',2048:'#9ce800'};
 const cs=cells(16,'g2048',()=>{});
 const spawn=()=>{const f=[];g.flat().forEach((v,i)=>{if(!v)f.push(i)});
  if(f.length){const i=f[rand(f.length)];g[Math.floor(i/4)][i%4]=Math.random()<.9?2:4}};
 const draw=()=>{cs.forEach((c,i)=>{const v=g.flat()[i];c.textContent=v||'';
  c.style.background=v?col[v]||'#9ce800':'';c.style.color=v>=2048?'#102006':'#fff'});
  say('Score '+score+' · swipe or use arrows')};
 const slide=r=>{const a=r.filter(Boolean);for(let i=0;i<a.length-1;i++)
  if(a[i]===a[i+1]){a[i]*=2;score+=a[i];a.splice(i+1,1)}while(a.length<4)a.push(0);return a};
 const move=d=>{const before=JSON.stringify(g),rot=x=>x[0].map((_,i)=>x.map(r=>r[i]).reverse());
  let x=g;const t={left:0,up:1,right:2,down:3}[d];
  for(let i=0;i<t;i++)x=rot(x);x=x.map(slide);for(let i=0;i<(4-t)%4;i++)x=rot(x);g=x;
  if(JSON.stringify(g)!==before)spawn();draw()};
 let sx,sy;B.ontouchstart=e=>{sx=e.touches[0].clientX;sy=e.touches[0].clientY};
 B.ontouchend=e=>{const dx=e.changedTouches[0].clientX-sx,dy=e.changedTouches[0].clientY-sy;
  move(Math.abs(dx)>Math.abs(dy)?(dx>0?'right':'left'):(dy>0?'down':'up'))};
 document.querySelectorAll('[data-dir]').forEach(b=>b.onclick=()=>move(b.dataset.dir));
 $('pad').style.display='grid';
 const reset=()=>{g=Array.from({length:4},()=>Array(4).fill(0));score=0;spawn();spawn();draw()};
 $('new').onclick=reset;reset()},
snake(){B.innerHTML='<canvas id=cv width=300 height=300></canvas>';B.className='';
 const cv=$('cv'),x=cv.getContext('2d');let s,dir,food,score,timer;
 const draw=()=>{x.fillStyle='#0a1a10';x.fillRect(0,0,300,300);
  x.font='20px serif';x.fillText('🍎',food[0]*20,food[1]*20+18);
  s.forEach((p,i)=>{x.fillStyle=i?'#65a30d':'#9ce800';
   x.beginPath();x.roundRect(p[0]*20+1,p[1]*20+1,18,18,6);x.fill()});
  say('Score '+score+' · swipe or arrows')};
 const step=()=>{const h=[s[0][0]+dir[0],s[0][1]+dir[1]];
  if(h[0]<0||h[1]<0||h[0]>14||h[1]>14||s.some(p=>p[0]===h[0]&&p[1]===h[1])){
   clearInterval(timer);return say('💀 Game over · score '+score)}
  s.unshift(h);if(h[0]===food[0]&&h[1]===food[1]){score+=10;food=[rand(15),rand(15)]}else s.pop();draw()};
 const turn=d=>{const m={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]}[d];
  if(m[0]+dir[0]||m[1]+dir[1])dir=m};
 document.querySelectorAll('[data-dir]').forEach(b=>b.onclick=()=>turn(b.dataset.dir));
 $('pad').style.display='grid';
 let sx,sy;cv.ontouchstart=e=>{sx=e.touches[0].clientX;sy=e.touches[0].clientY};
 cv.ontouchend=e=>{const dx=e.changedTouches[0].clientX-sx,dy=e.changedTouches[0].clientY-sy;
  turn(Math.abs(dx)>Math.abs(dy)?(dx>0?'right':'left'):(dy>0?'down':'up'))};
 const reset=()=>{s=[[7,7],[6,7],[5,7]];dir=[1,0];food=[11,7];score=0;
  clearInterval(timer);timer=setInterval(step,170);draw()};
 $('new').onclick=reset;reset()},
chess(){const P={r:'♜',n:'♞',b:'♝',q:'♛',k:'♚',p:'♟',R:'♖',N:'♘',B:'♗',Q:'♕',K:'♔',P:'♙'};
 let b,sel,over;const white=c=>c&&c===c.toUpperCase(),black=c=>c&&c===c.toLowerCase();
 const path=(x1,y1,x2,y2)=>{const dx=Math.sign(x2-x1),dy=Math.sign(y2-y1);let x=x1+dx,y=y1+dy;
  while(x!==x2||y!==y2){if(b[y][x])return false;x+=dx;y+=dy}return true};
 const legal=(x1,y1,x2,y2)=>{const p=b[y1][x1],t=b[y2][x2];if(!p||x1===x2&&y1===y2)return false;
  if(t&&white(p)===white(t))return false;const dx=x2-x1,dy=y2-y1,ax=Math.abs(dx),ay=Math.abs(dy);
  switch(p.toLowerCase()){case'p':{const d=white(p)?-1:1,st=white(p)?6:1;
    return dx===0&&!t&&(dy===d||y1===st&&dy===2*d&&!b[y1+d][x1])||ax===1&&dy===d&&!!t}
   case'n':return ax*ay===2;case'b':return ax===ay&&path(x1,y1,x2,y2);
   case'r':return(!dx||!dy)&&path(x1,y1,x2,y2);
   case'q':return(ax===ay||!dx||!dy)&&path(x1,y1,x2,y2);
   case'k':return ax<=1&&ay<=1}return false};
 const moves=whiteSide=>{const out=[];for(let y=0;y<8;y++)for(let x=0;x<8;x++){
  if(whiteSide?!white(b[y][x]):!black(b[y][x]))continue;
  for(let y2=0;y2<8;y2++)for(let x2=0;x2<8;x2++)if(legal(x,y,x2,y2))out.push([x,y,x2,y2])}return out};
 const doMove=([x1,y1,x2,y2])=>{let p=b[y1][x1];
  if(p==='P'&&y2===0)p='Q';if(p==='p'&&y2===7)p='q';
  const cap=b[y2][x2];b[y2][x2]=p;b[y1][x1]='';return cap};
 const cs=cells(64,'chess',i=>{if(over)return;const x=i%8,y=Math.floor(i/8);
  if(sel&&legal(sel[0],sel[1],x,y)){const cap=doMove([sel[0],sel[1],x,y]);sel=null;
   if(cap==='k'){over=true;draw();return say('🎉 Checkmate — you win!')}
   const ms=moves(false);if(!ms.length){over=true;draw();return say('🤝 Stalemate')}
   const val={p:1,n:3,b:3,r:5,q:9,k:99};
   ms.sort((a,c)=>(val[(b[c[3]][c[2]]||'').toLowerCase()]||0)-(val[(b[a[3]][a[2]]||'').toLowerCase()]||0));
   const cap2=doMove(ms[0]);draw();
   if(cap2==='K'){over=true;draw();return say('🤖 Bot wins')}
   return say('Your turn ♔ you are White')}
  sel=white(b[y][x])?[x,y]:null;draw()});
 const draw=()=>cs.forEach((c,i)=>{const x=i%8,y=Math.floor(i/8);
  c.textContent=P[b[y][x]]||'';c.className='cell '+((x+y)%2?'d':'l')+(sel&&sel[0]===x&&sel[1]===y?' sel':'')});
 const reset=()=>{b=[['r','n','b','q','k','b','n','r'],Array(8).fill('p'),
  ...Array.from({length:4},()=>Array(8).fill('')),Array(8).fill('P'),
  ['R','N','B','Q','K','B','N','R']];sel=null;over=false;draw();say('Your turn ♔ you are White')};
 $('new').onclick=reset;reset()}
};
G[document.body.dataset.game]();
`;

export const LIVE_GAMES = ['ttt', 'chess', 'connect4', '2048', 'snake', 'memory'];

export function gameCardHtml(game) {
  const meta = {
    ttt: ['❌', 'Tic Tac Toe', 'Vs bot · tap a cell'],
    chess: ['♟️', 'Chess', 'You are White · vs bot'],
    connect4: ['🔴', 'Connect Four', 'Drop · connect 4'],
    2048: ['🧩', '2048', 'Swipe · merge tiles'],
    snake: ['🐍', 'Snake', 'Eat · grow · survive'],
    memory: ['🧠', 'Memory', 'Match all pairs'],
  }[game];
  if (!meta) throw new Error(`no live card for ${game}`);
  const [icon, name, tag] = meta;
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>${CSS}</style></head>
<body data-game="${game}"><div class="orb o1"></div><div class="orb o2"></div>
<div class="stage"><h1>${icon} ${name}</h1><div class="sub">XBOT LIVE · ${tag}</div>
<div class="card"><div id="board" class="board"></div>
<div id="pad" class="pad" style="display:none">
<span></span><button class="cell" data-dir="up">⬆️</button><span></span>
<button class="cell" data-dir="left">⬅️</button><button class="cell" data-dir="down">⬇️</button>
<button class="cell" data-dir="right">➡️</button></div></div>
<div id="status" class="status"></div>
<button id="new" class="btn">🔄 New game</button>
<div class="small">Play right here in chat · XBOT</div></div>
<script>${JS}</script></body></html>`;
}
