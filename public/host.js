const socket = io();
let state = null, joinUrl = '';
const $ = id => document.getElementById(id);
socket.emit('host:create', ({ code }) => {
  joinUrl = `${location.origin}/play/${code}`;
  $('code').textContent = code; $('roomBadge').textContent = `방 코드 ${code}`; $('joinUrl').textContent = joinUrl;
  socket.emit('host:qr', joinUrl, data => { if (data) $('qr').src = data; });
});
$('copyBtn').onclick = () => navigator.clipboard?.writeText(joinUrl);
$('botBtn').onclick = () => socket.emit('host:addBots', 5);
$('clearBotBtn').onclick = () => socket.emit('host:clearBots');
$('startBtn').onclick = () => socket.emit('host:start');
$('endBtn').onclick = () => socket.emit('host:end');
$('lobbyBtn').onclick = () => socket.emit('host:lobby');

socket.on('state', s => {
  state = s;
  $('coralScore').textContent = s.teamScore.coral; $('mintScore').textContent = s.teamScore.mint;
  $('coralCount').textContent = s.players.filter(p=>p.team==='coral').length + '명';
  $('mintCount').textContent = s.players.filter(p=>p.team==='mint').length + '명';
  $('games').innerHTML = Object.entries(s.games).map(([k,g]) =>
    `<button data-game="${k}" class="${s.game===k?'selected':''}">${g.name}</button>`).join('');
  document.querySelectorAll('[data-game]').forEach(b => b.onclick = () => socket.emit('host:select', b.dataset.game));
  $('startBtn').disabled = !s.game || s.phase === 'playing' || s.phase === 'countdown';
  const sorted = [...s.players].sort((a,b)=>b.score-a.score);
  $('ranking').innerHTML = sorted.slice(0,10).map(p=>`<li>${p.team==='coral'?'🪸':'🌿'} ${p.name} — ${p.score}점</li>`).join('') || '<li>아직 참가자가 없어요</li>';
  $('players').innerHTML = s.players.map(p=>`<li>${p.name} (${p.team==='coral'?'코랄':'민트'}) <button onclick="kick('${p.id}')">내보내기</button></li>`).join('');
  if (s.gameInfo) { $('stageTitle').textContent = s.gameInfo.name; $('stageDesc').textContent = s.gameInfo.desc; }
  $('countdown').textContent = s.phase==='countdown' ? '준비…' : (s.phase==='result' ? '종료!' : '');
  const max = Math.max(10, ...s.players.map(p=>p.score));
  $('raceTrack').innerHTML = (s.phase==='playing'||s.phase==='result') && s.gameInfo?.type!=='draw'
    ? sorted.slice(0,8).map(p=>`<div class="runner"><span style="width:110px;text-align:right">${p.name}</span><div class="track"><div class="bar ${p.team}" style="width:${p.score/max*100}%"></div></div><b>${p.score}</b></div>`).join('') : '';
  $('drawStage').innerHTML = s.phase==='drawing' ? '<div class="ball">?</div><p>두구두구두구…</p>'
    : s.drawResult ? `<div class="ball">${s.drawResult.kind==='number'?s.drawResult.number:'🎉'}</div><h2>${s.drawResult.kind==='number'?'행운 번호 '+s.drawResult.number+'번!':'당첨: '+s.drawResult.winner}</h2>` : '';
});
window.kick = id => socket.emit('host:kick', id);
setInterval(() => {
  if (state?.phase==='playing' && state.endsAt) {
    const left = Math.max(0, Math.ceil((state.endsAt-Date.now())/1000));
    $('countdown').textContent = left;
  }
}, 250);
