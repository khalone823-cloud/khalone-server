// 주사위 결투 (Dice Duel) — Render용 멀티플레이 서버
const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const Rules = require('./public/rules.js');

const app = express();
// 배포 후 예전 파일이 브라우저에 남지 않도록 항상 새로 확인
app.use(express.static(path.join(__dirname, 'public'), { setHeaders: res => res.setHeader('Cache-Control', 'no-cache') }));
app.get('/version', (_q, r) => r.json({ rules: Rules.VERSION, cards: Rules.CARDS.length }));
app.get('/health', (_q, r) => r.send('ok'));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const TARGET = 10;           // 먼저 10라운드 이기면 승리
const rooms = new Map();
let quickRoom = null;

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c;
  do { c = Array.from({ length: 4 }, () => A[(Math.random() * A.length) | 0]).join(''); } while (rooms.has(c));
  return c;
}
function makeRoom(quick) {
  const r = { code: newCode(), players: [], m: null, round: 1, first: 0, turn: 0, phase: 'waiting', quick, rematch: new Set(), timer: null };
  rooms.set(r.code, r);
  return r;
}
const pub = m => ({ scores: m.scores, cards: m.cards, stars: m.stars, earned: m.earned });
function startMatch(r) {
  clearTimeout(r.timer);
  r.m = Rules.newMatch(TARGET, Math.random);
  r.round = 1; r.first = Math.random() < 0.5 ? 0 : 1; r.turn = r.first; r.phase = 'playing'; r.rematch.clear();
  r.players.forEach((p, i) => io.to(p.id).emit('start', {
    seat: i, names: r.players.map(q => q.name), skins: r.players.map(q => q.skin), round: r.round, turn: r.turn, target: TARGET, code: r.code, ...pub(r.m),
  }));
}
function join(sock, r, name) {
  r.players.push({ id: sock.id, name, skin: sock.data.skin || 'classic' });
  sock.data.room = r.code;
  sock.join(r.code);
  if (r.players.length === 2) { if (quickRoom === r) quickRoom = null; startMatch(r); }
  else sock.emit('waiting', { code: r.code, quick: r.quick });
}
function leave(sock) {
  const c = sock.data.room;
  if (!c) return;
  sock.data.room = null;
  sock.leave(c);
  const r = rooms.get(c);
  if (!r) return;
  clearTimeout(r.timer);
  r.players = r.players.filter(p => p.id !== sock.id);
  if (quickRoom === r) quickRoom = null;
  for (const p of r.players) {
    io.to(p.id).emit('opponentLeft');
    const o = io.sockets.sockets.get(p.id);
    if (o) { o.data.room = null; o.leave(c); }
  }
  rooms.delete(c);
}

io.on('connection', sock => {
  const nm = n => String(n || '플레이어').trim().slice(0, 12) || '플레이어';
  const sk = v => { const t = String(v || '').replace(/[^a-z0-9]/g, '').slice(0, 16); sock.data.skin = t || 'classic'; };  // 주사위 스킨(외형만)
  const ctx = () => {
    const r = rooms.get(sock.data.room);
    if (!r) return null;
    const seat = r.players.findIndex(p => p.id === sock.id);
    return seat < 0 ? null : { r, seat };
  };

  sock.on('quick', ({ name, skin } = {}) => {
    sk(skin); leave(sock);
    if (quickRoom && quickRoom.players.length === 1) join(sock, quickRoom, nm(name));
    else { quickRoom = makeRoom(true); join(sock, quickRoom, nm(name)); }
  });
  sock.on('create', ({ name, skin } = {}) => { sk(skin); leave(sock); join(sock, makeRoom(false), nm(name)); });
  sock.on('join', ({ code, name, skin } = {}) => {
    sk(skin);
    const r = rooms.get(String(code || '').trim().toUpperCase());
    if (!r || r.players.length >= 2) return sock.emit('err', '방을 찾을 수 없거나 이미 가득 찼어요');
    leave(sock);
    join(sock, r, nm(name));
  });
  sock.on('leave', () => leave(sock));

  // 굴리는 사람이 보내는 실시간 주사위 궤적 → 상대에게 그대로 중계
  sock.on('roll:stream', d => {
    const c = ctx();
    if (!c || c.r.phase !== 'playing' || c.r.turn !== c.seat) return;
    sock.to(c.r.code).volatile.emit('roll:stream', d);
  });

  sock.on('card:use', ({ id } = {}) => {
    const c = ctx();
    if (!c) return;
    const { r, seat } = c;
    if (r.phase !== 'playing' || r.turn !== seat) return;
    const res = Rules.useCard(r.m, seat, String(id || ''), Math.random);
    if (!res.ok) return sock.emit('err', res.msg);
    io.to(r.code).emit('card', { seat, id, steps: res.steps, picks: res.picks, values: r.m.round.vals, silenced: r.m.round.silenced, d4: r.m.round.d4, extra: r.m.round.extra, ...pub(r.m) });
  });

  sock.on('roll:end', d => {
    const c = ctx();
    if (!c) return;
    const { r, seat } = c;
    if (r.phase !== 'playing' || r.turn !== seat || r.m.round.vals[seat]) return;
    const need = 2 + (r.m.round.extra[seat] || 0);  // 추가 주사위 카드 반영
    const raw = (Array.isArray(d && d.values) ? d.values : []).slice(0, need).map(v => Math.max(1, Math.min(6, v | 0)));
    if (raw.length < 2) return;
    const res = Rules.rollEnd(r.m, seat, raw, Math.random);
    sock.to(r.code).emit('roll:end', { seat, raw, poses: Array.isArray(d.poses) ? d.poses.slice(0, 7 * 6) : null });
    io.to(r.code).emit('roll:result', { seat, steps: res.steps, values: res.values });

    const other = 1 - seat;
    if (!r.m.round.vals[other]) { r.turn = other; io.to(r.code).emit('turn', { turn: other }); return; }

    const out = Rules.resolve(r.m, Math.random);
    r.turn = -1;
    io.to(r.code).emit('round', out);
    if (out.over) { r.phase = 'over'; return; }
    r.timer = setTimeout(() => {
      if (!rooms.has(r.code)) return;
      r.round++; r.first = 1 - r.first; r.turn = r.first; r.m.round = Rules.newRound();
      io.to(r.code).emit('newRound', { round: r.round, turn: r.turn });
    }, 2600);
  });

  sock.on('rematch', () => {
    const c = ctx();
    if (!c || c.r.phase !== 'over') return;
    c.r.rematch.add(c.seat);
    if (c.r.rematch.size === 2) startMatch(c.r);
    else sock.to(c.r.code).emit('rematchAsk');
  });

  sock.on('disconnect', () => leave(sock));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Dice Duel server on :${PORT} · rules ${Rules.VERSION} · cards ${Rules.CARDS.length}`));
