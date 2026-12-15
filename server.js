// Tiny static file server for local play: `npm start`, then open http://localhost:8080
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createDuel, stepDuel, snapshot, packEvents } from './src/duel.js';
import { MAP_IDS } from './src/maps.js';
import { WEAPON_IDS } from './src/logic.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8080;
const PUBLIC = ['index.html', 'manifest.webmanifest', 'src', 'assets', 'icons', 'node_modules/three/build', 'node_modules/three/examples/jsm'];
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.glb': 'model/gltf-binary', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.normalize(path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath));
  // only the game's own files are public (never server code, settings or .git)
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  if (!PUBLIC.some(p => rel === p || rel.startsWith(p + '/'))) { res.writeHead(404).end('Not found'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('Not found'); return; }
    // no-cache: phones always get the newest version of the game files
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------- 1v1 online: rooms of two players, the server runs the match ----------
const TICK = 1 / 30;
const LAG = (+process.env.LAG_MS || 0) / 2; // testing only: fake network delay each way
const later = fn => (LAG ? setTimeout(fn, LAG) : fn());
const rooms = new Map();            // code -> room
let waiting = null;                 // room of someone waiting for Quick Match
const send = (ws, msg) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); };
function newCode() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(c));
  return c;
}
function makeRoom(ws, quick, map) {
  const room = { map: MAP_IDS.includes(map) ? map : null, code: newCode(), players: [ws], inputs: [{}, {}], state: null, timer: null, rematch: [false, false], quick };
  rooms.set(room.code, room);
  ws.room = room; ws.slot = 0;
  return room;
}
function startMatch(room) {
  const map = room.map || MAP_IDS[Math.floor(Math.random() * MAP_IDS.length)];
  room.state = createDuel(Date.now(), map);
  room.inputs = [{}, {}]; room.rematch = [false, false];
  room.players.forEach((ws, i) => send(ws, { t: 'start', you: i, code: room.code, map }));
  clearInterval(room.timer);
  room.timer = setInterval(() => {
    const events = stepDuel(room.state, room.inputs, TICK);
    const msg = JSON.stringify({ t: 'snap', s: snapshot(room.state), ev: packEvents(room.state, events), ack: room.inputs.map(i => i.q || 0) });
    for (const ws of room.players) later(() => { if (ws.readyState === 1) ws.send(msg); });
    if (room.state.status === 'over') { clearInterval(room.timer); room.timer = null; }
  }, TICK * 1000);
}
function leave(ws) {
  const room = ws.room;
  if (!room) return;
  ws.room = null;
  if (waiting === room) waiting = null;
  clearInterval(room.timer);
  room.players = room.players.filter(p => p !== ws);
  for (const other of room.players) { send(other, { t: 'left' }); other.room = null; }
  rooms.delete(room.code);
}
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', ws => {
  ws.on('message', raw => later(() => onMessage(ws, raw)));
  ws.on('close', () => leave(ws));
});
function onMessage(ws, raw) {
  {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'input' && ws.room) {
      ws.room.inputs[ws.slot] = {
        ix: Math.max(-1, Math.min(1, +m.ix || 0)), iz: Math.max(-1, Math.min(1, +m.iz || 0)),
        aim: Number.isFinite(m.aim) ? m.aim : null, fire: !!m.fire, od: !!m.od,
        q: Number.isInteger(m.q) ? m.q : 0,
        w: WEAPON_IDS.includes(m.w) ? m.w : null, ad: Number.isFinite(m.ad) ? Math.max(0, Math.min(60, m.ad)) : null,
      };
    } else if (m.t === 'quick') {
      leave(ws);
      if (waiting && waiting.players[0].readyState === 1) {
        const room = waiting; waiting = null;
        room.players.push(ws); ws.room = room; ws.slot = 1;
        startMatch(room);
      } else { waiting = makeRoom(ws, true); send(ws, { t: 'waiting', quick: true }); }
    } else if (m.t === 'create') {
      leave(ws);
      const room = makeRoom(ws, false, m.map);
      send(ws, { t: 'waiting', code: room.code });
    } else if (m.t === 'join') {
      const room = rooms.get(String(m.code || '').toUpperCase().trim());
      if (!room || room.players.length !== 1 || room.quick) { send(ws, { t: 'error', msg: 'No open room with that code.' }); return; }
      leave(ws);
      room.players.push(ws); ws.room = room; ws.slot = 1;
      startMatch(room);
    } else if (m.t === 'rematch' && ws.room && ws.room.players.length === 2) {
      ws.room.rematch[ws.slot] = true;
      for (const other of ws.room.players) if (other !== ws) send(other, { t: 'rematch' });
      if (ws.room.rematch.every(Boolean)) startMatch(ws.room);
    } else if (m.t === 'leave') leave(ws);
  }
}

server.listen(PORT, () => console.log(`Tank game running: http://localhost:${PORT}`));
