const socket = io();
const $ = id => document.getElementById(id);
const code = location.pathname.split('/').pop().toUpperCase();
$('roomCode').textContent = code;
let me = null, state = null, tenStart = 0, moleTimer = null;

$('joinBtn').onclick = () => {
  socket.emit('player:join', { code, name: $('name').value }, res => {
    if (res.error) { $('err').textContent = res.error; return; }
    me = res; $('joinBox').hidden = true; $('gameBox').hidden = false;
    $('me').textContent = `${res.name} · ${res.team==='coral'?'🪸 코랄팀':'🌿 민트팀'}`;
  });
};
const act = (side, points=1) => socket.emit('player:action', { side, points });

function renderPad() {
  clearInterval(moleTimer);
  const pad = $('pad'); pad.innerHTML = '';
  if (!state?.game || state.phase !== 'playing') {
    pad.innerHTML = state?.phase==='countdown' ? '<div style="font-size:70px">준비…</div>'
      : state?.drawResult ? `<div class="ball">${state.drawResult.kind==='number'?state.drawResult.number:'🎉'}</div>`
      : '<div style="font-size:60px">⏳</div>';
    return;
  }
  const g = state.game;
  if (g==='sprint' || g==='swim') {
    pad.innerHTML = `<div class="two"><button class="padbtn" id="L">${g==='sprint'?'👟 왼발':'🏊 왼팔'}</button><button class="padbtn" id="R">${g==='sprint'?'👟 오른발':'🏊 오른팔'}</button></div>`;
    $('L').onclick = () => act('L'); $('R').onclick = () => act('R');
  } else if (g==='mole') {
    pad.innerHTML = '<div class="molegrid">' + Array.from({length:9},(_,i)=>`<button class="hole" data-i="${i}"></button>`).join('') + '</div>';
    let active = -1;
    const pop = () => { active = Math.floor(Math.random()*9);
      document.querySelectorAll('.hole').forEach((h,i)=>h.textContent = i===active ? '🐹' : ''); };
    pop(); moleTimer = setInterval(pop, 750);
    document.querySelectorAll('.hole').forEach(h => h.onclick = () => { if (+h.dataset.i===active){ act(null,3); pop(); } });
  } else if (g==='target') {
    pad.innerHTML = '<button class="padbtn" id="t">🎯 과녁</button>';
    $('t').onclick = () => act(null, 1 + Math.floor(Math.random()*5));
  } else if (g==='ten') {
    tenStart = Date.now();
    pad.innerHTML = '<button class="padbtn" id="t">딱 10초에 멈추기!</button>';
    const tick = setInterval(() => {
      const e = Date.now()-tenStart;
      $('timer').textContent = e < 5000 ? (e/1000).toFixed(1) : '?.?';
      if (e > 12000) clearInterval(tick);
    }, 50);
    $('t').onclick = () => { clearInterval(tick); socket.emit('player:tenStop', Date.now()-tenStart); pad.innerHTML='<div style="font-size:50px">제출 완료!</div>'; };
  } else if (state.gameInfo.type==='draw') {
    pad.innerHTML = '<div class="ball">?</div>';
  } else {
    const label = {tug:'🪢 당겨!', pouch:'🎁 던져!', hurdle:'🐰 폴짝!'}[g] || '눌러!';
    pad.innerHTML = `<button class="padbtn" id="t">${label}</button>`;
    $('t').onclick = () => act(null, g==='pouch' ? 1+Math.floor(Math.random()*3) : 1);
  }
}

socket.on('state', s => {
  state = s;
  $('coralScore').textContent = s.teamScore.coral; $('mintScore').textContent = s.teamScore.mint;
  if (s.gameInfo) { $('title').textContent = s.gameInfo.name; $('desc').textContent = s.gameInfo.desc; }
  const mine = s.players.find(p=>p.id===socket.id);
  if (mine) $('myScore').textContent = mine.score + '점';
  const sorted=[...s.players].sort((a,b)=>b.score-a.score);
  $('ranking').innerHTML = sorted.slice(0,5).map(p=>`<li>${p.name} — ${p.score}점</li>`).join('');
  renderPad();
});
setInterval(() => {
  if (state?.phase==='playing' && state.endsAt && state.game!=='ten')
    $('timer').textContent = Math.max(0, Math.ceil((state.endsAt-Date.now())/1000));
  else if (state?.game!=='ten') $('timer').textContent = '';
}, 250);
