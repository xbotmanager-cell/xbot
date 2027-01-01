/* XBOT live games — playable in WhatsApp webview. No build, no deps. */
'use strict';
const app = document.getElementById('app');
const GAMES = [
  ['ttt','❌','Tic Tac Toe','Vs bot · buttons in chat too'],['chess','♟️','Chess','Full board vs bot'],
  ['connect4','🔴','Connect Four','Drop · connect 4'],['2048','🧩','2048','Swipe · merge tiles'],
  ['snake','🐍','Snake','Eat · grow · survive'],['memory','🧠','Memory','Match all pairs'],
  ['mines','💣','Mines','Find gems, dodge mines'],['slots','🎰','Slots','Spin · jackpot'],
  ['roulette','🎡','Roulette','Red, black or number'],['blackjack','🃏','Blackjack','Beat the dealer to 21'],
];
const slug = (location.pathname.replace(/\/+$/,'').split('/').pop() || '').toLowerCase();
const $ = (h) => { const d = document.createElement('div'); d.innerHTML = h.trim(); return d.firstElementChild; };
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const rand = (n) => Math.floor(Math.random() * n);
const shuffle = (a) => a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(v => v[1]);

function tilt(node) {
  const move = (x, y) => { const r = node.getBoundingClientRect();
    node.style.setProperty('--ry', (((x - r.left) / r.width - .5) * 10) + 'deg');
    node.style.setProperty('--rx', ((.5 - (y - r.top) / r.height) * 10) + 'deg');
    node.style.setProperty('--gx', ((x - r.left) / r.width * 100) + '%');
    node.style.setProperty('--gy', ((y - r.top) / r.height * 100) + '%'); };
  node.addEventListener('pointermove', e => move(e.clientX, e.clientY));
  node.addEventListener('pointerleave', () => { node.style.setProperty('--rx', '0deg'); node.style.setProperty('--ry', '0deg'); });
}
function panel(icon, title) {
  app.innerHTML = '';
  const p = el('section', 'panel');
  p.append(el('h2', '', `${icon} ${title}`));
  const status = el('p', 'status', ''); p.append(status);
  const body = el('div'); p.append(body);
  app.append(p); tilt(p);
  return { p, status, body,
    say: (t) => { status.textContent = t; },
    scores: (items) => { const s = el('div', 'score');
      items.forEach(([k, v]) => { const d = el('div'); d.append(el('small', '', k), el('b', '', String(v))); s.append(d); });
      body.prepend(s); return [...s.querySelectorAll('b')]; },
    actions: (btns) => { const r = el('div', 'row');
      btns.forEach(([label, fn, ghost]) => { const b = el('button', 'btn' + (ghost ? ' ghost' : ''), label); b.onclick = fn; r.append(b); });
      p.append(r); return r; } };
}
function hub() {
  document.title = 'XBOT Games';
  app.innerHTML = `<div class="hero"><h1>Play live<br>in WhatsApp</h1><p>10 games · super 3D · tap and play 🎮</p></div>`;
  const grid = el('div', 'cards');
  for (const [s, icon, name, tag] of GAMES) {
    const a = el('a', 'gcard'); a.href = `/games/${s}`;
    a.innerHTML = `<span class="ic">${icon}</span><b>${name}</b><span>${tag}</span><br><span class="play">▶ Play</span>`;
    tilt(a); grid.append(a);
  }
  app.append(grid);
}

/* ---------- Tic Tac Toe ---------- */
function ttt() {
  const ui = panel('❌', 'Tic Tac Toe'); let board, over;
  const boardEl = el('div', 'board ttt'); ui.body.append(boardEl);
  const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  const winner = b => { for (const [a,c,d] of lines) if (b[a] && b[a] === b[c] && b[a] === b[d]) return b[a];
    return b.every(Boolean) ? 'draw' : null; };
  const botMove = () => { const free = board.map((c,i)=>c?null:i).filter(i=>i!==null);
    const wins = m => free.find(i => { const b=[...board]; b[i]=m; return winner(b)===m; });
    return wins('O') ?? wins('X') ?? (free.includes(4)?4:undefined) ?? [0,2,6,8].find(i=>free.includes(i)) ?? free[rand(free.length)]; };
  function draw() { boardEl.innerHTML = '';
    board.forEach((c, i) => { const b = el('button', 'cell', c === 'X' ? '❌' : c === 'O' ? '⭕' : '');
      b.disabled = over || !!c; b.onclick = () => play(i); boardEl.append(b); }); }
  function play(i) { if (over || board[i]) return; board[i] = 'X';
    let w = winner(board); if (!w) { board[botMove()] = 'O'; w = winner(board); }
    over = !!w; draw();
    ui.say(w === 'X' ? '🎉 You win!' : w === 'O' ? '🤖 Bot wins!' : w === 'draw' ? '🤝 Draw!' : 'Your turn — you are ❌'); }
  function reset() { board = Array(9).fill(''); over = false; draw(); ui.say('Your turn — you are ❌'); }
  ui.actions([['🔄 New game', reset], ['🎮 All games', () => location.href = '/games', true]]); reset();
}

/* ---------- Connect Four ---------- */
function connect4() {
  const ui = panel('🔴', 'Connect Four'); const R = 6, C = 7; let grid, over;
  const boardEl = el('div', 'board c4'); ui.body.append(boardEl);
  const drop = (g, col, mark) => { for (let r = R - 1; r >= 0; r--) if (!g[r][col]) { g[r][col] = mark; return r; } return -1; };
  function win(g, mark) { const dirs = [[0,1],[1,0],[1,1],[1,-1]];
    for (let r=0;r<R;r++) for (let c=0;c<C;c++) if (g[r][c]===mark)
      for (const [dr,dc] of dirs) { let n=0; for (let k=0;k<4;k++){ const rr=r+dr*k, cc=c+dc*k;
        if (rr<0||rr>=R||cc<0||cc>=C||g[rr][cc]!==mark) break; n++; } if (n===4) return true; } return false; }
  const cols = g => [...Array(C).keys()].filter(c => !g[0][c]);
  function botCol() { for (const mark of ['O','X']) for (const c of cols(grid)) {
      const g = grid.map(r=>[...r]); drop(g,c,mark); if (win(g,mark)) return c; }
    const open = cols(grid); return open.includes(3) && Math.random()<.6 ? 3 : open[rand(open.length)]; }
  function draw() { boardEl.innerHTML = '';
    grid.flat().forEach((v, i) => { const b = el('button','cell', v==='X'?'🔴':v==='O'?'🟡':'⚪');
      b.disabled = over; b.onclick = () => play(i % C); boardEl.append(b); }); }
  function play(col) { if (over || drop(grid, col, 'X') < 0) return;
    if (win(grid,'X')) { over=true; draw(); return ui.say('🎉 You connect 4 — you win!'); }
    if (!cols(grid).length) { over=true; draw(); return ui.say('🤝 Draw!'); }
    drop(grid, botCol(), 'O');
    if (win(grid,'O')) { over=true; draw(); return ui.say('🤖 Bot connects 4!'); }
    draw(); ui.say('Your turn 🔴 — tap a column'); }
  function reset() { grid = Array.from({length:R},()=>Array(C).fill('')); over=false; draw(); ui.say('Your turn 🔴 — tap a column'); }
  ui.actions([['🔄 New game', reset], ['🎮 All games', () => location.href='/games', true]]); reset();
}

/* ---------- 2048 ---------- */
function game2048() {
  const ui = panel('🧩', '2048'); let grid, score, best = +(localStorage.xbot2048 || 0);
  const [scoreEl, bestEl] = ui.scores([['SCORE',0],['BEST',best]]);
  const boardEl = el('div','board g2048'); ui.body.append(boardEl);
  const colors = {2:'#3b4a7a',4:'#3652ff',8:'#7c3aed',16:'#db2777',32:'#ea580c',64:'#dc2626',128:'#ca8a04',256:'#65a30d',512:'#059669',1024:'#0891b2',2048:'#9ce800'};
  const spawn = () => { const free=[]; grid.flat().forEach((v,i)=>{ if(!v) free.push(i); });
    if (free.length) { const i=free[rand(free.length)]; grid[Math.floor(i/4)][i%4] = Math.random()<.9?2:4; } };
  function draw() { boardEl.innerHTML=''; scoreEl.textContent=score; bestEl.textContent=best;
    grid.flat().forEach(v=>{ const c=el('div','cell', v||''); if(v) c.style.background=colors[v]||'#9ce800';
      if(v>=2048) c.style.color='#0a1400'; boardEl.append(c); }); }
  function slide(row) { const a=row.filter(Boolean); let gained=0;
    for(let i=0;i<a.length-1;i++) if(a[i]===a[i+1]){ a[i]*=2; gained+=a[i]; a.splice(i+1,1); }
    while(a.length<4) a.push(0); return [a,gained]; }
  function move(dir) { const before=JSON.stringify(grid); let gained=0;
    const rot=g=>g[0].map((_,i)=>g.map(r=>r[i]).reverse());
    let g=grid; const turns={left:0,up:1,right:2,down:3}[dir];
    for(let i=0;i<turns;i++) g=rot(g);
    g=g.map(r=>{ const [nr,gn]=slide(r); gained+=gn; return nr; });
    for(let i=0;i<(4-turns)%4;i++) g=rot(g);
    grid=g; if (JSON.stringify(grid)===before) return;
    score+=gained; best=Math.max(best,score); localStorage.xbot2048=best; spawn(); draw();
    if (grid.flat().includes(2048)) ui.say('🏆 2048! You win — keep going!');
    else if (!grid.flat().includes(0) && !grid.some((r,y)=>r.some((v,x)=>v===r[x+1]||v===(grid[y+1]||[])[x]))) ui.say('💀 No moves left. New game?');
    else ui.say('Swipe or use buttons 👇'); }
  let tx=0, ty=0;
  boardEl.addEventListener('touchstart',e=>{tx=e.touches[0].clientX;ty=e.touches[0].clientY;},{passive:true});
  boardEl.addEventListener('touchend',e=>{ const dx=e.changedTouches[0].clientX-tx, dy=e.changedTouches[0].clientY-ty;
    if (Math.max(Math.abs(dx),Math.abs(dy))<24) return;
    move(Math.abs(dx)>Math.abs(dy)?(dx>0?'right':'left'):(dy>0?'down':'up')); },{passive:true});
  document.addEventListener('keydown',e=>{ const m={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down'}[e.key]; if(m){e.preventDefault();move(m);} });
  const pad=el('div','pad'); [['',''],['⬆️','up'],['',''],['⬅️','left'],['⬇️','down'],['➡️','right']].forEach(([t,d])=>{
    const b=el('button','btn ghost',t); if(d) b.onclick=()=>move(d); else b.style.visibility='hidden'; pad.append(b); });
  ui.body.append(pad);
  function reset(){ grid=Array.from({length:4},()=>Array(4).fill(0)); score=0; spawn(); spawn(); draw(); ui.say('Swipe or use buttons 👇'); }
  ui.actions([['🔄 New game',reset],['🎮 All games',()=>location.href='/games',true]]); reset();
}

/* ---------- Snake ---------- */
function snake() {
  const ui = panel('🐍','Snake'); const [scoreEl,bestEl]=ui.scores([['SCORE',0],['BEST',+(localStorage.xbotSnake||0)]]);
  const cv=el('canvas','snake'); cv.width=cv.height=400; ui.body.append(cv);
  const ctx=cv.getContext('2d'); const N=20, S=400/N; let body,dir,next,food,score,timer,alive;
  const place=()=>{ do{ food=[rand(N),rand(N)]; }while(body.some(([x,y])=>x===food[0]&&y===food[1])); };
  function draw(){ ctx.clearRect(0,0,400,400);
    ctx.fillStyle='#f472b6'; ctx.beginPath(); ctx.arc(food[0]*S+S/2,food[1]*S+S/2,S/2.4,0,7); ctx.fill();
    body.forEach(([x,y],i)=>{ ctx.fillStyle=i?'#22d3ee':'#9ce800';
      ctx.beginPath(); ctx.roundRect(x*S+1.5,y*S+1.5,S-3,S-3,6); ctx.fill(); }); }
  function step(){ dir=next; const head=[body[0][0]+dir[0],body[0][1]+dir[1]];
    if(head[0]<0||head[1]<0||head[0]>=N||head[1]>=N||body.some(([x,y])=>x===head[0]&&y===head[1])){
      alive=false; clearInterval(timer); ui.say(`💀 Game over — score ${score}`); return; }
    body.unshift(head);
    if(head[0]===food[0]&&head[1]===food[1]){ score+=10; scoreEl.textContent=score;
      if(score>+(localStorage.xbotSnake||0)){localStorage.xbotSnake=score;bestEl.textContent=score;} place(); }
    else body.pop(); draw(); }
  const setDir=(x,y)=>{ if(dir[0]===-x&&dir[1]===-y) return; next=[x,y]; };
  const pad=el('div','pad'); [['',''],['⬆️',[0,-1]],['',''],['⬅️',[-1,0]],['⬇️',[0,1]],['➡️',[1,0]]].forEach(([t,d])=>{
    const b=el('button','btn ghost',t); if(d) b.onclick=()=>setDir(d[0],d[1]); else b.style.visibility='hidden'; pad.append(b); });
  ui.body.append(pad);
  let tx=0,ty=0; cv.addEventListener('touchstart',e=>{tx=e.touches[0].clientX;ty=e.touches[0].clientY;},{passive:true});
  cv.addEventListener('touchmove',e=>{ const dx=e.touches[0].clientX-tx,dy=e.touches[0].clientY-ty;
    if(Math.max(Math.abs(dx),Math.abs(dy))<24)return;
    if(Math.abs(dx)>Math.abs(dy)) setDir(dx>0?1:-1,0); else setDir(0,dy>0?1:-1);
    tx=e.touches[0].clientX; ty=e.touches[0].clientY; },{passive:true});
  document.addEventListener('keydown',e=>{ const m={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(m){e.preventDefault();setDir(m[0],m[1]);} });
  function reset(){ body=[[10,10],[9,10],[8,10]]; dir=next=[1,0]; score=0; scoreEl.textContent=0; alive=true;
    place(); draw(); ui.say('Eat the pink dots 🍓'); clearInterval(timer); timer=setInterval(step,150); }
  ui.actions([['🔄 New game',reset],['🎮 All games',()=>location.href='/games',true]]); reset();
}

/* ---------- Memory ---------- */
function memory() {
  const ui=panel('🧠','Memory'); const icons=['🦁','⚽','🚀','💎','🍕','🎵','🌍','🔥'];
  const [movesEl,pairsEl]=ui.scores([['MOVES',0],['PAIRS','0/8']]);
  const boardEl=el('div','board mem'); ui.body.append(boardEl); let open,matched,moves,lock;
  function reset(){ open=[]; matched=0; moves=0; lock=false; movesEl.textContent=0; pairsEl.textContent='0/8';
    boardEl.innerHTML='';
    shuffle([...icons,...icons]).forEach(icon=>{ const b=el('button','cell','✕'); b.dataset.icon=icon;
      b.onclick=()=>flip(b); boardEl.append(b); });
    ui.say('Tap two cards — match all 8 pairs'); }
  function flip(b){ if(lock||b.classList.contains('flip')||b.disabled) return;
    b.classList.add('flip'); b.textContent=b.dataset.icon; open.push(b);
    if(open.length<2) return; moves++; movesEl.textContent=moves; lock=true;
    const [a,c]=open;
    if(a.dataset.icon===c.dataset.icon){ a.disabled=c.disabled=true; matched++; pairsEl.textContent=`${matched}/8`;
      open=[]; lock=false; ui.say(matched===8?`🏆 You win in ${moves} moves!`:'✅ Match!'); }
    else setTimeout(()=>{ a.classList.remove('flip'); c.classList.remove('flip');
      a.textContent=c.textContent='✕'; open=[]; lock=false; },650); }
  ui.actions([['🔄 New game',reset],['🎮 All games',()=>location.href='/games',true]]); reset();
}

/* ---------- Mines ---------- */
function mines() {
  const ui=panel('💣','Mines'); const N=6, BOMBS=6;
  const [gemsEl]=ui.scores([['GEMS','0/30'],['MINES',BOMBS]]);
  const boardEl=el('div','board mines'); ui.body.append(boardEl); let bombs,found,over;
  function reset(){ bombs=new Set(); while(bombs.size<BOMBS) bombs.add(rand(N*N));
    found=0; over=false; gemsEl.textContent='0/30'; boardEl.innerHTML='';
    for(let i=0;i<N*N;i++){ const b=el('button','cell','❓'); b.onclick=()=>tap(b,i); boardEl.append(b); }
    ui.say('Tap tiles — find 💎, dodge 💣'); }
  function tap(b,i){ if(over||b.disabled) return; b.disabled=true;
    if(bombs.has(i)){ over=true; b.textContent='💣';
      [...boardEl.children].forEach((c,j)=>{ if(bombs.has(j)) c.textContent='💣'; c.disabled=true; });
      ui.say(`💥 Boom! You found ${found} gems`); return; }
    b.textContent='💎'; found++; gemsEl.textContent=`${found}/30`;
    if(found===N*N-BOMBS){ over=true; ui.say('🏆 Perfect — all gems found!'); }
    else ui.say(`💎 ${found} gems — keep going or cash out`); }
  ui.actions([['🔄 New game',reset],['💰 Cash out',()=>{ if(!over){over=true;
    [...boardEl.children].forEach(c=>c.disabled=true); ui.say(`💰 Cashed out with ${found} gems!`);} }],
    ['🎮 All games',()=>location.href='/games',true]]); reset();
}

/* ---------- Slots / Roulette / Blackjack (fun credits) ---------- */
function credits(ui){ let bal=+(localStorage.xbotCredits||1000); if(!bal) bal=1000;
  const [balEl]=ui.scores([['CREDITS',bal]]);
  return { get:()=>bal, add:(n)=>{ bal+=n; localStorage.xbotCredits=bal; balEl.textContent=bal; } }; }
function slots(){
  const ui=panel('🎰','Slots'); const bank=credits(ui);
  const icons=['🍒','🍋','🍇','⭐','💎','7️⃣'];
  const reels=el('div','reels'); const cells=[0,1,2].map(()=>{const r=el('div','reel','7️⃣');reels.append(r);return r;});
  ui.body.append(reels); ui.say('Bet 50 credits — 3 of a kind wins big!');
  let spinning=false;
  function spin(){ if(spinning) return; if(bank.get()<50) return ui.say('No credits — tap +1000');
    spinning=true; bank.add(-50); cells.forEach(c=>c.classList.add('spin'));
    const tick=setInterval(()=>cells.forEach(c=>c.textContent=icons[rand(icons.length)]),90);
    setTimeout(()=>{ clearInterval(tick); const roll=cells.map(()=>icons[rand(icons.length)]);
      cells.forEach((c,i)=>{c.textContent=roll[i];c.classList.remove('spin');});
      const same=new Set(roll).size;
      const win=same===1?(roll[0]==='7️⃣'?5000:1000):same===2?100:0;
      if(win) bank.add(win);
      ui.say(win===5000?'🎉 JACKPOT 7️⃣7️⃣7️⃣ +5000!':win?`✨ You win +${win}!`:'No win — spin again!');
      spinning=false; },1100); }
  ui.actions([['🎰 Spin (50)',spin],['+1000 credits',()=>bank.add(1000),true],
    ['🎮 All games',()=>location.href='/games',true]]);
}
function roulette(){
  const ui=panel('🎡','Roulette'); const bank=credits(ui);
  const wheel=el('div','wheel'); const face=el('i','','?'); wheel.append(face); ui.body.append(wheel);
  let bet='red', deg=0, spinning=false;
  const reds=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
  const chips=el('div','chips');
  [['🔴 Red','red'],['⚫ Black','black'],['🟢 Zero','zero']].forEach(([label,v])=>{
    const b=el('button','chip'+(v===bet?' on':''),label);
    b.onclick=()=>{ bet=v; [...chips.children].forEach(c=>c.classList.remove('on')); b.classList.add('on'); };
    chips.append(b); });
  ui.body.append(chips); ui.say('Bet 50 credits — pick a colour, spin!');
  function spin(){ if(spinning) return; if(bank.get()<50) return ui.say('No credits — tap +1000');
    spinning=true; bank.add(-50); const n=rand(37);
    deg+=1440+rand(360); wheel.style.transform=`rotate(${deg}deg)`; face.textContent='…';
    setTimeout(()=>{ const color=n===0?'zero':reds.has(n)?'red':'black';
      face.textContent=n; face.style.color=color==='red'?'#fb7185':color==='zero'?'#4ade80':'#e5e7eb';
      const win=bet===color?(color==='zero'?1750:100):0;
      if(win) bank.add(win);
      ui.say(win?`🎉 ${n} ${color} — you win +${win}!`:`${n} ${color} — no win`);
      spinning=false; },2450); }
  ui.actions([['🎡 Spin (50)',spin],['+1000 credits',()=>bank.add(1000),true],
    ['🎮 All games',()=>location.href='/games',true]]);
}
function blackjack(){
  const ui=panel('🃏','Blackjack'); const bank=credits(ui);
  const dealerEl=el('div','hand'), playerEl=el('div','hand');
  ui.body.append(el('p','status','Dealer'),dealerEl,el('p','status','You'),playerEl);
  let deck,player,dealer,over=true;
  const suits=['♠','♥','♦','♣'];
  const value=hand=>{ let v=0,aces=0;
    hand.forEach(c=>{ if(c.r==='A'){aces++;v+=11;} else v+=['K','Q','J'].includes(c.r)?10:+c.r; });
    while(v>21&&aces){v-=10;aces--;} return v; };
  const cardEl=(c,hidden)=>{ const d=el('div','pcard'+(hidden?' back':['♥','♦'].includes(c.s)?' red':''),
    hidden?'✕':`${c.r}${c.s}`); return d; };
  function draw(hideDealer){ dealerEl.innerHTML=''; playerEl.innerHTML='';
    dealer.forEach((c,i)=>dealerEl.append(cardEl(c,hideDealer&&i===1)));
    player.forEach(c=>playerEl.append(cardEl(c,false))); }
  function finish(msg,win){ over=true; draw(false); if(win) bank.add(win); ui.say(msg); }
  function deal(){ if(bank.get()<50) return ui.say('No credits — tap +1000');
    bank.add(-50); over=false;
    deck=shuffle(suits.flatMap(s=>['A','2','3','4','5','6','7','8','9','10','J','Q','K'].map(r=>({r,s}))));
    player=[deck.pop(),deck.pop()]; dealer=[deck.pop(),deck.pop()]; draw(true);
    if(value(player)===21) finish('🃏 Blackjack! +125',125);
    else ui.say(`You have ${value(player)} — Hit or Stand?`); }
  function hit(){ if(over) return; player.push(deck.pop()); draw(true);
    const v=value(player);
    if(v>21) finish(`💥 Bust with ${v}`); else ui.say(`You have ${v} — Hit or Stand?`); }
  function stand(){ if(over) return; while(value(dealer)<17) dealer.push(deck.pop());
    const p=value(player), d=value(dealer);
    if(d>21) finish(`🎉 Dealer busts (${d}) — you win +100`,100);
    else if(p>d) finish(`🎉 ${p} beats ${d} — you win +100`,100);
    else if(p===d) finish(`🤝 Push ${p}–${d} — bet back`,50);
    else finish(`Dealer ${d} beats your ${p}`); }
  ui.actions([['🃏 Deal (50)',deal],['➕ Hit',hit],['✋ Stand',stand],
    ['+1000',()=>bank.add(1000),true],['🎮 All games',()=>location.href='/games',true]]);
  ui.say('Bet 50 credits — get closer to 21 than the dealer');
}

/* ---------- Chess (you are White, bot plays Black) ---------- */
function chess(){
  const ui=panel('♟️','Chess');
  const boardEl=el('div','board chess'); ui.body.append(boardEl);
  const glyph={K:'♔',Q:'♕',R:'♖',B:'♗',N:'♘',P:'♙',k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟'};
  const val={p:1,n:3,b:3,r:5,q:9,k:100};
  let board,sel,over;
  const isWhite=p=>p&&p===p.toUpperCase();
  function reset(){ board=[['r','n','b','q','k','b','n','r'],Array(8).fill('p'),
    ...Array.from({length:4},()=>Array(8).fill('')),Array(8).fill('P'),['R','N','B','Q','K','B','N','R']];
    sel=null; over=false; draw(); ui.say('You are White ♔ — tap a piece'); }
  function movesFor(b,r,c,ignoreCheck){
    const p=b[r][c]; if(!p) return []; const white=isWhite(p), t=p.toLowerCase(), out=[];
    const inside=(y,x)=>y>=0&&y<8&&x>=0&&x<8;
    const add=(y,x)=>{ if(!inside(y,x)) return false; const q=b[y][x];
      if(q&&isWhite(q)===white) return false; out.push([y,x]); return !q; };
    if(t==='p'){ const d=white?-1:1, start=white?6:1;
      if(inside(r+d,c)&&!b[r+d][c]){ out.push([r+d,c]);
        if(r===start&&!b[r+2*d][c]) out.push([r+2*d,c]); }
      [-1,1].forEach(dc=>{ const y=r+d,x=c+dc;
        if(inside(y,x)&&b[y][x]&&isWhite(b[y][x])!==white) out.push([y,x]); }); }
    else if(t==='n'){ [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]].forEach(([dr,dc])=>add(r+dr,c+dc)); }
    else if(t==='k'){ for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++) if(dr||dc) add(r+dr,c+dc); }
    else { const dirs=t==='r'?[[1,0],[-1,0],[0,1],[0,-1]]:t==='b'?[[1,1],[1,-1],[-1,1],[-1,-1]]
        :[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
      dirs.forEach(([dr,dc])=>{ let y=r+dr,x=c+dc; while(add(y,x)){y+=dr;x+=dc;} }); }
    if(ignoreCheck) return out;
    return out.filter(([y,x])=>{ const nb=b.map(row=>[...row]); nb[y][x]=nb[r][c]; nb[r][c]='';
      return !inCheck(nb,white); });
  }
  function inCheck(b,white){ let kr=-1,kc=-1;
    b.forEach((row,r)=>row.forEach((p,c)=>{ if(p===(white?'K':'k')){kr=r;kc=c;} }));
    if(kr<0) return true;
    for(let r=0;r<8;r++)for(let c=0;c<8;c++){ const p=b[r][c];
      if(p&&isWhite(p)!==white&&movesFor(b,r,c,true).some(([y,x])=>y===kr&&x===kc)) return true; }
    return false; }
  function allMoves(b,white){ const out=[];
    b.forEach((row,r)=>row.forEach((p,c)=>{ if(p&&isWhite(p)===white)
      movesFor(b,r,c).forEach(([y,x])=>out.push({from:[r,c],to:[y,x],cap:b[y][x]})); }));
    return out; }
  function apply(b,m){ const [r,c]=m.from,[y,x]=m.to; let p=b[r][c];
    if(p==='P'&&y===0)p='Q'; if(p==='p'&&y===7)p='q';
    b[y][x]=p; b[r][c]=''; }
  function draw(){ boardEl.innerHTML='';
    const hints=sel?movesFor(board,sel[0],sel[1]):[];
    board.forEach((row,r)=>row.forEach((p,c)=>{ const b=el('button',
      'cell '+(((r+c)%2)?'dark':'light')+(sel&&sel[0]===r&&sel[1]===c?' sel':'')
      +(hints.some(([y,x])=>y===r&&x===c)?' hint':''), p?glyph[p]:'');
      b.style.color=isWhite(p)?'#fff':'#111';
      b.style.textShadow=isWhite(p)?'0 2px 3px #000a':'0 1px 2px #fff8';
      b.onclick=()=>tap(r,c); boardEl.append(b); })); }
  function endCheck(whiteTurn){ const ms=allMoves(board,whiteTurn);
    if(ms.length) return false; over=true;
    ui.say(inCheck(board,whiteTurn)?(whiteTurn?'♚ Checkmate — bot wins!':'🏆 Checkmate — you win!')
      :'🤝 Stalemate — draw'); return true; }
  function bot(){ const ms=allMoves(board,false); if(!ms.length) return endCheck(false);
    ms.sort((a,b)=>(val[(b.cap||'').toLowerCase()]||0)-(val[(a.cap||'').toLowerCase()]||0));
    const best=val[(ms[0].cap||'').toLowerCase()]||0;
    const pool=ms.filter(m=>(val[(m.cap||'').toLowerCase()]||0)===best);
    apply(board,pool[rand(pool.length)]); draw();
    if(!endCheck(true)) ui.say(inCheck(board,true)?'⚠️ Check! Your move ♔':'Your move ♔'); }
  function tap(r,c){ if(over) return;
    if(sel&&movesFor(board,sel[0],sel[1]).some(([y,x])=>y===r&&x===c)){
      apply(board,{from:sel,to:[r,c]}); sel=null; draw();
      if(!endCheck(false)){ ui.say('Bot is thinking…'); setTimeout(bot,350); } return; }
    sel=isWhite(board[r][c])?[r,c]:null; draw(); }
  ui.actions([['🔄 New game',reset],['🎮 All games',()=>location.href='/games',true]]); reset();
}

const ROUTES={ttt,chess,connect4,'2048':game2048,snake,memory,mines,slots,roulette,blackjack};
const game=GAMES.find(g=>g[0]===slug);
if(game){ document.title=`${game[2]} · XBOT Games`; ROUTES[slug](); } else hub();
