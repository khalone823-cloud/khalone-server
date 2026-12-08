// 옥상 질주: 조사병단 PVP — 의존성 없는 WebSocket 게임 서버 (Render 배포용)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 24;
const TICK_MS = 50;              // 20Hz 스냅샷
const HIT_RANGE = 7.5;           // 서버 기준 허용 거리 (지연 여유 포함)
const HIT_COOLDOWN = 280;        // ms
const RESPAWN_MS = 3000;
const SPAWN_SHIELD = 2000;       // 부활 직후 무적 ms
const IDLE_TIMEOUT = 20000;

const INDEX = path.join(__dirname, 'public', 'index.html');

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok'); return; }
  if (url === '/' || url === '/index.html') {
    fs.readFile(INDEX, (err, data) => {
      if (err) { res.writeHead(500); res.end('index.html not found'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(data);
    });
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found');
});

/* ---------- 최소 WebSocket 구현 (RFC 6455, 텍스트 프레임) ---------- */
const clients = new Map();
let nextId = 1;

server.on('upgrade', (req, sock, head) => {
  if ((req.url || '').split('?')[0] !== '/ws') { sock.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key) { sock.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  sock.setNoDelay(true);
  const c = {
    id: nextId++, sock, buf: Buffer.alloc(0), joined: false, name: '',
    p: [0, 0, 0], v: [0, 0, 0], y: 0, pi: 0, f: 0, g: 0,
    hp: 100, dead: false, deadAt: 0, shield: 0, kills: 0, deaths: 0, lastHit: 0, last: Date.now()
  };
  clients.set(c.id, c);
  if (head && head.length) { c.buf = Buffer.from(head); parse(c); }
  sock.on('data', d => { c.buf = Buffer.concat([c.buf, d]); c.last = Date.now(); parse(c); });
  sock.on('close', () => drop(c));
  sock.on('error', () => drop(c));
});

function parse(c) {
  for (;;) {
    const b = c.buf;
    if (b.length < 2) return;
    const op = b[0] & 15, masked = (b[1] & 128) !== 0;
    let len = b[1] & 127, off = 2;
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
    if (len > 65536) { drop(c); return; }
    const mlen = masked ? 4 : 0;
    if (b.length < off + mlen + len) return;
    let payload = Buffer.from(b.subarray(off + mlen, off + mlen + len));
    if (masked) { const m = b.subarray(off, off + 4); for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3]; }
    c.buf = b.subarray(off + mlen + len);
    if (op === 8) { drop(c); return; }
    if (op === 9) { frame(c, payload, 10); continue; }
    if (op === 10) continue;
    if (op === 1) {
      let msg; try { msg = JSON.parse(payload.toString('utf8')); } catch (e) { continue; }
      if (msg && typeof msg === 'object') onMsg(c, msg);
    }
  }
}

function frame(c, data, op = 1) {
  if (!c.sock || c.sock.destroyed) return;
  const p = Buffer.isBuffer(data) ? data : Buffer.from(data);
  let h;
  if (p.length < 126) h = Buffer.from([128 | op, p.length]);
  else if (p.length < 65536) { h = Buffer.alloc(4); h[0] = 128 | op; h[1] = 126; h.writeUInt16BE(p.length, 2); }
  else { h = Buffer.alloc(10); h[0] = 128 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(p.length), 2); }
  c.sock.write(Buffer.concat([h, p]));
}
const send = (c, o) => frame(c, JSON.stringify(o));
function bcast(o, except) { const s = JSON.stringify(o); for (const c of clients.values()) if (c.joined && c !== except) frame(c, s); }

function drop(c) {
  if (!clients.has(c.id)) return;
  clients.delete(c.id);
  try { c.sock.destroy(); } catch (e) {}
  if (c.joined) { bcast({ t: 'leave', id: c.id, name: c.name }); board(); }
}

/* ---------- 게임 로직 ---------- */
const num = (x, lo, hi) => (typeof x === 'number' && isFinite(x)) ? Math.max(lo, Math.min(hi, x)) : 0;
const vec = (a, lim) => Array.isArray(a) && a.length === 3 ? a.map(x => num(x, -lim, lim)) : null;
const r2 = x => Math.round(x * 100) / 100;
const joinedCount = () => { let n = 0; for (const c of clients.values()) if (c.joined) n++; return n; };

function board() {
  const list = [...clients.values()].filter(c => c.joined)
    .map(c => ({ id: c.id, n: c.name, k: c.kills, d: c.deaths }))
    .sort((a, b) => b.k - a.k || a.d - b.d);
  bcast({ t: 'board', list });
}

function onMsg(c, m) {
  const now = Date.now();
  if (m.t === 'join') {
    if (c.joined) return;
    if (joinedCount() >= MAX_PLAYERS) { send(c, { t: 'full' }); return; }
    c.name = String(m.name || '').replace(/[<>&"'\n\r\t]/g, '').trim().slice(0, 12) || ('병사' + c.id);
    c.joined = true; c.hp = 100; c.dead = false; c.shield = now + SPAWN_SHIELD;
    const p = vec(m.p, 5000); if (p) c.p = p;
    send(c, { t: 'welcome', id: c.id, name: c.name, players: [...clients.values()].filter(o => o.joined && o !== c).map(o => ({ id: o.id, name: o.name, hp: o.hp, dead: o.dead })) });
    bcast({ t: 'join', id: c.id, name: c.name }, c);
    board();
    return;
  }
  if (!c.joined) return;
  if (m.t === 's') {
    const p = vec(m.p, 5000), v = vec(m.v, 80);
    if (p && !c.dead) c.p = p;
    if (v) c.v = v;
    c.y = num(m.y, -1e4, 1e4); c.pi = num(m.pi, -3.2, 3.2); c.f = num(m.f, 0, 1 << 20) | 0;
    c.g = vec(m.g, 5000) || 0;
    return;
  }
  if (m.t === 'hit') {
    const t = clients.get(m.id | 0);
    if (!t || !t.joined || t === c || c.dead || t.dead) return;
    if (now - c.lastHit < HIT_COOLDOWN || now < t.shield) return;
    const dx = t.p[0] - c.p[0], dy = t.p[1] - c.p[1], dz = t.p[2] - c.p[2], dist = Math.hypot(dx, dy, dz);
    if (dist > HIT_RANGE) return;
    c.lastHit = now;
    const sp = Math.min(34, Math.hypot(c.v[0], c.v[1], c.v[2]));
    const dmg = Math.max(12, Math.min(100, Math.round(12 + sp * 2.6)));
    t.hp = Math.max(0, t.hp - dmg);
    const L = dist || 1;
    bcast({ t: 'hit', from: c.id, to: t.id, dmg, hp: t.hp, dir: [r2(dx / L), r2(dy / L), r2(dz / L)] });
    if (t.hp <= 0) {
      t.dead = true; t.deadAt = now; t.deaths++; c.kills++;
      bcast({ t: 'kill', from: c.id, to: t.id, fn: c.name, tn: t.name, dmg });
      board();
    }
    return;
  }
  if (m.t === 'respawn') {
    if (!c.dead || now - c.deadAt < RESPAWN_MS - 200) return;
    const p = vec(m.p, 5000); if (p) c.p = p;
    c.dead = false; c.hp = 100; c.shield = now + SPAWN_SHIELD;
    bcast({ t: 'alive', id: c.id, p: c.p.map(r2) });
    return;
  }
  if (m.t === 'ping') { send(c, { t: 'pong', ts: m.ts }); return; }
}

// 프록시가 조용한 연결을 끊지 않도록 주기적으로 ping
setInterval(() => { for (const c of clients.values()) frame(c, Buffer.alloc(0), 9); }, 15000);

setInterval(() => {
  const now = Date.now();
  for (const c of clients.values()) if (now - c.last > IDLE_TIMEOUT) drop(c);
  const ps = [];
  for (const c of clients.values()) if (c.joined) ps.push({
    id: c.id, p: c.p.map(r2), v: c.v.map(r2), y: r2(c.y), pi: r2(c.pi), f: c.f,
    g: c.g ? c.g.map(r2) : 0, hp: c.hp, d: c.dead ? 1 : 0, s: now < c.shield ? 1 : 0
  });
  if (ps.length) bcast({ t: 'snap', ps });
}, TICK_MS);

server.listen(PORT, () => console.log('옥상 질주 서버 실행 중: http://localhost:' + PORT));
