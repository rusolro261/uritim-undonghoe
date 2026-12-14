const express = require('express');
const http = require('http');
const path = require('path');
const QRCode = require('qrcode');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));
app.get('/play/:code', (req, res) => res.sendFile(path.join(__dirname, 'public', 'play.html')));
app.get('/health', (req, res) => res.json({ ok: true }));

const GAMES = {
  tug:      { name: '한마음 당기기', type: 'team', duration: 20, desc: '팀원 모두 연타해서 줄을 당기세요!' },
  pouch:    { name: '복주머니 명중전', type: 'team', duration: 20, desc: '타이밍 맞춰 복주머니를 던지세요!' },
  sprint:   { name: '번개 질주', type: 'race', duration: 15, desc: '왼발·오른발 번갈아 빠르게!' },
  hurdle:   { name: '폴짝 장애물 레이스', type: 'race', duration: 20, desc: '장애물이 올 때 폴짝 뛰세요!' },
  swim:     { name: '물살 헤엄치기', type: 'race', duration: 20, desc: '왼팔·오른팔 번갈아 저으세요!' },
  mole:     { name: '뿅망치 대소동', type: 'tap', duration: 20, desc: '뿅! 나타나는 친구를 잡으세요!' },
  target:   { name: '과녁 명중 챌린지', type: 'tap', duration: 20, desc: '움직이는 과녁 중심을 맞히세요!' },
  ten:      { name: '딱! 10초 감각왕', type: 'timing', duration: 12, desc: '5초 뒤 가려집니다. 딱 10초에 멈추세요!' },
  marble:   { name: '행운 구슬 뽑기', type: 'draw', duration: 0, desc: '행운의 구슬 주인공은 누구?' },
  number:   { name: '숫자 공 추첨', type: 'draw', duration: 0, desc: '행운의 숫자 공을 뽑습니다!' },
};

const rooms = new Map();
const codeChars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function makeCode() {
  let c;
  do { c = Array.from({ length: 4 }, () => codeChars[Math.floor(Math.random() * codeChars.length)]).join(''); }
  while (rooms.has(c));
  return c;
}
function publicState(room) {
  const players = [...room.players.values()].map(p => ({ id: p.id, name: p.name, team: p.team, score: p.score, bot: !!p.bot }));
  const teamScore = { coral: 0, mint: 0 };
  players.forEach(p => { teamScore[p.team] += p.score; });
  return {
    code: room.code, phase: room.phase, game: room.game, gameInfo: room.game ? GAMES[room.game] : null,
    players, teamScore, endsAt: room.endsAt, drawResult: room.drawResult, games: GAMES,
  };
}
function emitRoom(room) { io.to(room.code).emit('state', publicState(room)); }

function endGame(room) {
  if (room.timer) clearTimeout(room.timer);
  if (room.botTimer) clearInterval(room.botTimer);
  room.phase = 'result'; room.endsAt = null;
  emitRoom(room);
}

io.on('connection', (socket) => {
  socket.on('host:create', async (cb) => {
    const code = makeCode();
    const room = { code, hostId: socket.id, players: new Map(), phase: 'lobby', game: null, endsAt: null, drawResult: null, timer: null, botTimer: null };
    rooms.set(code, room);
    socket.join(code); socket.data.room = code; socket.data.host = true;
    const base = process.env.PUBLIC_URL || '';
    cb && cb({ code, joinPath: `/play/${code}`, base });
    emitRoom(room);
  });

  socket.on('host:qr', async (url, cb) => {
    try { cb && cb(await QRCode.toDataURL(url, { width: 320, margin: 1 })); } catch { cb && cb(null); }
  });

  socket.on('player:join', ({ code, name }, cb) => {
    code = String(code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return cb && cb({ error: '방을 찾을 수 없어요. 코드를 확인해 주세요.' });
    name = String(name || '참가자').slice(0, 12).trim() || '참가자';
    const counts = { coral: 0, mint: 0 };
    room.players.forEach(p => counts[p.team]++);
    const team = counts.coral <= counts.mint ? 'coral' : 'mint';
    room.players.set(socket.id, { id: socket.id, name, team, score: 0, lastSide: null, lastAt: 0, bot: false });
    socket.join(code); socket.data.room = code;
    cb && cb({ ok: true, team, name });
    emitRoom(room);
  });

  socket.on('host:addBots', (n) => {
    const room = rooms.get(socket.data.room);
    if (!room || !socket.data.host) return;
    const names = ['리허설 민지', '리허설 준호', '리허설 서연', '리허설 태민', '리허설 지우', '리허설 현우'];
    for (let i = 0; i < Math.min(n || 5, 10); i++) {
      const id = 'bot-' + Math.random().toString(36).slice(2, 9);
      const counts = { coral: 0, mint: 0 };
      room.players.forEach(p => counts[p.team]++);
      room.players.set(id, { id, name: names[i % names.length], team: counts.coral <= counts.mint ? 'coral' : 'mint', score: 0, bot: true, lastSide: null, lastAt: 0 });
    }
    emitRoom(room);
  });
  socket.on('host:clearBots', () => {
    const room = rooms.get(socket.data.room); if (!room || !socket.data.host) return;
    [...room.players.keys()].forEach(id => { if (room.players.get(id).bot) room.players.delete(id); });
    emitRoom(room);
  });
  socket.on('host:kick', (id) => {
    const room = rooms.get(socket.data.room); if (!room || !socket.data.host) return;
    room.players.delete(id); io.sockets.sockets.get(id)?.disconnect(true); emitRoom(room);
  });

  socket.on('host:select', (game) => {
    const room = rooms.get(socket.data.room); if (!room || !socket.data.host || !GAMES[game]) return;
    room.game = game; room.phase = 'ready'; room.drawResult = null;
    room.players.forEach(p => { p.score = 0; p.lastSide = null; });
    emitRoom(room);
  });

  socket.on('host:start', () => {
    const room = rooms.get(socket.data.room); if (!room || !socket.data.host || !room.game) return;
    const info = GAMES[room.game];
    room.players.forEach(p => { p.score = 0; p.lastSide = null; p.done = false; });
    room.drawResult = null;
    if (info.type === 'draw') {
      room.phase = 'drawing'; emitRoom(room);
      setTimeout(() => {
        const list = [...room.players.values()];
        if (room.game === 'marble') {
          const winner = list.length ? list[Math.floor(Math.random() * list.length)] : null;
          room.drawResult = { kind: 'marble', winner: winner ? winner.name : '참가자 없음', team: winner?.team };
        } else {
          room.drawResult = { kind: 'number', number: 1 + Math.floor(Math.random() * 45) };
        }
        endGame(room);
      }, 3500);
      return;
    }
    room.phase = 'countdown'; emitRoom(room);
    setTimeout(() => {
      if (!rooms.has(room.code)) return;
      room.phase = 'playing'; room.endsAt = Date.now() + info.duration * 1000; emitRoom(room);
      room.botTimer = setInterval(() => {
        room.players.forEach(p => { if (p.bot && Math.random() < 0.75) p.score += 1 + Math.floor(Math.random() * 2); });
        emitRoom(room);
      }, 450);
      room.timer = setTimeout(() => endGame(room), info.duration * 1000);
    }, 3000);
  });

  socket.on('host:end', () => {
    const room = rooms.get(socket.data.room); if (!room || !socket.data.host) return;
    endGame(room);
  });
  socket.on('host:lobby', () => {
    const room = rooms.get(socket.data.room); if (!room || !socket.data.host) return;
    if (room.timer) clearTimeout(room.timer);
    if (room.botTimer) clearInterval(room.botTimer);
    room.phase = 'lobby'; room.game = null; room.drawResult = null;
    room.players.forEach(p => p.score = 0);
    emitRoom(room);
  });

  // 참가자 액션: points는 클라이언트 게임 판정(명중 등), 서버에서 상한·속도 제한
  socket.on('player:action', ({ side, points } = {}) => {
    const room = rooms.get(socket.data.room); if (!room || room.phase !== 'playing') return;
    const p = room.players.get(socket.id); if (!p || p.done) return;
    const now = Date.now();
    if (now - p.lastAt < 90) return; // 연타 속도 제한
    const info = GAMES[room.game];
    if ((room.game === 'sprint' || room.game === 'swim')) {
      if (side && p.lastSide === side) return;
      p.lastSide = side;
    }
    p.lastAt = now;
    const pts = Math.max(0, Math.min(Number(points) || 1, 10));
    p.score += pts;
    emitRoom(room);
  });

  // 10초 게임: 경과 시간 제출, 오차로 점수 환산
  socket.on('player:tenStop', (elapsedMs) => {
    const room = rooms.get(socket.data.room); if (!room || room.phase !== 'playing' || room.game !== 'ten') return;
    const p = room.players.get(socket.id); if (!p || p.done) return;
    p.done = true;
    const err = Math.abs(Number(elapsedMs) - 10000);
    p.score = Math.max(0, Math.round(1000 - err / 5));
    p.elapsed = Number(elapsedMs);
    emitRoom(room);
  });

  socket.on('disconnect', () => {
    const room = rooms.get(socket.data.room); if (!room) return;
    if (socket.data.host) {
      // 진행자 재접속 여유: 10분 뒤 방 삭제
      setTimeout(() => { if (rooms.get(room.code)?.hostId === socket.id) rooms.delete(room.code); }, 10 * 60 * 1000);
    } else {
      room.players.delete(socket.id); emitRoom(room);
    }
  });
});

server.listen(PORT, () => console.log(`우리팀 운동회 실행 중: http://localhost:${PORT}`));
