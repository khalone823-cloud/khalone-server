// 주사위 결투 (Dice Duel) — Render용 멀티플레이 서버
const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const Rules = require('./public/rules.js');
const fs = require('fs');
const crypto = require('crypto');
// 점수 서명용 비밀키: Render 환경변수 RANK_SECRET에 넣어두면 서버가 재시작돼도 기존 점수가 그대로 인정돼요
const SECRET = process.env.RANK_SECRET || 'dice-duel-change-this-secret';
if (!process.env.RANK_SECRET) console.warn('⚠ RANK_SECRET 환경변수가 없어 기본 키를 씁니다. Render에서 꼭 설정하세요.');
const signOf = (pid, q) => crypto.createHmac('sha256', SECRET).update([pid, q.score, q.wins, q.losses, q.n || 0].join('|')).digest('hex');
// 브라우저가 보관할 서명된 기록
const tokenOf = (pid, q) => ({ score: q.score, wins: q.wins, losses: q.losses, n: q.n || 0, sig: signOf(pid, q) });
function verifyToken(pid, t) {
  if (!t || typeof t !== 'object') return null;
  const q = { score: Math.max(0, t.score | 0), wins: Math.max(0, t.wins | 0), losses: Math.max(0, t.losses | 0), n: Math.max(0, t.n | 0) };
  const sig = String(t.sig || '');
  const good = signOf(pid, q);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  return q;
}

// ───── 랭킹 저장소 (온라인 대전 점수: 승 +100, 패 −50, 최저 0점) ─────
// Render 무료 서버는 재배포/재시작 시 디스크가 초기화될 수 있어요. 유지하려면 Render Disk를 붙이고 RANK_FILE을 그 경로로 지정하세요.
const RANK_FILE = process.env.RANK_FILE || path.join(__dirname, 'data', 'ranking.json');
let ranks = {};
try { ranks = JSON.parse(fs.readFileSync(RANK_FILE, 'utf8')); } catch (e) { ranks = {}; }
let saveT = null;
function saveRanks() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { fs.mkdirSync(path.dirname(RANK_FILE), { recursive: true }); fs.writeFileSync(RANK_FILE, JSON.stringify(ranks)); } catch (e) { console.warn('랭킹 저장 실패', e.message); } }, 500);
}
const WIN_PTS = 100, LOSE_PTS = -50;
function profile(pid) {
  const p = ranks[pid]; if (!p) return null;
  const sorted = Object.values(ranks).sort((a, b) => b.score - a.score);
  return { name: p.name, score: p.score, wins: p.wins, losses: p.losses, rank: sorted.findIndex(x => x === p) + 1, total: sorted.length, token: tokenOf(pid, p) };
}
function topList(n = 50) { return Object.values(ranks).sort((a, b) => b.score - a.score || b.wins - a.wins).slice(0, n).map(p => ({ name: p.name, score: p.score, wins: p.wins, losses: p.losses })); }

const app = express();
// 배포 후 예전 파일이 브라우저에 남지 않도록 항상 새로 확인
app.use(express.static(path.join(__dirname, 'public'), { setHeaders: res => res.setHeader('Cache-Control', 'no-cache') }));
app.get('/version', (_q, r) => r.json({ rules: Rules.VERSION, cards: Rules.CARDS.length }));
app.get('/ranking', (_q, r) => r.json(topList(100)));
app.get('/health', (_q, r) => r.send('ok'));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const TARGET = { 2: 10, 3: 8, 4: 7, 5: 6, 6: 6, 7: 5, 8: 5 };   // 인원이 많을수록 선승 수를 줄여 판 길이를 맞춤
const rooms = new Map();
const quickRooms = {};
const sizeOf = v => { const n = Math.round(Number(v)); return n >= 2 && n <= 8 ? n : 2; };   // 2~8명

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c;
  do { c = Array.from({ length: 4 }, () => A[(Math.random() * A.length) | 0]).join(''); } while (rooms.has(c));
  return c;
}
function makeRoom(quick, size = 2) {
  const r = { code: newCode(), size, players: [], m: null, round: 1, first: 0, turn: 0, phase: 'waiting', quick, rematch: new Set(), timer: null, autoT: null };
  rooms.set(r.code, r);
  return r;
}
const pub = m => ({ scores: m.scores, cards: m.cards, stars: m.stars, earned: m.earned });
function startMatch(r) {
  clearTimeout(r.timer);
  r.m = Rules.newMatch(TARGET[r.size], Math.random, r.size);
  r.rated = false; r.round = 1; r.first = Math.floor(Math.random() * r.size); r.turn = r.first; r.phase = 'playing'; r.rematch.clear();
  r.players.forEach(p => { p.rated = false; });
  r.players.forEach((p, i) => io.to(p.id).emit('start', {
    seat: i, n: r.size, names: r.players.map(q => q.name), skins: r.players.map(q => q.skin), round: r.round, turn: r.turn, target: TARGET[r.size], code: r.code, ...pub(r.m),
  }));
}
// 다음에 굴릴 사람 (아직 안 굴린 사람을 순서대로), 없으면 -1
function nextSeat(r) {
  for (let k = 1; k <= r.size; k++) { const s = (r.turn + k) % r.size; if (!r.m.round.vals[s]) return s; }
  return -1;
}
function setTurn(r, t) {
  r.turn = t; io.to(r.code).emit('turn', { turn: t });
  const p = r.players[t];
  if (p && p.gone) { clearTimeout(r.autoT); r.autoT = setTimeout(() => autoRoll(r, t), 900); }   // 나간 자리는 서버가 대신 굴림
}
function autoRoll(r, seat) {
  if (!rooms.has(r.code) || r.phase !== 'playing' || r.turn !== seat || r.m.round.vals[seat]) return;
  const raw = Array.from({ length: 2 + (r.m.round.extra[seat] || 0) }, () => 1 + Math.floor(Math.random() * 6));
  finishRoll(r, seat, raw, null);
}
function finishRoll(r, seat, raw, poses, sock) {
  const res = Rules.rollEnd(r.m, seat, raw, Math.random);
  (sock ? sock.to(r.code) : io.to(r.code)).emit('roll:end', { seat, raw, poses });
  io.to(r.code).emit('roll:result', { seat, steps: res.steps, values: res.values });
  const nx = nextSeat(r);
  if (nx >= 0) return setTurn(r, nx);
  const out = Rules.resolve(r.m, Math.random);
  r.turn = -1;
  io.to(r.code).emit('round', out);
  if (out.over) { r.phase = 'over'; rateMatch(r, out.winner); return; }
  r.timer = setTimeout(() => {
    if (!rooms.has(r.code)) return;
    r.round++; r.first = (r.first + 1) % r.size; r.m.round = Rules.newRound(r.size);
    r.turn = r.first; io.to(r.code).emit('newRound', { round: r.round, turn: r.turn });
    if (r.players[r.turn] && r.players[r.turn].gone) setTurn(r, r.turn);
  }, r.size > 2 ? 3000 : 2600);
}
const waitInfo = r => ({ code: r.code, quick: r.quick, size: r.size, names: r.players.map(p => p.name) });
function join(sock, r, name) {
  r.players.push({ id: sock.id, name, skin: sock.data.skin || 'classic', pid: sock.data.pid || null });
  sock.data.room = r.code;
  sock.join(r.code);
  if (r.players.length === r.size) { if (quickRooms[r.size] === r) quickRooms[r.size] = null; startMatch(r); }
  else io.to(r.code).emit('waiting', waitInfo(r));
}
// 경기 결과를 랭킹에 반영하고 두 사람에게 알려줌
function rateMatch(r, w) {
  if (r.rated) return; r.rated = true;
  const res = r.players.map((p, i) => {
    const delta = i === w ? WIN_PTS : LOSE_PTS;
    if (p.rated || !p.pid || !ranks[p.pid]) return { delta: 0 };
    p.rated = true;
    const q = ranks[p.pid], before = q.score;
    q.score = Math.max(0, q.score + delta); if (i === w) q.wins++; else q.losses++; q.n = (q.n || 0) + 1; q.updated = Date.now();
    return { delta: q.score - before, score: q.score };
  });
  saveRanks();
  r.players.forEach((p, i) => { if (!p.gone) io.to(p.id).emit('rated', { win: i === w, winner: w, delta: res[i].delta, profile: p.pid ? profile(p.pid) : null }); });
}
// 한 사람만 패배 처리 (4인전에서 도중에 나간 경우)
function rateOne(p) {
  if (p.rated || !p.pid || !ranks[p.pid]) return; p.rated = true;
  const q = ranks[p.pid]; q.score = Math.max(0, q.score + LOSE_PTS); q.losses++; q.n = (q.n || 0) + 1; q.updated = Date.now(); saveRanks();
}
function leave(sock) {
  const c = sock.data.room;
  if (!c) return;
  sock.data.room = null;
  sock.leave(c);
  const r = rooms.get(c);
  if (!r) return;
  const ls = r.players.findIndex(p => p.id === sock.id);
  // 4인전: 대기 중이면 자리만 빼고, 경기 중이면 그 자리는 서버가 대신 굴리며 계속 진행
  if (r.size > 2 && ls >= 0) {
    if (r.phase === 'waiting') {
      r.players.splice(ls, 1);
      if (!r.players.length) { rooms.delete(c); if (quickRooms[r.size] === r) quickRooms[r.size] = null; }
      else io.to(r.code).emit('waiting', waitInfo(r));
      return;
    }
    const p = r.players[ls]; p.gone = true;
    const alive = r.players.filter(q => !q.gone);
    if (r.phase === 'playing') {
      rateOne(p);
      io.to(r.code).emit('playerLeft', { seat: ls, name: p.name });
      if (alive.length === 1) { const w = r.players.indexOf(alive[0]); r.phase = 'over'; clearTimeout(r.timer); clearTimeout(r.autoT); rateMatch(r, w); }
      else { if (r.turn === ls) setTurn(r, ls); return; }
    }
    if (alive.length) { for (const q of alive) io.to(q.id).emit('playerLeft', { seat: ls, name: p.name, end: true }); return; }
    clearTimeout(r.timer); clearTimeout(r.autoT); rooms.delete(c); return;
  }
  clearTimeout(r.timer);
  if (r.phase === 'playing' && r.players.length === 2) { if (ls >= 0) rateMatch(r, 1 - ls); }  // 도중에 나가면 패배
  r.players = r.players.filter(p => p.id !== sock.id);
  if (quickRooms[r.size] === r) quickRooms[r.size] = null;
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

  sock.on('hello', ({ pid, name, token } = {}) => {
    pid = String(pid || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 32); if (pid.length < 8) return;
    sock.data.pid = pid;
    // 브라우저가 보관한 서명된 점수로 복원 (서버 재시작 후에도 랭킹이 다시 채워짐). 서명이 틀리면 무시
    const saved = verifyToken(pid, token);
    if (!ranks[pid]) ranks[pid] = { name: nm(name), score: 0, wins: 0, losses: 0, n: 0, updated: Date.now() };
    const q = ranks[pid]; q.name = nm(name);
    if (saved && saved.n > (q.n || 0)) Object.assign(q, saved, { updated: Date.now() });
    saveRanks(); sock.emit('profile', profile(pid));
  });
  sock.on('ranking', () => sock.emit('ranking', { top: topList(50), me: sock.data.pid ? profile(sock.data.pid) : null }));
  // 게임 중 채팅 (같은 방에만 전달, 도배 방지)
  sock.on('chat', ({ text } = {}) => {
    const c = ctx(); if (!c) return;
    const now = Date.now(); if (now - (sock.data.lastChat || 0) < 700) return; sock.data.lastChat = now;
    const t = String(text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80); if (!t) return;
    io.to(c.r.code).emit('chat', { seat: c.seat, name: c.r.players[c.seat].name, text: t });
  });
  sock.on('quick', ({ name, skin, size } = {}) => {
    sk(skin); leave(sock); size = sizeOf(size);
    const q = quickRooms[size];
    if (q && rooms.has(q.code) && q.phase === 'waiting' && q.players.length < size) join(sock, q, nm(name));
    else { quickRooms[size] = makeRoom(true, size); join(sock, quickRooms[size], nm(name)); }
  });
  sock.on('create', ({ name, skin, size } = {}) => { sk(skin); leave(sock); join(sock, makeRoom(false, sizeOf(size)), nm(name)); });
  sock.on('join', ({ code, name, skin } = {}) => {
    sk(skin);
    const r = rooms.get(String(code || '').trim().toUpperCase());
    if (!r || r.phase !== 'waiting' || r.players.length >= r.size) return sock.emit('err', '방을 찾을 수 없거나 이미 가득 찼어요');
    leave(sock);
    join(sock, r, nm(name));
  });
  sock.on('leave', () => leave(sock));

  // 굴리는 사람이 보내는 실시간 주사위 궤적 → 상대에게 그대로 중계
  sock.on('roll:stream', d => {
    const c = ctx();
    if (!c || c.r.phase !== 'playing' || c.r.turn !== c.seat) return;
    if (!d || typeof d !== 'object') return;
    sock.to(c.r.code).volatile.emit('roll:stream', { t: d.t, p: d.p, s: d.s, seat: c.seat });
  });

  sock.on('card:use', ({ id, target } = {}) => {
    const c = ctx();
    if (!c) return;
    const { r, seat } = c;
    if (r.phase !== 'playing' || r.turn !== seat) return;
    const res = Rules.useCard(r.m, seat, String(id || ''), Math.random, Number.isInteger(target) ? target : undefined);
    if (!res.ok) return sock.emit('err', res.msg);
    io.to(r.code).emit('card', { seat, id, target: res.target, steps: res.steps, picks: res.picks, values: r.m.round.vals, silenced: r.m.round.silenced, d4: r.m.round.d4, extra: r.m.round.extra, ...pub(r.m) });
  });

  sock.on('roll:end', d => {
    const c = ctx();
    if (!c) return;
    const { r, seat } = c;
    if (r.phase !== 'playing' || r.turn !== seat || r.m.round.vals[seat]) return;
    const need = 2 + (r.m.round.extra[seat] || 0);  // 추가 주사위 카드 반영
    const raw = (Array.isArray(d && d.values) ? d.values : []).slice(0, need).map(v => Math.max(1, Math.min(6, v | 0)));
    if (raw.length < 2) return;
    finishRoll(r, seat, raw, Array.isArray(d.poses) ? d.poses.slice(0, 7 * 6) : null, sock);
  });

  sock.on('rematch', () => {
    const c = ctx();
    if (!c || c.r.phase !== 'over') return;
    if (c.r.players.some(p => p.gone)) return sock.emit('err', '나간 사람이 있어 다시 하기를 할 수 없어요');
    c.r.rematch.add(c.seat);
    if (c.r.rematch.size === c.r.size) startMatch(c.r);
    else sock.to(c.r.code).emit('rematchAsk');
  });

  sock.on('disconnect', () => leave(sock));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Dice Duel server on :${PORT} · rules ${Rules.VERSION} · cards ${Rules.CARDS.length}`));
