// Look of each map: ground painting, sky and light, cover models, border walls,
// scenery outside the arena, ground cover and weather. Everything is built in code.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAP_HALF } from './logic.js';

// small seeded random, so the same map always looks the same
function rng(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seedOf = (x, z) => (Math.round(x * 73) * 9973 + Math.round(z * 31) * 7919) | 0;
const pick = (R, list) => list[(R() * list.length) | 0];

// ---------- sky, light and colors ----------
export const LOOKS = {
  base:   { sky: 0xb7c7d3, fog: [55, 115], hemi: [0xe8f2ff, 0x40444a, 1.3], sun: [0xfff0dc, 2.8], exposure: 1.05, fade: 0x16191f },
  desert: { sky: 0xe8d2a6, fog: [50, 112], hemi: [0xfff1d8, 0x9a7448, 1.2], sun: [0xffdcaa, 3.4], exposure: 1.0, fade: 0x4a3622,
            outer: ['#c9a675', ['#b8935f', '#d6b688', '#c19c6a', '#ab875a']] },
  ice:    { sky: 0xc9dbe9, fog: [48, 110], hemi: [0xeaf4ff, 0x8090a6, 1.3], sun: [0xf0f6ff, 2.5], exposure: 0.92, fade: 0x2a3746,
            outer: ['#e4ebf2', ['#d5e0ea', '#f2f6f9', '#c9d6e3', '#e9eff5']] },
  jungle: { sky: 0x8fae8a, fog: [42, 100], hemi: [0xe2f5d2, 0x2a3a1c, 1.2], sun: [0xffeec2, 2.7], exposure: 1.06, fade: 0x111d0f,
            outer: ['#3f5826', ['#35501f', '#4a6630', '#2e451b', '#55702f']] },
};

// ---------- ground painting ----------
function canvas(S) { const c = document.createElement('canvas'); c.width = c.height = S; return { c, g: c.getContext('2d') }; }
function speck(g, S, n, colors, size, R) {
  for (let i = 0; i < n; i++) { g.fillStyle = pick(R, colors); g.fillRect(R() * S, R() * S, size, size); }
}
function blot(g, x, y, r, rgb, a) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
}
// smooth path through points, in world units
function worldPath(g, px, pts) {
  g.beginPath(); g.moveTo(px(pts[0][0]), px(pts[0][1]));
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, z] = pts[i], [nx, nz] = pts[i + 1];
    g.quadraticCurveTo(px(x), px(z), px((x + nx) / 2), px((z + nz) / 2));
  }
  const l = pts[pts.length - 1]; g.lineTo(px(l[0]), px(l[1]));
}
// tank tread tracks along a path
function tracks(g, px, U, pts, rgba, R) {
  const samples = [];
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < 40; k++) {
    const t = k / 40; samples.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t]);
  }
  g.fillStyle = rgba;
  for (let i = 1; i < samples.length; i++) {
    const [x0, z0] = samples[i - 1], [x1, z1] = samples[i];
    const a = Math.atan2(z1 - z0, x1 - x0), nx = -Math.sin(a), nz = Math.cos(a);
    for (const side of [-1.15, 1.15]) {
      g.save(); g.translate(px(x1 + nx * side), px(z1 + nz * side)); g.rotate(a);
      for (let k = 0; k < 3; k++) g.fillRect(-0.5 * U + k * 0.35 * U, -0.22 * U, 0.18 * U, 0.44 * U);
      g.restore();
    }
  }
}
function pads(g, px, U, alpha) {
  // player spawn pad
  g.strokeStyle = `rgba(53,208,255,${0.75 * alpha})`; g.lineWidth = 0.25 * U;
  g.beginPath(); g.arc(px(0), px(24), 3.2 * U, 0, Math.PI * 2); g.stroke();
  g.fillStyle = `rgba(53,208,255,${0.14 * alpha})`; g.fill();
  // enemy staging zone, painted lightly
  g.save();
  g.beginPath(); g.rect(px(-24), px(-27), 48 * U, 9 * U); g.clip();
  g.strokeStyle = `rgba(200,50,40,${0.22 * alpha})`; g.lineWidth = 0.35 * U;
  for (let x = -40; x < 40; x += 2) { g.beginPath(); g.moveTo(px(x), px(-27)); g.lineTo(px(x + 9), px(-18)); g.stroke(); }
  g.restore();
  g.strokeStyle = `rgba(200,50,40,${0.45 * alpha})`; g.lineWidth = 0.2 * U; g.strokeRect(px(-24), px(-27), 48 * U, 9 * U);
}
function edgeShade(g, S, U, rgb, a) {
  for (const [x, y, w, h, x1, y1] of [[0, 0, S, 2 * U, 0, 2 * U], [0, S - 2 * U, S, 2 * U, 0, S - 2 * U], [0, 0, 2 * U, S, 2 * U, 0], [S - 2 * U, 0, 2 * U, S, S - 2 * U, 0]]) {
    const gr = g.createLinearGradient(x === S - 2 * U ? S : x, y === S - 2 * U ? S : y, x1, y1);
    gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(x, y, w, h);
  }
}

function desertGround(S, N) {
  const { c, g } = canvas(S), U = S / (2 * MAP_HALF), px = v => (v + MAP_HALF) * U, R = rng(11);
  g.fillStyle = '#d6b487'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 170; i++) blot(g, R() * S, R() * S, (3 + R() * 12) * U, pick(R, ['196,156,106', '232,204,160', '186,144,96', '222,188,140']), 0.38);
  // packed sand road
  g.lineCap = g.lineJoin = 'round';
  worldPath(g, px, [[0, 31], [1, 20], [-1, 8], [0, -4], [2, -18], [0, -31]]);
  g.strokeStyle = 'rgba(176,136,90,.28)'; g.lineWidth = 7 * U; g.stroke();
  // wind ripples
  g.lineWidth = Math.max(1.2, S / 1100);
  for (let y = 0; y < S; y += S / 160) {
    const ph = R() * 6, ph2 = R() * 6, amp = (3 + R() * 4) * S / 2048;
    let x = -20;
    while (x < S) {
      const len = (60 + R() * 220) * S / 2048, gapLen = (10 + R() * 60) * S / 2048;
      for (const [col, dy] of [['rgba(140,100,58,.2)', 0], ['rgba(255,236,200,.25)', 2]]) {
        g.strokeStyle = col; g.beginPath();
        for (let t = x; t < x + len; t += 6) {
          const yy = y + dy + Math.sin(t * 0.018 + ph) * amp + Math.sin(t * 0.004 + ph2) * amp * 2.5;
          t === x ? g.moveTo(t, yy) : g.lineTo(t, yy);
        }
        g.stroke();
      }
      x += len + gapLen;
    }
  }
  speck(g, S, 70000 * N, ['#c4a273', '#e6cba0', '#b48f65', '#dcbf96'], 2, R);
  // pebbles
  for (let i = 0; i < 700 * N + 200; i++) {
    const x = R() * S, y = R() * S, r = (0.05 + R() * 0.12) * U;
    g.fillStyle = pick(R, ['#8d6c48', '#9b7a52', '#7a5d3e', '#a88a62']);
    g.beginPath(); g.ellipse(x, y, r, r * 0.7, R() * 3, 0, 7); g.fill();
    g.fillStyle = 'rgba(255,240,210,.35)'; g.beginPath(); g.ellipse(x - r * 0.3, y - r * 0.3, r * 0.4, r * 0.3, 0, 0, 7); g.fill();
  }
  tracks(g, px, U, [[-29, 22], [-14, 18], [-4, 9], [8, 2], [22, -10], [29, -20]], 'rgba(130,96,60,.22)', R);
  tracks(g, px, U, [[29, 26], [16, 21], [6, 14], [-8, 6], [-20, -12], [-29, -16]], 'rgba(130,96,60,.18)', R);
  edgeShade(g, S, U, '120,88,52', 0.45);
  pads(g, px, U, 0.8);
  return { c };
}

function iceGround(S, N) {
  const { c, g } = canvas(S), U = S / (2 * MAP_HALF), px = v => (v + MAP_HALF) * U, R = rng(23);
  const rough = canvas(S);
  rough.g.fillStyle = 'rgb(205,205,205)'; rough.g.fillRect(0, 0, S, S);
  g.fillStyle = '#e7eef5'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 160; i++) blot(g, R() * S, R() * S, (3 + R() * 12) * U, pick(R, ['206,220,235', '248,250,252', '192,208,226', '236,242,248']), 0.42);
  // frozen lakes
  const lake = (cx, cz, rad, seed) => {
    const L = rng(seed); const pts = [];
    const p1 = L() * 6, p2 = L() * 6;
    for (let a = 0; a < Math.PI * 2; a += 0.08) {
      const r = rad * (1 + Math.sin(3 * a + p1) * 0.18 + Math.sin(5 * a + p2) * 0.1);
      pts.push([px(cx + Math.cos(a) * r), px(cz + Math.sin(a) * r * 0.8)]);
    }
    const shape = gg => { gg.beginPath(); pts.forEach(([x, y], i) => (i ? gg.lineTo(x, y) : gg.moveTo(x, y))); gg.closePath(); };
    // snow drift rim
    g.save(); shape(g); g.shadowColor = 'rgba(255,255,255,1)'; g.shadowBlur = 0.8 * U; g.lineWidth = 0.9 * U; g.strokeStyle = '#f6f9fc'; g.stroke(); g.restore();
    g.save(); shape(g); g.clip();
    const gr = g.createRadialGradient(px(cx), px(cz), 0, px(cx), px(cz), rad * U);
    gr.addColorStop(0, '#7fb2d0'); gr.addColorStop(0.7, '#98c5de'); gr.addColorStop(1, '#bfe0f0');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 30; i++) blot(g, px(cx + (L() - .5) * rad * 1.6), px(cz + (L() - .5) * rad * 1.3), (1 + L() * 4) * U, pick(L, ['90,150,190', '200,230,245', '110,165,200']), 0.4);
    // cracks
    g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = Math.max(1, S / 1400);
    for (let i = 0; i < 26; i++) {
      let x = px(cx + (L() - .5) * rad * 1.5), y = px(cz + (L() - .5) * rad * 1.2);
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 7; k++) { x += (L() - .5) * 2.4 * U; y += (L() - .5) * 2.4 * U; g.lineTo(x, y); }
      g.stroke();
    }
    speck(g, S, 6000 * N, ['rgba(255,255,255,.6)', 'rgba(220,240,250,.5)'], 2, L);
    g.restore();
    rough.g.save(); shape(rough.g); rough.g.fillStyle = 'rgb(28,28,28)'; rough.g.fill(); rough.g.restore();
  };
  lake(-1, -1, 12, 5); lake(-19, 17, 5, 9); lake(20, -15, 4.5, 13);
  speck(g, S, 60000 * N, ['#ffffff', '#dfe9f3', '#cad9e8', '#f4f8fb'], 2, R);
  tracks(g, px, U, [[-29, 24], [-12, 20], [0, 14], [6, 2], [18, -4], [29, -12]], 'rgba(120,145,170,.38)', R);
  tracks(g, px, U, [[29, 25], [12, 22], [-4, 10], [-14, -2], [-22, -16], [-29, -20]], 'rgba(120,145,170,.3)', R);
  edgeShade(g, S, U, '120,140,165', 0.4);
  pads(g, px, U, 0.9);
  return { c, rough: rough.c };
}

function jungleGround(S, N) {
  const { c, g } = canvas(S), U = S / (2 * MAP_HALF), px = v => (v + MAP_HALF) * U, R = rng(37);
  const rough = canvas(S);
  rough.g.fillStyle = 'rgb(240,240,240)'; rough.g.fillRect(0, 0, S, S);
  g.fillStyle = '#4b672c'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 180; i++) blot(g, R() * S, R() * S, (2 + R() * 10) * U, pick(R, ['95,124,52', '58,84,34', '108,132,62', '72,98,38', '50,70,30']), 0.45);
  // grass blades
  g.lineWidth = Math.max(1, S / 1700);
  const blades = ['#5d7d34', '#3e5a24', '#6c8a3c', '#4a6628', '#7b9547', '#355020'];
  for (let i = 0; i < 90000 * N + 15000; i++) {
    const x = R() * S, y = R() * S, l = (2 + R() * 5) * S / 2048, a = -Math.PI / 2 + (R() - .5) * 1.2;
    g.strokeStyle = pick(R, blades); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  // dirt paths: paint a dirt layer, then keep it only where the paths are
  const dirt = canvas(S), mask = canvas(S);
  dirt.g.fillStyle = '#6f5236'; dirt.g.fillRect(0, 0, S, S);
  for (let i = 0; i < 120; i++) blot(dirt.g, R() * S, R() * S, (1 + R() * 5) * U, pick(R, ['90,66,42', '128,98,64', '100,76,48']), 0.5);
  speck(dirt.g, S, 50000 * N, ['#5c432b', '#86684a', '#7a5c3c', '#4e3a26'], 2, R);
  const paths = [[[0, 31], [1, 19], [-2, 8], [0, 0], [2, -9], [-1, -20], [0, -31]], [[-31, 11], [-14, 9], [-2, 5], [12, -1], [22, 1], [31, -2]]];
  mask.g.lineCap = mask.g.lineJoin = 'round';
  mask.g.filter = `blur(${0.5 * U}px)`;
  for (const p of paths) { worldPath(mask.g, px, p); mask.g.strokeStyle = '#fff'; mask.g.lineWidth = 4.6 * U; mask.g.stroke(); }
  mask.g.filter = 'none';
  dirt.g.globalCompositeOperation = 'destination-in'; dirt.g.drawImage(mask.c, 0, 0);
  g.drawImage(dirt.c, 0, 0);
  // mud puddles on the paths (shiny)
  const puddles = [[0.5, 15], [-1.5, 6], [6, 2], [-9, 8], [1, -15], [18, 0]];
  for (const [x, z] of puddles) {
    const r = (1 + R() * 1.2) * U;
    blot(g, px(x), px(z), r * 1.4, '60,44,28', 0.7);
    g.fillStyle = 'rgba(48,36,24,.85)'; g.beginPath(); g.ellipse(px(x), px(z), r, r * 0.65, R() * 3, 0, 7); g.fill();
    rough.g.fillStyle = 'rgb(40,40,40)'; rough.g.beginPath(); rough.g.ellipse(px(x), px(z), r, r * 0.65, 0, 0, 7); rough.g.fill();
  }
  // fallen leaves and little flowers
  speck(g, S, 9000 * N + 2000, ['#a0622a', '#c48a3a', '#7d4a22', '#d4b04a'], 3, R);
  speck(g, S, 1200 * N + 300, ['#e04a5a', '#f2d24a', '#ffffff', '#c86ad8'], 3, R);
  tracks(g, px, U, [[-29, 22], [-14, 18], [-6, 9], [6, 0], [16, -12], [29, -24]], 'rgba(40,30,18,.25)', R);
  edgeShade(g, S, U, '20,30,14', 0.55);
  pads(g, px, U, 0.8);
  return { c, rough: rough.c };
}

const GROUNDS = { desert: desertGround, ice: iceGround, jungle: jungleGround };
export function groundTextures(id, S, N, anisotropy) {
  const out = GROUNDS[id](S, N);
  const map = new THREE.CanvasTexture(out.c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = anisotropy;
  let roughnessMap = null;
  if (out.rough) { roughnessMap = new THREE.CanvasTexture(out.rough); roughnessMap.anisotropy = anisotropy; }
  return { map, roughnessMap };
}
export function outerTexture(id) {
  const [base, colors] = LOOKS[id].outer;
  const { c, g } = canvas(256), R = rng(5);
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  speck(g, 256, 6000, colors, 2, R);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(40, 40); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------- building models from simple shapes ----------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
class Kit {
  constructor() { this.parts = []; }
  add(geo, color, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], order = 'XYZ') {
    const gm = geo.index ? geo.toNonIndexed() : geo.clone();
    _m.compose(_p.set(...p), _q.setFromEuler(_e.set(r[0], r[1], r[2], order)), _s.set(...s));
    gm.applyMatrix4(_m);
    for (const k of Object.keys(gm.attributes)) if (k !== 'position' && k !== 'normal') gm.deleteAttribute(k);
    const col = new THREE.Color(color), n = gm.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
    gm.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    this.parts.push(gm);
    return this;
  }
  geometry() { return this.parts.length ? mergeGeometries(this.parts) : null; }
  mesh(opts = {}) {
    const geo = this.geometry(); if (!geo) return null;
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...opts }));
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}
// rough rock shape: a sphere with bumps (same bump for the same corner, so no cracks)
function lumpy(r, R, amt = 0.25, detail = 1) {
  const g = new THREE.IcosahedronGeometry(r, detail), pos = g.attributes.position, bumps = new Map();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    if (!bumps.has(key)) bumps.set(key, 1 + (R() - 0.5) * 2 * amt);
    const k = bumps.get(key);
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}
const BOX = new THREE.BoxGeometry(1, 1, 1);
// same colour, a little lighter or darker (multiply, so dark colours never turn black)
const tint = (R, hex, amt = 0.08) => new THREE.Color(hex).multiplyScalar(1 + (R() - 0.5) * amt * 3);

// a wall of stacked blocks, along the obstacle's long side
function brickWall(kit, o, R, rows, rowH, colors, brokenTop = 0.2) {
  const long = o.hw >= o.hd, L = 2 * Math.max(o.hw, o.hd), D = 2 * Math.min(o.hw, o.hd);
  for (let row = 0; row < rows; row++) {
    let u = -L / 2 - (row % 2 ? 0.5 : 0);
    while (u < L / 2) {
      const len = 0.8 + R() * 0.5, a = Math.max(u, -L / 2), b = Math.min(u + len, L / 2);
      u += len;
      if (b - a < 0.25) continue;
      if (row >= rows - 2 && R() < brokenTop * (row - rows + 3)) continue;
      const c = (a + b) / 2, y = rowH * (row + 0.5), w = b - a - 0.05, d = D - R() * 0.12;
      const pos = long ? [c, y, (R() - .5) * 0.06] : [(R() - .5) * 0.06, y, c];
      kit.add(BOX, tint(R, pick(R, colors)), pos, [0, (R() - .5) * 0.04, 0], long ? [w, rowH - 0.05, d] : [d, rowH - 0.05, w]);
    }
  }
  // rubble at the foot
  for (let i = 0; i < 4; i++) {
    const s = 0.2 + R() * 0.3, u = (R() - .5) * L, side = (R() < .5 ? -1 : 1) * (D / 2 + 0.3);
    kit.add(BOX, tint(R, pick(R, colors)), long ? [u, s / 2, side] : [side, s / 2, u], [R(), R(), R()], [s, s, s]);
  }
}

const SAND = ['#cda979', '#d8b88a', '#c09a69', '#b89262'];
const STONE = ['#8b8b7a', '#7e8070', '#979684', '#727464'];
const MOSS = ['#56762f', '#4a6a28', '#678838'];
const LEAF = ['#2f5a24', '#3b6b2a', '#284d1e', '#447830'];

const MODELS = {
  ruin(o, R) {
    const k = new Kit(); brickWall(k, o, R, 4, 0.44, SAND, 0.3);
    return { solid: k.mesh({ roughness: 0.95 }) };
  },
  boulder(o, R) {
    const k = new Kit();
    k.add(lumpy(o.r, R, 0.22), tint(R, '#b48659'), [0, o.r * 0.45, 0], [0, R() * 6, 0], [1, 0.72, 1]);
    for (let i = 0; i < 3; i++) {
      const a = R() * 6.28, s = 0.25 + R() * 0.3;
      k.add(lumpy(s, R, 0.3, 0), tint(R, '#a77c52'), [Math.cos(a) * (o.r + 0.35), s * 0.4, Math.sin(a) * (o.r + 0.35)]);
    }
    return { solid: k.mesh({ flatShading: true, roughness: 1 }) };
  },
  crate(o, R) {
    const k = new Kit(), w = 2 * o.hw - 0.05, h = 1.5, wood = '#a07a4a', dark = '#6b4b2b';
    k.add(BOX, wood, [0, h / 2, 0], [0, 0, 0], [w, h, w]);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.add(BOX, dark, [sx * w / 2, h / 2, sz * w / 2], [0, 0, 0], [0.14, h + 0.02, 0.14]);
    for (const y of [0.05, h - 0.05]) {
      for (const s of [-1, 1]) {
        k.add(BOX, dark, [0, y, s * w / 2], [0, 0, 0], [w, 0.12, 0.14]);
        k.add(BOX, dark, [s * w / 2, y, 0], [0, 0, 0], [0.14, 0.12, w]);
      }
    }
    for (const s of [-1, 1]) {
      k.add(BOX, dark, [0, h / 2, s * (w / 2 + 0.02)], [0, 0, 0.83], [Math.hypot(w, h) * 0.92, 0.11, 0.05]);
      k.add(BOX, dark, [s * (w / 2 + 0.02), h / 2, 0], [0.83, 0, 0], [0.05, 0.11, Math.hypot(w, h) * 0.92]);
    }
    const t = 0.85;
    k.add(BOX, tint(R, wood), [(R() - .5) * 0.3, h + t / 2, (R() - .5) * 0.3], [0, R() * 1.5, 0], [t, t, t]);
    return { solid: k.mesh({ roughness: 0.85 }) };
  },
  palm(o, R) {
    const trunk = new Kit(), top = new Kit(), lean = R() * 6.28, bend = 0.5 + R() * 0.5;
    let x = 0, z = 0, y = 0;
    for (let i = 0; i < 9; i++) {
      const dx = Math.cos(lean) * bend * i * 0.035, dz = Math.sin(lean) * bend * i * 0.035;
      trunk.add(new THREE.CylinderGeometry(0.19 - i * 0.006, 0.25 - i * 0.006, 0.74, 8), i % 2 ? '#7a5c3b' : '#8f6f49',
        [x + dx / 2, y + 0.36, z + dz / 2], [Math.sin(lean) * bend * 0.12, 0, -Math.cos(lean) * bend * 0.12]);
      x += dx; z += dz; y += 0.7;
    }
    const leaf = new THREE.ConeGeometry(0.42, 2.9, 4); leaf.scale(1, 1, 0.16); leaf.rotateX(Math.PI / 2); leaf.translate(0, 0, 1.45);
    for (let i = 0; i < 9; i++) {
      top.add(leaf, tint(R, pick(R, ['#4d7a2c', '#5b8a33', '#43702a']), 0.1), [x, y, z], [0.35 + R() * 0.35, (i / 9) * 6.28 + R() * 0.3, 0], [1, 1, 1], 'YXZ');
    }
    for (let i = 0; i < 4; i++) top.add(new THREE.SphereGeometry(0.17, 8, 6), '#5a3f22', [x + (R() - .5) * 0.5, y - 0.2, z + (R() - .5) * 0.5]);
    return { solid: trunk.mesh({ roughness: 0.95 }), tall: top.mesh({ side: THREE.DoubleSide, roughness: 0.8 }) };
  },
  iceblock(o, R) {
    const ice = new Kit(), snow = new Kit(), w = 2 * o.hw, d = 2 * o.hd;
    ice.add(BOX, '#9fd2ee', [0, 0.75, 0], [0, (R() - .5) * 0.06, 0], [w, 1.5, d]);
    for (let i = 0; i < 3; i++) {
      const s = 0.5 + R() * 0.5;
      ice.add(BOX, pick(R, ['#b9e3f6', '#8cc6e6']), [(R() - .5) * (w - s), 1.5 + s * 0.3, (R() - .5) * (d - s)], [R() * 0.6, R() * 3, R() * 0.6], [s, s * 1.3, s]);
    }
    snow.add(BOX, '#f4f8fb', [0, 1.52, 0], [0, 0, 0], [w + 0.08, 0.12, d + 0.08]);
    snow.add(new THREE.SphereGeometry(1, 14, 8), '#eaf1f7', [0, 0, 0], [0, 0, 0], [o.hw + 0.55, 0.38, o.hd + 0.55]);
    const iceMesh = ice.mesh({ transparent: true, opacity: 0.86, roughness: 0.06, metalness: 0.05, emissive: 0x123b55, emissiveIntensity: 0.35 });
    return { solid: iceMesh, extra: snow.mesh({ roughness: 0.9 }) };
  },
  pine(o, R) {
    const trunk = new Kit(), top = new Kit();
    trunk.add(new THREE.CylinderGeometry(0.2, 0.3, 1.5, 8), '#4a3424', [0, 0.75, 0]);
    pineLayers(top, R, 1);
    return { solid: trunk.mesh(), tall: top.mesh({ flatShading: true, roughness: 0.85 }) };
  },
  snowrock(o, R) {
    const k = new Kit();
    k.add(lumpy(o.r, R, 0.2), tint(R, '#7b8590'), [0, o.r * 0.42, 0], [0, R() * 6, 0], [1, 0.7, 1]);
    k.add(lumpy(o.r * 0.86, R, 0.15), '#f3f7fa', [0, o.r * 0.72, 0], [0, R() * 6, 0], [1, 0.32, 1]);
    return { solid: k.mesh({ flatShading: true, roughness: 0.9 }) };
  },
  temple(o, R) {
    const k = new Kit();
    if (Math.abs(o.hw - o.hd) < 0.01) { // pillar of stacked blocks
      let y = 0;
      for (let i = 0; i < 3; i++) {
        const s = 2 * o.hw * (1 - i * 0.07), h = 0.85;
        k.add(BOX, tint(R, pick(R, STONE)), [(R() - .5) * 0.1, y + h / 2, (R() - .5) * 0.1], [0, (R() - .5) * 0.15, 0], [s, h - 0.04, s]);
        k.add(BOX, tint(R, pick(R, MOSS)), [0, y + h + 0.0, 0], [0, R(), 0], [s * 0.8, 0.06, s * 0.55]);
        y += h;
      }
      k.add(BOX, tint(R, pick(R, STONE)), [0.2, y + 0.2, 0], [0.12, R(), 0.22], [2 * o.hw * 0.75, 0.35, 2 * o.hw * 0.75]);
      // carved band and vines
      k.add(BOX, '#6a6b5c', [0, 1.3, 0], [0, 0, 0], [2 * o.hw * 0.97, 0.12, 2 * o.hw * 0.97]);
      for (let i = 0; i < 5; i++) {
        const side = (R() * 4) | 0, u = (R() - .5) * 1.6 * o.hw, len = 0.8 + R() * 1.4;
        const off = o.hw * 0.97 + 0.03, pos = [[u, 0, off], [u, 0, -off], [off, 0, u], [-off, 0, u]][side];
        k.add(BOX, pick(R, ['#3f6a28', '#4f7d30']), [pos[0], 2.5 - len / 2, pos[2]], [0, 0, 0], [0.09, len, 0.09]);
      }
    } else {
      brickWall(k, o, R, 4, 0.46, STONE, 0.3);
      const long = o.hw >= o.hd, L = 2 * Math.max(o.hw, o.hd);
      for (let i = 0; i < 4; i++) {
        const u = (R() - .5) * L * 0.9, s = 0.6 + R() * 0.8;
        k.add(BOX, tint(R, pick(R, MOSS)), long ? [u, 1.2 + R() * 0.5, 0] : [0, 1.2 + R() * 0.5, u], [0, 0, 0], long ? [s, 0.08, 2 * o.hd + 0.06] : [2 * o.hw + 0.06, 0.08, s]);
      }
    }
    return { solid: k.mesh({ roughness: 0.95 }) };
  },
  jtree(o, R) {
    const trunk = new Kit(), top = new Kit();
    trunk.add(new THREE.CylinderGeometry(0.42, 0.62, 5.2, 9), '#5a4331', [0, 2.6, 0]);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * 6.28 + R() * 0.5;
      trunk.add(BOX, '#4d3828', [Math.cos(a) * 0.75, 0.45, Math.sin(a) * 0.75], [0, -a, 0.5], [1.2, 0.9, 0.22]);
    }
    trunk.add(new THREE.CylinderGeometry(0.12, 0.18, 1.8, 6), '#5a4331', [0.7, 3.8, 0], [0, 0, -0.9]);
    jungleCanopy(top, R, 1);
    return { solid: trunk.mesh({ roughness: 1 }), tall: top.mesh({ flatShading: true, roughness: 0.85 }) };
  },
  log(o, R) {
    const k = new Kit(), alongX = o.hw >= o.hd, len = 2 * Math.max(o.hw, o.hd), rad = Math.min(o.hw, o.hd) * 1.05;
    const rot = alongX ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0];
    k.add(new THREE.CylinderGeometry(rad, rad * 1.08, len, 12), '#5b4129', [0, rad, 0], rot);
    for (const s of [-1, 1]) k.add(new THREE.CylinderGeometry(rad * 0.9, rad * 0.9, 0.04, 12), '#b8946a', alongX ? [s * len / 2, rad, 0] : [0, rad, s * len / 2], rot);
    for (let i = 0; i < 4; i++) {
      const u = (R() - .5) * len * 0.8;
      k.add(new THREE.SphereGeometry(0.35, 8, 6), pick(R, MOSS), alongX ? [u, rad * 1.85, 0] : [0, rad * 1.85, u], [0, 0, 0], [1.2, 0.3, 0.9]);
    }
    k.add(new THREE.CylinderGeometry(0.08, 0.12, 0.9, 6), '#5b4129', alongX ? [len * 0.2, rad * 1.6, 0] : [0, rad * 1.6, len * 0.2], [0.6, 0, 0.4]);
    return { solid: k.mesh({ roughness: 1 }) };
  },
};
function pineLayers(kit, R, sc) {
  for (let i = 0; i < 4; i++) {
    const h = 1.9 * sc, r = (1.7 - i * 0.36) * sc, cy = (1.3 + i * 1.1) * sc + h / 2;
    kit.add(new THREE.ConeGeometry(r, h, 8), R ? tint(R, pick(R, ['#24452f', '#2c5238', '#1f3d29'])) : '#284a32', [0, cy, 0], [0, i * 0.4, 0]);
    const hs = h * 0.42;
    kit.add(new THREE.ConeGeometry(r * (hs / h) * 1.08, hs, 8), '#f2f6fa', [0, cy + h / 2 - hs / 2 + 0.03 * sc, 0], [0, i * 0.4, 0]);
  }
}
function jungleCanopy(kit, R, sc) {
  for (let i = 0; i < 6; i++) {
    const a = R() * 6.28, d = R() * 1.4 * sc, r = (1.3 + R() * 0.7) * sc;
    kit.add(lumpy(r, R, 0.25), tint(R, pick(R, LEAF), 0.1), [Math.cos(a) * d, (5.2 + R() * 1.4) * sc, Math.sin(a) * d], [0, 0, 0], [1, 0.75, 1]);
  }
}

// Build a cover object. Returns null for the base map's loaded models.
export function obstacleModel(o) {
  const make = MODELS[o.model];
  if (!make) return null;
  const R = rng(seedOf(o.x, o.z)), parts = make(o, R), group = new THREE.Group();
  for (const k of ['solid', 'extra', 'tall']) if (parts[k]) group.add(parts[k]);
  if (parts.tall) { parts.tall.material.transparent = true; parts.tall.receiveShadow = false; group.userData.tall = parts.tall; }
  return group;
}

// ---------- many copies of one shape (one draw call) ----------
function instanced(geo, mat, items) {
  const m = new THREE.InstancedMesh(geo, mat, items.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
  items.forEach((it, i) => {
    M.compose(new THREE.Vector3(...it.p), Q.setFromEuler(E.set(...(it.r || [0, 0, 0]))), new THREE.Vector3(...(it.s || [1, 1, 1])));
    m.setMatrixAt(i, M);
    m.setColorAt(i, new THREE.Color(it.c ?? 0xffffff));
  });
  m.castShadow = m.receiveShadow = true;
  return m;
}
// points along the four border edges
function edgePoints(step, off, R, jitter = 0) {
  const out = [], E = MAP_HALF + off;
  for (let u = -E; u <= E; u += step) {
    const j = () => (R() - .5) * jitter;
    out.push({ x: u + j(), z: -E + j(), rot: 0 }, { x: u + j(), z: E + j(), rot: 0 }, { x: -E + j(), z: u + j(), rot: Math.PI / 2 }, { x: E + j(), z: u + j(), rot: Math.PI / 2 });
  }
  return out;
}
// random spots outside the arena, in a ring; shorter and further away along the near (bottom) edge
function ringPoints(n, inner, outer, R) {
  const out = [];
  while (out.length < n) {
    const x = (R() - .5) * 2 * outer, z = (R() - .5) * 2 * outer, d = Math.max(Math.abs(x), Math.abs(z));
    if (d < inner || d > outer) continue;
    out.push({ x, z, near: z > MAP_HALF });
  }
  return out;
}
const vc = (o = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...o });

export function buildBorder(id, lite) {
  const g = new THREE.Group(), R = rng(99);
  if (id === 'desert') {
    const bag = new THREE.CapsuleGeometry(0.23, 0.5, 3, 8); bag.rotateZ(Math.PI / 2);
    const bags = [];
    for (const e of edgePoints(0.85, 0.7, R)) for (let row = 0; row < 3; row++) {
      const shift = row % 2 ? 0.42 : 0, along = [Math.cos(e.rot) * shift, -Math.sin(e.rot) * shift];
      bags.push({ p: [e.x + along[0], 0.17 + row * 0.27, e.z + along[1]], r: [0, e.rot + (R() - .5) * 0.15, 0], s: [1, 0.62, 1], c: pick(R, [0xd2bb8c, 0xc4ab7c, 0xdac497, 0xb99f72]) });
    }
    g.add(instanced(bag, new THREE.MeshStandardMaterial({ roughness: 1 }), bags));
    const rocks = ringPoints(lite ? 40 : 80, 34, 52, R).map(p => {
      const s = (p.near ? 1.2 : 2) + R() * (p.near ? 1.2 : 3.5);
      return { p: [p.x, s * 0.3, p.z], r: [0, R() * 6, 0], s: [s * (1 + R() * 0.6), s * (0.5 + R() * 0.5), s], c: pick(R, [0xc09060, 0xb07f52, 0xcfa070]) };
    });
    g.add(instanced(lumpy(1, R, 0.3), new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 }), rocks));
    const trunkK = new Kit(), topK = new Kit();
    for (let i = 0; i < 9; i++) trunkK.add(new THREE.CylinderGeometry(0.19, 0.25, 0.74, 7), i % 2 ? '#7a5c3b' : '#8f6f49', [i * 0.03, i * 0.7 + 0.36, 0]);
    const leaf = new THREE.ConeGeometry(0.42, 2.9, 4); leaf.scale(1, 1, 0.16); leaf.rotateX(Math.PI / 2); leaf.translate(0, 0, 1.45);
    for (let i = 0; i < 9; i++) topK.add(leaf, i % 2 ? '#4d7a2c' : '#5b8a33', [0.27, 6.3, 0], [0.5, (i / 9) * 6.28, 0], [1, 1, 1], 'YXZ');
    trunkK.parts.push(...topK.parts);
    const palms = ringPoints(lite ? 10 : 22, 33.5, 44, R).filter(p => !p.near).map(p => ({ p: [p.x, 0, p.z], r: [0, R() * 6, 0], s: Array(3).fill(0.9 + R() * 0.4) }));
    g.add(instanced(trunkK.geometry(), vc({ side: THREE.DoubleSide }), palms));
  } else if (id === 'ice') {
    const bank = ringBank(R);
    g.add(instanced(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshStandardMaterial({ roughness: 0.85 }), bank));
    const shards = edgePoints(2.6, 1.2, R, 0.8).map(e => ({ p: [e.x, 0.5, e.z], r: [(R() - .5) * 0.8, R() * 6, (R() - .5) * 0.8], s: [1, 0.7 + R() * 0.8, 1], c: pick(R, [0x9fd2ee, 0xb9e3f6, 0x86c2e2]) }));
    g.add(instanced(new THREE.ConeGeometry(0.35, 1.7, 5), new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.85, roughness: 0.05, emissive: 0x123b55, emissiveIntensity: 0.3 }), shards));
    const tree = new Kit(); tree.add(new THREE.CylinderGeometry(0.2, 0.3, 1.5, 7), '#4a3424', [0, 0.75, 0]); pineLayers(tree, null, 1);
    const pines = ringPoints(lite ? 45 : 100, 33, 50, R).map(p => ({ p: [p.x, 0, p.z], r: [0, R() * 6, 0], s: Array(3).fill(p.near ? 0.7 + R() * 0.3 : 1 + R() * 0.9) }));
    g.add(instanced(tree.geometry(), vc({ flatShading: true, roughness: 0.85 }), pines));
  } else if (id === 'jungle') {
    const stake = new Kit();
    stake.add(new THREE.CylinderGeometry(0.2, 0.22, 1.7, 7), '#ffffff', [0, 0.85, 0]);
    stake.add(new THREE.ConeGeometry(0.2, 0.4, 7), '#ffffff', [0, 1.9, 0]);
    const stakes = edgePoints(0.44, 0.7, R).map(e => ({ p: [e.x, 0, e.z], r: [(R() - .5) * 0.08, R() * 6, (R() - .5) * 0.08], s: [1, 0.8 + R() * 0.4, 1], c: pick(R, [0x6b4c30, 0x5d422a, 0x7a5838, 0x54402c]) }));
    g.add(instanced(stake.geometry(), vc({ roughness: 1 }), stakes));
    const tree = new Kit();
    tree.add(new THREE.CylinderGeometry(0.42, 0.62, 5.2, 8), '#5a4331', [0, 2.6, 0]);
    jungleCanopy(tree, rng(7), 1);
    const trees = ringPoints(lite ? 40 : 90, 33, 50, R).map(p => ({ p: [p.x, 0, p.z], r: [0, R() * 6, 0], s: Array(3).fill(p.near ? 0.7 + R() * 0.3 : 1 + R() * 0.8) }));
    g.add(instanced(tree.geometry(), vc({ flatShading: true, roughness: 0.9 }), trees));
    const bushes = ringPoints(lite ? 40 : 90, 31.5, 40, R).map(p => {
      const s = 0.8 + R() * 1.4; return { p: [p.x, s * 0.35, p.z], r: [0, R() * 6, 0], s: [s, s * 0.7, s], c: pick(R, [0x2f5a24, 0x3b6b2a, 0x447830, 0x284d1e]) };
    });
    g.add(instanced(lumpy(1, R, 0.25), new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9 }), bushes));
  }
  return g;
}
function ringBank(R) {
  return edgePoints(1.3, 0.9, R, 0.4).map(e => ({ p: [e.x, 0, e.z], r: [0, R() * 6, 0], s: [1.1 + R() * 0.6, 0.55 + R() * 0.35, 1 + R() * 0.4], c: pick(R, [0xf4f8fb, 0xe6eef5, 0xffffff]) }));
}

// ---------- small things on the ground that tanks drive over ----------
export function buildDecor(id, obstacles, lite) {
  const g = new THREE.Group(), R = rng(id.length * 101 + 3);
  const clear = (x, z, pad) => Math.hypot(x, z - 24) > 4 && obstacles.every(o => (o.type === 'rock'
    ? Math.hypot(x - o.x, z - o.z) > o.r + pad
    : Math.abs(x - o.x) > o.hw + pad || Math.abs(z - o.z) > o.hd + pad));
  const spots = (n, pad) => { const out = []; let tries = 0; while (out.length < n && tries++ < n * 20) { const x = (R() - .5) * 57, z = (R() - .5) * 57; if (clear(x, z, pad)) out.push([x, z]); } return out; };
  const f = lite ? 0.5 : 1;
  if (id === 'desert') {
    g.add(instanced(lumpy(1, R, 0.3, 0), new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 }),
      spots(70 * f, 0.4).map(([x, z]) => { const s = 0.12 + R() * 0.3; return { p: [x, s * 0.3, z], r: [R(), R(), R()], s: [s, s * 0.7, s], c: pick(R, [0xa88458, 0x93704a, 0xb8946a]) }; })));
    const shrub = new Kit();
    for (let i = 0; i < 7; i++) shrub.add(new THREE.ConeGeometry(0.05, 0.9, 4), '#ffffff', [0, 0.35, 0], [(R() - .5) * 1.4, 0, (R() - .5) * 1.4]);
    shrub.add(lumpy(0.35, R, 0.3, 0), '#ffffff', [0, 0.2, 0], [0, 0, 0], [1, 0.6, 1]);
    g.add(instanced(shrub.geometry(), vc({ flatShading: true, roughness: 1 }),
      spots(40 * f, 0.6).map(([x, z]) => ({ p: [x, 0, z], r: [0, R() * 6, 0], s: Array(3).fill(0.7 + R() * 0.6), c: pick(R, [0x8a7a4a, 0x9c8656, 0x75683e]) }))));
  } else if (id === 'ice') {
    g.add(instanced(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.85 }),
      spots(45 * f, 0.5).map(([x, z]) => { const s = 0.18 + R() * 0.3; return { p: [x, 0, z], r: [0, R() * 6, 0], s: [s * 1.6, s * 0.28, s], c: pick(R, [0xf4f8fb, 0xe8eff6]) }; })));
    g.add(instanced(new THREE.ConeGeometry(0.12, 0.6, 5), new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.85, roughness: 0.05, emissive: 0x123b55, emissiveIntensity: 0.3 }),
      spots(45 * f, 0.4).map(([x, z]) => ({ p: [x, 0.2, z], r: [(R() - .5), R() * 6, (R() - .5)], s: [1, 0.6 + R(), 1], c: pick(R, [0x9fd2ee, 0xb9e3f6]) }))));
  } else if (id === 'jungle') {
    const tuft = new Kit();
    for (let i = 0; i < 6; i++) tuft.add(new THREE.ConeGeometry(0.07, 0.75, 4), '#ffffff', [Math.cos(i) * 0.12, 0.3, Math.sin(i) * 0.12], [(R() - .5) * 0.9, 0, (R() - .5) * 0.9]);
    g.add(instanced(tuft.geometry(), vc({ flatShading: true, roughness: 0.9 }),
      spots(320 * f, 0.3).map(([x, z]) => ({ p: [x, 0, z], r: [0, R() * 6, 0], s: Array(3).fill(0.7 + R() * 0.7), c: pick(R, [0x5d8a34, 0x4a7428, 0x6f9a3e, 0x3e6522]) }))));
    g.add(instanced(lumpy(1, R, 0.25), new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9 }),
      spots(30 * f, 1).map(([x, z]) => { const s = 0.45 + R() * 0.5; return { p: [x, s * 0.35, z], r: [0, R() * 6, 0], s: [s, s * 0.7, s], c: pick(R, [0x2f5a24, 0x3b6b2a, 0x447830]) }; })));
    g.add(instanced(new THREE.SphereGeometry(0.1, 6, 4), new THREE.MeshStandardMaterial({ roughness: 0.6 }),
      spots(60 * f, 0.3).map(([x, z]) => ({ p: [x, 0.12, z], c: pick(R, [0xe04a5a, 0xf2d24a, 0xffffff, 0xc86ad8]) }))));
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = false; });
  return g;
}

// ---------- weather: dust, snow or fireflies ----------
function dotTexture() {
  const { c, g } = canvas(64);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
const WEATHER = {
  desert: { n: 500, color: 0xf0d8a8, size: 0.22, opacity: 0.55, wind: [7, 0, 1.5], sway: 1.2, top: 5 },
  ice:    { n: 1100, color: 0xffffff, size: 0.26, opacity: 0.95, wind: [1.2, -2.6, 0.4], sway: 0.8, top: 16 },
  jungle: { n: 140, color: 0xd8ff7a, size: 0.32, opacity: 0.9, wind: [0, 0, 0], sway: 0.6, top: 4, glow: true },
};
export function makeWeather(id, lite) {
  const w = WEATHER[id];
  if (!w) return null;
  const n = Math.round(w.n * (lite ? 0.5 : 1)), BX = 38, BZ = 32, R = rng(3);
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) { pos[i * 3] = (R() - .5) * 2 * BX; pos[i * 3 + 1] = R() * w.top; pos[i * 3 + 2] = (R() - .5) * 2 * BZ; seed[i] = R() * 100; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: w.color, size: w.size, map: dotTexture(), transparent: true, opacity: w.opacity, depthWrite: false,
    blending: w.glow ? THREE.AdditiveBlending : THREE.NormalBlending });
  const points = new THREE.Points(geo, mat); points.frustumCulled = false;
  let t = 0;
  return {
    object: points,
    update(dt, cx, cz) {
      t += dt;
      const wrap = (v, c, h) => ((((v - c + h) % (2 * h)) + 2 * h) % (2 * h)) - h + c;
      for (let i = 0; i < n; i++) {
        const k = i * 3, s = seed[i];
        let x = pos[k] + (w.wind[0] + Math.sin(t * 0.9 + s) * w.sway) * dt;
        let y = pos[k + 1] + (w.wind[1] + (w.glow ? Math.sin(t * 0.7 + s) * 0.4 : 0)) * dt;
        let z = pos[k + 2] + (w.wind[2] + Math.cos(t * 0.8 + s) * w.sway) * dt;
        if (y < 0) y += w.top; else if (y > w.top) y -= w.top;
        pos[k] = wrap(x, cx, BX); pos[k + 1] = y; pos[k + 2] = wrap(z, cz, BZ);
      }
      geo.attributes.position.needsUpdate = true;
      if (w.glow) mat.opacity = 0.65 + Math.sin(t * 3) * 0.25;
    },
  };
}
