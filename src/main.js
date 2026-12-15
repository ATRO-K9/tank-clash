// Rendering, input and UI. Game rules live in logic.js.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  setWeapon, fireDelay, WEAPONS, WEAPON_IDS,
  createGame, driveTank, tryFire, updateShells, updateEnemies, updateStatus, updatePlayer,
  updateWave, chooseUpgrade, UPGRADES, ENEMY_TYPES,
  angleTo, MAP_HALF, MUZZLE, updatePickups, activateOverdrive, PICKUPS,
  updateStrikes, STRIKE_DELAY, DIFFICULTY,
} from './logic.js';
import { createDuel, DUEL_WINS } from './duel.js';
import { MAP_IDS, MAP_NAMES, validMap } from './maps.js';
import { LOOKS, groundTextures, outerTexture, obstacleModel, buildBorder, buildDecor, makeWeather } from './themes.js';

// ---------- settings (saved in the browser) ----------
const SETTINGS_KEY = 'tankclash.settings';
const settings = Object.assign({ map: 'base', difficulty: 'hard', volume: 0.6, shake: true, numbers: true },
  JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'));
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

// ---------- sound (made in code, no files) ----------
let actx = null, master = null;
function audio() {
  if (!actx) {
    actx = new AudioContext();
    master = actx.createGain(); master.gain.value = settings.volume; master.connect(actx.destination);
  }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
let noiseBuf = null;
function noiseSrc(ac) {
  if (!noiseBuf) {
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const n = ac.createBufferSource(); n.buffer = noiseBuf; return n;
}
// a burst of filtered noise (booms, blasts)
function boom(vol, freq, dur, delay = 0) {
  if (!actx) return;
  const ac = actx, t = ac.currentTime + delay;
  const n = noiseSrc(ac), f = ac.createBiquadFilter(), g = ac.createGain();
  f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(40, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  n.connect(f).connect(g).connect(master); n.start(t); n.stop(t + dur);
}
// a tone sweep (pickups, combos, UI)
function tone(f0, f1, dur, vol = 0.2, type = 'square', delay = 0) {
  if (!actx) return;
  const ac = actx, t = ac.currentTime + delay;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur);
}
const sfx = {
  fire: () => { boom(0.5, 2200, 0.25); tone(140, 50, 0.15, 0.25, 'sine'); },
  enemyFire: () => boom(0.18, 1200, 0.2),
  mg: () => { boom(0.14, 3400, 0.06); tone(900, 300, 0.04, 0.05, 'square'); },
  heavy: () => { boom(0.95, 900, 0.55); tone(90, 30, 0.45, 0.4, 'sine'); },
  lob: () => { boom(0.3, 700, 0.3); tone(220, 520, 0.25, 0.12, 'sine'); },
  swap: () => { tone(500, 900, 0.06, 0.08, 'square'); tone(900, 1200, 0.05, 0.06, 'square', 0.07); },
  hit: crit => { boom(0.35, 3000, 0.12); tone(crit ? 1400 : 700, crit ? 1800 : 500, 0.08, 0.12); },
  hurt: () => { boom(0.5, 600, 0.3); tone(90, 40, 0.25, 0.3, 'sawtooth'); },
  kill: big => { boom(big ? 1 : 0.8, 1800, big ? 1.4 : 0.8); tone(70, 30, 0.5, 0.4, 'sine'); },
  combo: n => { for (let i = 0; i < Math.min(n, 5); i++) tone(440 * Math.pow(1.26, i), 440 * Math.pow(1.26, i) * 1.02, 0.12, 0.12, 'square', i * 0.06); },
  pickup: () => { tone(600, 1500, 0.15, 0.15); tone(900, 2200, 0.15, 0.12, 'square', 0.08); },
  overdrive: () => { tone(80, 900, 0.7, 0.25, 'sawtooth'); boom(0.6, 4000, 0.8, 0.1); },
  overheat: () => { boom(0.3, 5000, 0.6); tone(900, 200, 0.5, 0.12, 'sawtooth'); },
  mortar: () => tone(1400, 500, 1.2, 0.06, 'sine'),
  ready: () => { tone(800, 800, 0.08, 0.12); tone(1200, 1200, 0.1, 0.12, 'square', 0.1); },
  upgrade: r => { [523, 659, 784, 1046].slice(0, 2 + r).forEach((f, i) => tone(f, f, 0.18, 0.13, 'triangle', i * 0.07)); },
  wave: () => { tone(220, 220, 0.25, 0.15, 'sawtooth'); tone(220, 220, 0.25, 0.15, 'sawtooth', 0.35); tone(330, 330, 0.4, 0.15, 'sawtooth', 0.7); },
};
const BEST_KEY = 'tankclash.best';
const COMBO_NAMES = { 2: 'DOUBLE KILL', 3: 'TRIPLE KILL', 4: 'QUAD KILL', 5: 'RAMPAGE', 6: 'UNSTOPPABLE', 7: 'GODLIKE' };

const ALLY = 0x35d0ff, FOE = 0xff3b30;
const CONTAINER_COLORS = [0x2f6db5, 0xd2622a, 0x3f8f4f, 0xb83b3b];

// ---------- renderer / scene ----------
// phones and tablets: touch controls and a lighter renderer
const TOUCH = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
if (TOUCH) document.body.classList.add('touch');
// try the best settings first, then safer ones (some phone GPUs refuse the first)
function makeRenderer() {
  const tries = [
    { antialias: !TOUCH, powerPreference: 'high-performance' },
    { antialias: false, powerPreference: 'default' },
    { antialias: false, powerPreference: 'low-power', precision: 'mediump', failIfMajorPerformanceCaveat: false },
  ];
  let last;
  for (const opts of tries) {
    try { return new THREE.WebGLRenderer(opts); } catch (e) { last = e; console.warn('WebGL setup failed with', opts, e); }
  }
  throw new Error('3D graphics (WebGL) are not available in this browser. ' + (last?.message || ''));
}
const renderer = makeRenderer();
renderer.setPixelRatio(Math.min(devicePixelRatio, TOUCH ? 1.5 : 2));
renderer.domElement.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  window.__showError?.('The phone reset the 3D graphics (out of memory). Tap to reload.', true);
});
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb7c7d3);
scene.fog = new THREE.Fog(0xb7c7d3, 55, 115);

const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.1, 300);
const CAM_OFFSET = new THREE.Vector3(0, 32, 25);
// how much ground the screen shows around the look point (measured once per screen size)
const view = { side: 25, top: -24, bottom: 14 };
function measureView() {
  const cam = camera.clone();
  cam.position.copy(CAM_OFFSET); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  const at = (x, y) => { ray.setFromCamera(new THREE.Vector2(x, y), cam); return ray.ray.intersectPlane(plane, hit) ? hit : null; };
  view.side = at(1, 0)?.x ?? 25;
  view.top = at(0, 1)?.z ?? -24;
  view.bottom = at(0, -1)?.z ?? 14;
}
// keep the same side-to-side view on narrow (portrait) screens by widening the lens
function fitCamera() {
  const aspect = innerWidth / innerHeight;
  camera.aspect = aspect;
  const half = Math.tan(THREE.MathUtils.degToRad(19));
  camera.fov = aspect >= 1.4 ? 38 : Math.min(80, THREE.MathUtils.radToDeg(2 * Math.atan(half * 1.4 / aspect)));
  camera.updateProjectionMatrix();
  measureView();
}
fitCamera();
// where the camera should look: follow the tank, but stop at the map edge so the
// screen shows the arena and not the empty ground outside it. The tank always stays on screen.
const clampTo = (v, lo, hi) => lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));
function camFocus(px, pz, out = new THREE.Vector3()) {
  const M = MAP_HALF + 1;
  let x = clampTo(px, -M + view.side, M - view.side);
  x = clampTo(x, px - view.side * 0.5, px + view.side * 0.5);
  let z = clampTo(pz, -M - view.top, M - view.bottom);
  z = clampTo(z, pz - view.bottom * 0.45, pz - view.top * 0.35);
  return out.set(x, 0, z);
}

const hemi = new THREE.HemisphereLight(0xe8f2ff, 0x40444a, 1.3);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0dc, 2.8);
sun.castShadow = true;
sun.shadow.mapSize.set(TOUCH ? 1024 : 2048, TOUCH ? 1024 : 2048);
sun.shadow.bias = -0.0005;
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 140 });
scene.add(sun, sun.target);

// ---------- ground: concrete base painted on one big canvas ----------
function noise(g, w, h, n, colors, size = 2) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[(Math.random() * colors.length) | 0];
    g.fillRect(Math.random() * w, Math.random() * h, size, size);
  }
}
function baseGroundTexture() {
  const S = TOUCH ? 1024 : 2048, U = S / (MAP_HALF * 2); // pixels per world unit
  const N = TOUCH ? 0.3 : 1; // fewer specks on the smaller phone texture
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const px = x => (x + MAP_HALF) * U;
  // concrete slabs 5 x 5
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) {
    const v = 128 + ((Math.random() * 14) | 0) - 7;
    g.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    g.fillRect(i * 5 * U, j * 5 * U, 5 * U, 5 * U);
  }
  noise(g, S, S, 60000 * N, ['#7d8184', '#909497', '#878b8e', '#6f7376'], 2);
  // slab seams
  g.strokeStyle = 'rgba(40,44,48,.55)'; g.lineWidth = 3;
  for (let k = 0; k <= 12; k++) {
    g.beginPath(); g.moveTo(k * 5 * U, 0); g.lineTo(k * 5 * U, S); g.stroke();
    g.beginPath(); g.moveTo(0, k * 5 * U); g.lineTo(S, k * 5 * U); g.stroke();
  }
  // cracks
  g.strokeStyle = 'rgba(45,48,52,.5)'; g.lineWidth = 1.5;
  for (let i = 0; i < 70; i++) {
    let x = Math.random() * S, y = Math.random() * S;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += (Math.random() - .5) * 40; y += (Math.random() - .5) * 40; g.lineTo(x, y); }
    g.stroke();
  }
  // asphalt roads: one north-south, one east-west
  const road = (x0, z0, x1, z1) => {
    g.fillStyle = '#3b3f43'; g.fillRect(px(x0), px(z0), px(x1) - px(x0), px(z1) - px(z0));
  };
  road(-4, -MAP_HALF, 4, MAP_HALF);
  road(-MAP_HALF, 10, MAP_HALF, 16);
  g.save();
  g.beginPath(); g.rect(px(-4), 0, 8 * U, S); g.rect(0, px(10), S, 6 * U); g.clip();
  noise(g, S, S, 50000 * N, ['#34383c', '#44484c', '#2e3135', '#4a4e52'], 2);
  g.restore();
  // road lines
  g.fillStyle = 'rgba(235,235,230,.85)';
  for (const x of [-3.6, 3.4]) g.fillRect(px(x), 0, 0.2 * U, S);
  for (const z of [10.4, 15.4]) g.fillRect(0, px(z), S, 0.2 * U);
  g.fillStyle = 'rgba(245,190,40,.9)';
  for (let z = -MAP_HALF; z < MAP_HALF; z += 4) if (z < 9 || z > 16) g.fillRect(px(-0.1), px(z), 0.2 * U, 2 * U);
  for (let x = -MAP_HALF; x < MAP_HALF; x += 4) if (x < -5 || x > 4) g.fillRect(px(x), px(12.9), 2 * U, 0.2 * U);
  // player spawn pad
  g.strokeStyle = 'rgba(53,208,255,.8)'; g.lineWidth = 0.25 * U;
  g.beginPath(); g.arc(px(0), px(24), 3.2 * U, 0, Math.PI * 2); g.stroke();
  g.fillStyle = 'rgba(53,208,255,.18)'; g.fill();
  // enemy staging zone (red hatch)
  g.save();
  g.beginPath(); g.rect(px(-24), px(-27), 48 * U, 9 * U); g.clip();
  g.strokeStyle = 'rgba(220,60,45,.35)'; g.lineWidth = 0.35 * U;
  for (let x = -40; x < 40; x += 2) { g.beginPath(); g.moveTo(px(x), px(-27)); g.lineTo(px(x + 9), px(-18)); g.stroke(); }
  g.restore();
  g.strokeStyle = 'rgba(220,60,45,.7)'; g.lineWidth = 0.2 * U; g.strokeRect(px(-24), px(-27), 48 * U, 9 * U);
  // hazard stripe border
  g.save();
  g.beginPath(); g.rect(0, 0, S, S); g.rect(U, U, S - 2 * U, S - 2 * U); g.clip('evenodd');
  g.fillStyle = '#f2b51c'; g.fillRect(0, 0, S, S);
  g.strokeStyle = '#1d1f22'; g.lineWidth = 0.45 * U;
  for (let k = -S; k < 2 * S; k += 1.4 * U) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + S, S); g.stroke(); }
  g.restore();
  // oil stains
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * S, y = Math.random() * S, r = 10 + Math.random() * 40;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(20,22,25,.35)'); gr.addColorStop(1, 'rgba(20,22,25,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(MAP_HALF * 2, MAP_HALF * 2),
  new THREE.MeshStandardMaterial({ map: baseGroundTexture(), roughness: 0.92, metalness: 0 }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// gravel outside the base
let outerMesh, shadeMesh;
{
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#5b5a55'; g.fillRect(0, 0, 256, 256);
  noise(g, 256, 256, 6000, ['#4c4b46', '#6a6963', '#57564f', '#73716a'], 2);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(40, 40); t.colorSpace = THREE.SRGBColorSpace;
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), new THREE.MeshStandardMaterial({ map: t, roughness: 1 }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.03; outer.receiveShadow = true;
  scene.add(outer); outerMesh = outer;

  // dark fade past the arena walls, so the outside reads as "off the map"
  const N = 512, W = 240, d = document.createElement('canvas'); d.width = d.height = N;
  const dg = d.getContext('2d'), img = dg.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const wx = (i + 0.5) / N * W - W / 2, wz = (j + 0.5) / N * W - W / 2;
    const out = Math.max(Math.abs(wx), Math.abs(wz)) - (MAP_HALF + 1.4);
    const k = Math.min(1, Math.max(0, out / 3)), a = k * k * (3 - 2 * k) * 0.94;
    const o = (j * N + i) * 4;
    img.data[o] = 255; img.data[o + 1] = 255; img.data[o + 2] = 255; img.data[o + 3] = a * 255;
  }
  dg.putImageData(img, 0, 0);
  const dt = new THREE.CanvasTexture(d); dt.colorSpace = THREE.SRGBColorSpace;
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(W, W),
    new THREE.MeshBasicMaterial({ map: dt, color: LOOKS.base.fade, transparent: true, depthWrite: false, fog: false }));
  shade.rotation.x = -Math.PI / 2; shade.position.y = -0.015;
  scene.add(shade); shadeMesh = shade;
}

// ---------- models ----------
const loader = new GLTFLoader();
const models = {};
const MODEL_NAMES = ['tank_body', 'tank_turret', 'wall', 'fuel_tank', 'container'];
async function loadModel(name) {
  try { models[name] = (await loader.loadAsync(`assets/${name}.glb`)).scene; }
  catch (e) { console.warn(`Model ${name} failed, using a box instead`, e); models[name] = null; }
}
function box(w, h, d, color, y) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color }));
  m.position.y = y;
  const g = new THREE.Group(); g.add(m); return g;
}
const FALLBACK = {
  tank_body: () => box(3.6, 0.95, 2.2, 0xdbcca8, 0.475),
  tank_turret: () => { const g = box(2.2, 0.5, 1.5, 0xdbcca8, 0.25); const b = box(2.5, 0.16, 0.16, 0x333333, 0.26); b.position.x = 2.3; g.add(b); return g; },
  wall: () => box(4, 1.3, 1, 0xb5b5b2, 0.65),
  fuel_tank: () => { const g = new THREE.Group(); const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1.9, 24), new THREE.MeshStandardMaterial({ color: 0xdddddd })); m.position.y = 0.95; g.add(m); return g; },
  container: () => box(6, 2.6, 2.5, 0xffffff, 1.3),
};
function spawn(name) {
  const obj = models[name] ? models[name].clone(true) : FALLBACK[name]();
  obj.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    o.material = o.material.clone();
  });
  return obj;
}
function eachMaterial(obj, fn) { obj.traverse(o => { if (o.isMesh) fn(o.material); }); }

// Team look: player keeps the sand camo, enemy gets dark grey; glowing stripe in team colour.
const ENEMY_PAINT = { hull: 0x6b737c, turret: 0x737b85, plate: 0x585f68 };
// Each enemy type has its own paint and stripe colour.
export const KIND_LOOK = {
  scout:   { paint: 0x9a9a72, marker: 0xff9a2e },
  trooper: { paint: 0x6b737c, marker: FOE },
  heavy:   { paint: 0x3f444b, marker: FOE },
  mortar:  { paint: 0x5d6a3c, marker: 0xffe14a },
  medic:   { paint: 0xd5d9d6, marker: 0x4be38a },
  sniper:  { paint: 0x6e6658, marker: 0xb455ff },
  boss:    { paint: 0x26282d, marker: 0xff1f5a },
};
function paintTank(obj, tank) {
  const team = tank.team, look = KIND_LOOK[tank.kind];
  eachMaterial(obj, m => {
    if (m.name === 'marker') { const c = team === 'player' ? ALLY : look.marker; m.color.set(c); m.emissive.set(c); m.emissiveIntensity = 2.5; }
    else if (look && ['hull', 'turret'].includes(m.name)) m.color.setHex(look.paint);
    else if (look && m.name === 'plate') m.color.setHex(look.paint).multiplyScalar(0.8);
    else if (team === 'enemy' && ENEMY_PAINT[m.name]) m.color.setHex(ENEMY_PAINT[m.name]);
    else if (team === 'enemy' && !models.tank_body) m.color.setHex(ENEMY_PAINT.hull);
  });
}

// ---------- static scenery (perimeter barriers and floodlights) ----------
function buildPerimeter() {
  const group = new THREE.Group();
  const E = MAP_HALF + 0.6;
  for (let t = -MAP_HALF + 2; t < MAP_HALF; t += 4) {
    for (const [x, z, r] of [[t, -E, 0], [t, E, 0], [-E, t, Math.PI / 2], [E, t, Math.PI / 2]]) {
      const w = spawn('wall'); w.position.set(x, 0, z); w.rotation.y = r; group.add(w);
    }
  }
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a2e33, metalness: 0.6, roughness: 0.4 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d0, emissiveIntensity: 3 });
  for (const [x, z] of [[-E - 1.5, -E - 1.5], [E + 1.5, -E - 1.5], [-E - 1.5, E + 1.5], [E + 1.5, E + 1.5]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, 9, 10), poleMat);
    pole.position.set(x, 4.5, z); pole.castShadow = true;
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.3, 0.8), lampMat);
    lamp.position.set(x, 9, z);
    group.add(pole, lamp);
  }
  return group;
}

// ---------- map themes: ground, sky, light, border, weather ----------
let themeId = null, border = null, weather = null, tallViews = [];
const themeCache = {};
function applyTheme(id) {
  id = validMap(id);
  if (id === themeId) return;
  themeId = id;
  const L = LOOKS[id];
  scene.background.setHex(L.sky); scene.fog.color.setHex(L.sky); [scene.fog.near, scene.fog.far] = L.fog;
  hemi.color.setHex(L.hemi[0]); hemi.groundColor.setHex(L.hemi[1]); hemi.intensity = L.hemi[2];
  sun.color.setHex(L.sun[0]); sun.intensity = L.sun[1];
  renderer.toneMappingExposure = L.exposure;
  shadeMesh.material.color.setHex(L.fade);
  if (!themeCache.base) themeCache.base = { map: ground.material.map, roughnessMap: null, outer: outerMesh.material.map };
  let c = themeCache[id];
  if (!c) {
    c = themeCache[id] = { ...groundTextures(id, TOUCH ? 1024 : 2048, TOUCH ? 0.3 : 1, renderer.capabilities.getMaxAnisotropy()), outer: outerTexture(id) };
  }
  if (!c.border) c.border = id === 'base' ? buildPerimeter() : buildBorder(id, TOUCH);
  if (c.weather === undefined) c.weather = makeWeather(id, TOUCH);
  ground.material.map = c.map; ground.material.roughnessMap = c.roughnessMap;
  ground.material.roughness = c.roughnessMap ? 1 : 0.92; ground.material.needsUpdate = true;
  outerMesh.material.map = c.outer; outerMesh.material.needsUpdate = true;
  if (border) scene.remove(border);
  border = c.border; scene.add(border);
  if (weather) scene.remove(weather.object);
  weather = c.weather; if (weather) scene.add(weather.object);
}
// tall tree tops fade out when a tank is hidden under them
function fadeTallCover(dt) {
  const tanks = [state.player, ...state.enemies];
  for (const v of tallViews) {
    let hide = false;
    for (const t of tanks) {
      if (!t.alive) continue;
      const dx = t.x - v.x, dz = t.z - v.z;
      if (Math.abs(dx) < 3.4 && dz > -7 && dz < 1.5) { hide = true; break; }
    }
    const m = v.mesh.material, goal = hide ? 0.3 : 1;
    m.opacity += (goal - m.opacity) * Math.min(1, dt * 8);
    m.depthWrite = m.opacity > 0.95;
  }
}

// ---------- per-game objects ----------
let state, world, tankViews, shellViews, effects, stats, pickupViews;
let hitStop = 0, slowMo = 0, wasReady = false, wasHot = false;
let paused = false, seenKinds = new Set(), strikeViews;
// first time each enemy type shows up, the wave banner explains how to beat it
const TIPS = {
  trooper: 'Hit tanks in the SIDE or REAR for big damage. The front is armored.',
  scout: 'Scouts are fast but weak. Keep moving.',
  sniper: 'Snipers shoot from far away. Use cover and close in.',
  heavy: 'Heavy front armor is very strong. Get BEHIND it.',
  boss: 'The boss fires 3 shells. Circle round to its rear.',
  mortar: 'Mortars fire over walls. Red circle = move out NOW. Lure strikes onto enemies!',
  medic: 'Medics repair other tanks (green beams). Kill them FIRST.',
};

// turret for each weapon (the cannon uses the loaded model)
function weaponTurret(kind) {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ name: 'turret', color: 0xcdb68c, roughness: 0.7, metalness: 0.2 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x2b2f34, roughness: 0.45, metalness: 0.7 });
  const mark = new THREE.MeshStandardMaterial({ name: 'marker', color: ALLY, emissive: ALLY, emissiveIntensity: 2.5 });
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = g) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m;
  };
  if (kind === 'mg') {
    add(new THREE.BoxGeometry(1.6, 0.55, 1.3), paint, -0.1, 0.28, 0);
    add(new THREE.BoxGeometry(0.12, 0.57, 1.32), mark, -0.55, 0.28, 0);
    add(new THREE.BoxGeometry(0.6, 0.45, 0.4), metal, -0.3, 0.3, 0.84);
    const spin = new THREE.Group(); spin.position.set(0.7, 0.32, 0); g.add(spin);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      add(new THREE.CylinderGeometry(0.055, 0.055, 1.9, 6), metal, 1, Math.cos(a) * 0.13, Math.sin(a) * 0.13, 0, 0, Math.PI / 2, spin);
    }
    for (const x of [0.2, 1.4, 1.9]) add(new THREE.CylinderGeometry(0.21, 0.21, 0.1, 12), metal, x, 0, 0, 0, 0, Math.PI / 2, spin);
    g.userData.spin = spin;
  } else if (kind === 'mortar') {
    add(new THREE.CylinderGeometry(0.95, 1.05, 0.45, 18), paint, 0, 0.22, 0);
    add(new THREE.CylinderGeometry(0.97, 0.97, 0.08, 18), mark, 0, 0.36, 0);
    const e = 0.85, len = 1.9, dx = Math.cos(e), dy = Math.sin(e);
    add(new THREE.CylinderGeometry(0.3, 0.36, len, 14), metal, 0.15 + dx * len / 2, 0.5 + dy * len / 2, 0, 0, 0, e - Math.PI / 2);
    add(new THREE.CylinderGeometry(0.4, 0.4, 0.16, 14), metal, 0.15 + dx * len, 0.5 + dy * len, 0, 0, 0, e - Math.PI / 2);
    for (const z of [-0.45, 0.45]) add(new THREE.BoxGeometry(1.1, 0.8, 0.1), paint, 0.25, 0.75, z, 0, 0, 0.5);
  } else if (kind === 'heavy') {
    add(new THREE.BoxGeometry(2.3, 0.72, 1.75), paint, -0.1, 0.36, 0);
    add(new THREE.BoxGeometry(0.9, 0.5, 1.6), paint, 1.2, 0.3, 0, 0, 0, -0.35);
    add(new THREE.BoxGeometry(0.12, 0.74, 1.77), mark, -0.7, 0.36, 0);
    add(new THREE.CylinderGeometry(0.15, 0.19, 4, 12), metal, 2.9, 0.42, 0, 0, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.25, 0.25, 0.6, 12), metal, 2.6, 0.42, 0, 0, 0, Math.PI / 2);
    add(new THREE.BoxGeometry(0.5, 0.32, 0.46), metal, 4.95, 0.42, 0);
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  return g;
}
function swapTurret(v, tank) {
  const kind = tank.weapon || 'cannon';
  v.turret.remove(v.turretModel);
  eachMaterial(v.turretModel, m => m.dispose());
  v.turretModel = kind === 'cannon' ? spawn('tank_turret') : weaponTurret(kind);
  v.turret.add(v.turretModel);
  paintTank(v.turretModel, tank);
  v.weapon = kind;
}

function makeTankView(tank) {
  const root = new THREE.Group();
  const body = spawn('tank_body');
  const turret = new THREE.Group();
  turret.position.y = 0.95;
  const turretModel = spawn('tank_turret');
  turret.add(turretModel);
  root.add(body, turret);
  paintTank(root, tank);
  root.scale.setScalar(tank.size || 1);
  // slim health bar facing the camera
  const bar = new THREE.Group();
  const mk = (w, h, color, opacity, order) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false }));
    m.renderOrder = order; return m;
  };
  const bg = mk(2.3, 0.26, 0x0b0f14, 0.75, 10);
  const fg = mk(2.16, 0.14, tank.team === 'player' ? 0x4be38a : FOE, 1, 11);
  fg.position.z = 0.01;
  bar.add(bg, fg);
  bar.scale.setScalar(Math.max(1, tank.size || 1));
  world.add(root, bar);
  let aura = null;
  if (tank.team === 'player') {
    aura = new THREE.Mesh(new THREE.RingGeometry(2.1, 2.6, 40), new THREE.MeshBasicMaterial({ color: ALLY, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    aura.rotation.x = -Math.PI / 2; aura.position.y = 0.08; aura.visible = false;
    root.add(aura);
  }
  return { root, turret, turretModel, bar, fg, aura, recoil: 0, dead: false, flash: 0, barY: 3.0 * (tank.size || 1), weapon: 'cannon' };
}

function makeObstacleView(o) {
  const themed = obstacleModel(o);
  if (themed) {
    themed.position.set(o.x, 0, o.z);
    world.add(themed);
    if (themed.userData.tall) tallViews.push({ x: o.x, z: o.z, mesh: themed.userData.tall });
    return;
  }
  const name = o.model ?? (o.type === 'rock' ? 'fuel_tank' : 'wall');
  const obj = spawn(name);
  obj.position.set(o.x, 0, o.z);
  if (o.hd > o.hw) obj.rotation.y = Math.PI / 2;
  if (name === 'container') eachMaterial(obj, m => { if (m.name === 'container' || !models.container) m.color.set(CONTAINER_COLORS[(o.tint ?? 0) % CONTAINER_COLORS.length]); });
  world.add(obj);
}

function setupWorld(st) {
  if (world) {
    scene.remove(world);
    world.traverse(o => { if (o.isMesh && o.material !== shellMat.player && o.material !== shellMat.enemy) o.material.dispose?.(); });
  }
  world = new THREE.Group();
  scene.add(world);
  state = st;
  seenKinds = new Set();
  paused = false; pauseEl.hidden = true;
  strikeViews = new Map();
  tankViews = new Map();
  syncTankViews();
  applyTheme(st.map);
  tallViews = [];
  state.obstacles.forEach(makeObstacleView);
  world.add(buildDecor(themeId, state.obstacles, TOUCH));
  shellViews = new Map();
  effects = [];
  stats = { shots: 0, hits: 0 };
  shake = 0; hitStop = 0; slowMo = 0;
  pickupViews = new Map();
  comboEl.className = '';
  overlay.hidden = true;
  document.body.classList.add('playing');
  feed.replaceChildren();
  upgradeEl.hidden = true;
  lastStatus = 'playing';
  camera.position.copy(camFocus(state.player.x, state.player.z).add(CAM_OFFSET));
}

function newGame() {
  if (net) netQuit();
  menuEl.hidden = true; inMenu = false;
  document.body.classList.remove('in-menu');
  setModeLabels(false);
  setupWorld(createGame(Date.now(), settings.difficulty, settings.map));
  onWaveStart();
  updateHud();
}

// ---------- main menu + online 1v1 ----------
let inMenu = true, net = null, sock = null;
const menuEl = document.getElementById('menu');
function setModeLabels(online) {
  const labels = document.querySelectorAll('#timer-card .label');
  labels[0].textContent = online ? 'ROUND' : 'WAVE';
  labels[1].textContent = online ? 'YOU - THEM' : 'SCORE';
  document.querySelector('#enemy-card .label').textContent = online ? 'OPPONENT' : 'HOSTILES';
  document.body.classList.toggle('online', online);
}
function showMenu(msg) {
  if (net) netQuit();
  inMenu = true; paused = false;
  pauseEl.hidden = true; overlay.hidden = true; upgradeEl.hidden = true;
  document.body.classList.remove('playing');
  menuEl.hidden = false;
  document.body.classList.add('in-menu');
  menuPanel('main');
  if (msg) menuStatus(msg, true);
}
function menuPanel(name) {
  menuEl.querySelectorAll('[data-panel]').forEach(el => { el.hidden = el.dataset.panel !== name; });
  menuStatus('');
}
function menuStatus(text, bad) {
  const el = document.getElementById('m-status');
  el.textContent = text; el.classList.toggle('bad', !!bad);
}
function wsSend(msg) { if (sock?.readyState === 1) sock.send(JSON.stringify(msg)); }
function connect() {
  return new Promise((resolve, reject) => {
    if (sock?.readyState === 1) return resolve();
    sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    sock.onopen = () => resolve();
    sock.onerror = () => reject(new Error('Could not reach the game server.'));
    sock.onclose = () => { sock = null; if (net) showMenu('Connection lost.'); };
    sock.onmessage = e => onNetMessage(JSON.parse(e.data));
  });
}
async function online(msg) {
  audio();
  try { await connect(); } catch (e) { menuStatus(e.message, true); return; }
  wsSend(msg);
}
function onNetMessage(m) {
  if (m.t === 'waiting') {
    menuPanel('wait');
    document.getElementById('m-code').textContent = m.code || '';
    document.getElementById('m-wait-text').textContent = m.quick ? 'Looking for an opponent…' : 'Room code: tell your friend to JOIN with';
  } else if (m.t === 'error') menuStatus(m.msg, true);
  else if (m.t === 'start') startNet(m.you, m.map);
  else if (m.t === 'snap' && net) {
    net.prev = net.snap; net.prevAt = net.snapAt;
    net.snap = m.s; net.snapAt = performance.now();
    net.buf.push(m.s); if (net.buf.length > 12) net.buf.shift();
    reconcile(m.s, m.ack?.[net.you]);
    applyPhase(m.s);
    for (const ev of m.ev) netEvent(ev);
  } else if (m.t === 'rematch' && net) {
    $('result-tag').textContent = 'OPPONENT WANTS A REMATCH!';
  } else if (m.t === 'left' && net) {
    net.left = true;
    overlay.hidden = false;
    overlay.querySelector('.modal').classList.add('lost');
    $('result-tag').textContent = 'MATCH ENDED';
    $('result').textContent = 'OPPONENT LEFT';
    $('restart').hidden = true;
    document.body.classList.remove('playing');
  }
}
function startNet(you, map) {
  const st = createDuel(0, map);
  const me = st.tanks[you], them = st.tanks[1 - you];
  me.team = 'player';
  them.team = 'enemy'; them.kind = 'trooper'; them.ai = { awake: true };
  st.player = me; st.enemies = [them];
  st.serverTeam = you === 0 ? 'player' : 'enemy'; // my shells' team on the server
  net = { you, snap: null, prev: null, snapAt: 0, prevAt: 0, phase: null, od: false, sendAt: 0, left: false,
    buf: [], hist: [], seq: 0, corr: { x: 0, z: 0 }, myLastFire: -Infinity, localFxAt: 0 };
  menuEl.hidden = true; inMenu = false;
  document.body.classList.remove('in-menu');
  setModeLabels(true);
  setupWorld(st);
  enemyIcons.replaceChildren(Object.assign(document.createElement('i'), { className: 'k-trooper' }));
  $('restart').hidden = false;
  $('restart').textContent = 'Rematch';
  document.body.classList.add('playing');
}
function netQuit() {
  wsSend({ t: 'leave' });
  net = null;
  $('restart').textContent = 'Restart'; $('restart').hidden = false;
  setModeLabels(false);
}
function rebuildTanks() {
  for (const v of tankViews.values()) { world.remove(v.root, v.bar); }
  tankViews.clear();
  syncTankViews();
}
function applyPhase(sn) {
  if (sn.phase === net.phase) return;
  const was = net.phase;
  net.phase = sn.phase;
  state.phase = sn.phase;
  if (sn.phase === 'countdown') {
    if (was) rebuildTanks();
    const me = sn.tanks[net.you];
    camera.position.copy(camFocus(me.x, me.z).add(CAM_OFFSET));
    bannerEl.innerHTML = `<small>ROUND ${sn.round}</small>GET READY<span>You are BLUE · first to ${DUEL_WINS} rounds wins</span>`;
    bannerEl.classList.remove('boss', 'tips', 'show'); void bannerEl.offsetWidth; bannerEl.classList.add('show');
  }
}
const SLOT = i => state.tanks[i];
function netEvent(ev) {
  const mine = i => i === net.you;
  const t = typeof ev.target === 'number' ? SLOT(ev.target) : null;
  if (ev.type === 'fire') {
    const tank = SLOT(ev.tank);
    if (mine(ev.tank) && performance.now() - net.localFxAt < 700) return; // already shown when I pressed fire
    muzzleFlash(tank);
    if (mine(ev.tank)) { stats.shots++; myFireFeel(ev.weapon); }
    else ev.weapon === 'mg' ? sfx.mg() : ev.weapon === 'mortar' ? sfx.lob() : sfx.enemyFire();
  } else if (ev.type === 'hit' && t) {
    explosion(ev.x, ev.z, false);
    const v = tankViews.get(t.id); if (v) v.flash = 1;
    if (t !== state.player) {
      if (!ev.splash) stats.hits++;
      hitFlash = 0.12; sfx.hit(ev.crit);
      popText(ev.x, 2.5, ev.z, (ev.crit ? 'CRIT ' : '') + Math.round(ev.amount), ev.crit ? 'crit' : '');
    } else {
      damageFlash = 1; shake = Math.max(shake, 0.6); sfx.hurt();
      popText(ev.x, 2.5, ev.z, '-' + Math.round(ev.amount), 'hurt');
    }
    if (!ev.splash && ev.side === 'rear') popText(ev.x, 3.3, ev.z, 'REAR HIT!', 'rear');
  } else if (ev.type === 'wall') dust(ev.x, ev.z);
  else if (ev.type === 'pierce') fireball(ev.x, 1.2, ev.z, 0.8, 0xfff0a0);
  else if (ev.type === 'strike') { explosion(ev.x, ev.z, true); shockwave(ev.x, ev.z, ev.radius * 1.6, 0xff5a3d); sfx.kill(false); shake = Math.max(shake, 0.5); }
  else if (ev.type === 'blast') { fireball(ev.x, 1, ev.z, ev.radius, 0xff7a22); shockwave(ev.x, ev.z, ev.radius); }
  else if (ev.type === 'kill' && t) {
    t.alive = false;
    explosion(ev.x, ev.z, true); shockwave(ev.x, ev.z, 10); debris(ev.x, ev.z, 30);
    const v = tankViews.get(t.id); if (v && !v.dead) wreck(v);
    shake = Math.max(shake, 1.6); hitStop = 0.18; slowMo = 0.8; sfx.kill(true);
  } else if (ev.type === 'pickup') {
    if (mine(ev.tank)) sfx.pickup();
    shockwave(ev.x, ev.z, 3, new THREE.Color(PICKUPS[ev.kind].color).getHex());
    popText(ev.x, 2.5, ev.z, (mine(ev.tank) ? '' : 'THEY GOT ') + PICKUPS[ev.kind].name, 'pick', true);
  } else if (ev.type === 'overdrive') {
    const tank = SLOT(ev.tank);
    sfx.overdrive(); shockwave(tank.x, tank.z, 9, mine(ev.tank) ? ALLY : FOE);
    if (!mine(ev.tank)) toast('ENEMY OVERDRIVE', 'WATCH OUT', true);
  } else if (ev.type === 'start') {
    bannerEl.innerHTML = '<small>GO</small>FIGHT!';
    bannerEl.classList.remove('show'); void bannerEl.offsetWidth; bannerEl.classList.add('show');
    sfx.wave();
  } else if (ev.type === 'round') {
    const w = ev.winner, me = net.you;
    bannerEl.innerHTML = `<small>${w < 0 ? 'BOTH DESTROYED' : w === me ? 'NICE SHOT' : 'YOU WERE DESTROYED'}</small>${w < 0 ? 'DRAW' : w === me ? 'ROUND WON' : 'ROUND LOST'}<span>${ev.wins[me]} - ${ev.wins[1 - me]}</span>`;
    bannerEl.classList.toggle('boss', w >= 0 && w !== me);
    bannerEl.classList.remove('show'); void bannerEl.offsetWidth; bannerEl.classList.add('show');
  } else if (ev.type === 'over') {
    const won = ev.winner === net.you;
    setTimeout(() => {
      if (!net) return;
      overlay.hidden = false;
      overlay.querySelector('.modal').classList.toggle('lost', !won);
      $('result-tag').textContent = `ONLINE 1V1 · ${net.snap.wins[net.you]} - ${net.snap.wins[1 - net.you]}`;
      $('result').textContent = won ? 'YOU WIN!' : 'YOU LOSE';
      $('st-time').textContent = fmtTime(net.snap.time);
      $('st-acc').textContent = stats.shots ? Math.round((stats.hits / stats.shots) * 100) + '%' : '0%';
      document.body.classList.remove('playing');
      if (won) sfx.upgrade(3);
    }, 1500);
  }
}
const lerp = (a, b, k) => a + (b - a) * k;
const lerpAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
// Each frame in a 1v1: send my controls, show the server's world smoothly between updates.
// My own tank moves on my screen straight away (prediction). When the server's answer
// comes back, any difference is fixed smoothly (reconcile). The opponent is drawn a
// little in the past, between two server updates, so it moves smoothly even when the
// network stutters.
const INTERP_DELAY = 0.1; // seconds
function reconcile(sn, ack) {
  const me = state.player, d = sn.tanks[net.you];
  if (sn.phase !== 'fight' || !d.alive || !me.alive) {
    me.x = d.x; me.z = d.z; me.angle = d.angle;
    net.hist = []; net.corr.x = net.corr.z = 0;
    return;
  }
  net.lastAck = ack;
  const h = net.hist.find(e => e.q === ack);
  if (!h) return;
  const ex = d.x - h.x, ez = d.z - h.z;
  net.hist = net.hist.filter(e => e.q > ack);
  for (const e of net.hist) { e.x += ex; e.z += ez; }
  if (Math.hypot(ex, ez) > 4) { me.x += ex; me.z += ez; } // way off (e.g. pushed): jump
  else { net.corr.x += ex; net.corr.z += ez; }
}
function netStep(dt) {
  const sn = net.snap;
  if (!sn) return;
  const now = performance.now();
  const p = state.player;
  // controls
  let ix = 0, iz = 0, fire = false, aim = p.turret;
  if (!paused && overlay.hidden) {
    ix = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    iz = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
    const mv = sticks.move;
    if (mv.id !== null && Math.hypot(mv.x, mv.y) > 0.2) { ix += mv.x; iz += mv.y; }
    const am = sticks.aim, amag = Math.hypot(am.x, am.y);
    if (am.id !== null && amag > 0.2) { aim = assistAim(p, angleTo(0, 0, am.x, am.y)); fire = amag > 0.55; }
    else if (!TOUCH) {
      raycaster.setFromCamera(mouse, camera);
      if (raycaster.ray.intersectPlane(aimPlane, aimPoint)) aim = angleTo(p.x, p.z, aimPoint.x, aimPoint.z);
    }
    fire = fire || mouseDown;
  }
  ix = Math.max(-1, Math.min(1, ix)); iz = Math.max(-1, Math.min(1, iz));
  const age = (now - net.snapAt) / 1000;
  state.time = sn.time + Math.min(age, 0.1);
  const mine = sn.tanks[net.you];
  // my tank: move now, then ease out any difference the server found
  if (sn.phase === 'fight' && mine.alive) {
    p.alive = true;
    for (const f of ['overdriveUntil', 'speed']) if (mine[f] !== undefined) p[f] = mine[f];
    driveTank(state, p, ix, iz, dt);
    const f = Math.min(1, dt * 10);
    p.x += net.corr.x * f; p.z += net.corr.z * f;
    net.corr.x -= net.corr.x * f; net.corr.z -= net.corr.z * f;
  } else { p.x = mine.x; p.z = mine.z; p.angle = mine.angle; }
  p.turret = aim;
  // fire: show my shot at once, the server confirms it
  const w = net.weapon || mine.weapon || 'cannon';
  if (fire && sn.phase === 'fight' && mine.alive && !mine.overheated && state.time >= (mine.switchUntil ?? -1)
      && w === mine.weapon && state.time - Math.max(mine.lastFire, net.myLastFire) >= fireDelay(state, p)) {
    net.myLastFire = state.time; net.localFxAt = now;
    muzzleFlash(p); myFireFeel(w); stats.shots++;
  }
  if (now - net.sendAt > 30) {
    net.sendAt = now;
    const am = sticks.aim, q = ++net.seq;
    wsSend({ t: 'input', q, ix, iz, aim, fire, od: net.od, w: net.weapon, ad: aimDist(p, Math.hypot(am.x, am.y)) });
    net.hist.push({ q, x: p.x + net.corr.x, z: p.z + net.corr.z }); // where I will be once corrections finish
    if (net.hist.length > 90) net.hist.shift();
    net.od = false;
  }
  // opponent: drawn a little in the past, between two buffered server updates
  const renderT = sn.time + age - INTERP_DELAY;
  let a = net.buf[0], b = net.buf[net.buf.length - 1];
  for (let i = 0; i < net.buf.length - 1; i++) {
    if (net.buf[i].time <= renderT && net.buf[i + 1].time >= renderT) { a = net.buf[i]; b = net.buf[i + 1]; break; }
  }
  if (renderT >= b.time) a = b;
  const k = b.time > a.time ? Math.max(0, Math.min(1, (renderT - a.time) / (b.time - a.time))) : 1;
  sn.tanks.forEach((d, i) => {
    const t = state.tanks[i];
    if (t !== p) {
      const from = a.tanks[i], to = b.tanks[i];
      t.x = lerp(from.x, to.x, k); t.z = lerp(from.z, to.z, k);
      t.angle = lerpAngle(from.angle, to.angle, k);
      t.turret = lerpAngle(from.turret, to.turret, k);
    }
    for (const f of ['hp', 'maxHp', 'heat', 'overheated', 'charge', 'lastFire', 'reload', 'overdriveUntil', 'rapidUntil', 'powerUntil', 'weapon', 'switchUntil']) t[f] = d[f];
    if (t === p) t.lastFire = Math.max(d.lastFire, net.myLastFire);
    if (d.alive) t.alive = true;
  });
  state.shells = sn.shells.map(sh => ({ ...sh, team: sh.team === state.serverTeam ? 'player' : 'enemy', x: sh.x + sh.vx * Math.min(age, 0.1), z: sh.z + sh.vz * Math.min(age, 0.1) }));
  state.pickups = sn.pickups;
  state.strikes = (sn.strikes || []).map(k => ({ ...k, team: k.team === state.serverTeam ? 'player' : 'enemy' }));
  updateHud();
  $('wave').textContent = sn.round;
  $('score').textContent = `${sn.wins[net.you]} - ${sn.wins[1 - net.you]}`;
  $('enemy-count').textContent = state.enemies[0].alive ? 1 : 0;
  enemyIcons.children[0]?.classList.toggle('dead', !state.enemies[0].alive);
}

// Add views for new tanks; remove views of tanks that are gone (old wrecks after a wave).
function syncTankViews() {
  const ids = new Set();
  for (const t of [state.player, ...state.enemies]) {
    ids.add(t.id);
    if (!tankViews.has(t.id)) tankViews.set(t.id, makeTankView(t));
  }
  for (const [id, v] of tankViews) if (!ids.has(id)) {
    world.remove(v.root, v.bar);
    eachMaterial(v.root, m => m.dispose());
    tankViews.delete(id);
  }
}

// ---------- waves and upgrades UI ----------
function onWaveStart() {
  syncTankViews();
  enemyIcons.replaceChildren(...state.enemies.map(e => {
    const i = document.createElement('i'); i.className = 'k-' + e.kind; i.title = ENEMY_TYPES[e.kind].name; return i;
  }));
  const counts = {};
  for (const e of state.enemies) counts[e.kind] = (counts[e.kind] || 0) + 1;
  const list = Object.entries(counts).map(([k, n]) => `${n} ${ENEMY_TYPES[k].name}${n > 1 ? 's' : ''}`).join(' · ');
  const boss = state.enemies.some(e => e.kind === 'boss');
  const fresh = Object.keys(counts).filter(k => !seenKinds.has(k));
  fresh.forEach(k => seenKinds.add(k));
  const tips = fresh.map(k => `<em><b>${ENEMY_TYPES[k].name.toUpperCase()}:</b> ${TIPS[k]}</em>`).join('');
  bannerEl.innerHTML = `<small>${boss ? 'BOSS WAVE' : state.wave > 10 ? 'ENDLESS' : 'INCOMING'}</small>WAVE ${state.wave}<span>${list}</span>${tips}`;
  bannerEl.classList.toggle('tips', fresh.length > 0);
  sfx.wave();
  bannerEl.classList.toggle('boss', boss);
  bannerEl.classList.remove('show'); void bannerEl.offsetWidth; bannerEl.classList.add('show');
  document.body.classList.add('playing');
}

function showUpgrades() {
  document.body.classList.remove('playing');
  mouseDown = false;
  $('upgrade-tag').textContent = `WAVE ${state.wave} CLEARED · +20 ARMOR`;
  $('cards').replaceChildren(...state.offer.map((id, i) => {
    const u = UPGRADES.find(x => x.id === id);
    const lvl = (state.upgrades[id] || 0), r = state.rarity[id] || 1;
    const b = document.createElement('button');
    b.className = 'card-up r' + r;
    const tag = r === 3 ? '<i class="rar">LEGENDARY ×3</i>' : r === 2 ? '<i class="rar">EPIC ×2</i>' : '';
    b.innerHTML = `${tag}<kbd>${i + 1}</kbd><b>${u.name}</b><span>${u.desc}</span><em>${u.max < 99 ? `Level ${lvl} → ${lvl + r} of ${u.max}` : 'Instant'}</em>`;
    b.addEventListener('click', () => pickUpgrade(id));
    return b;
  }));
  upgradeEl.hidden = false;
}

function pickUpgrade(id) {
  const r = state.rarity[id] || 1;
  if (!chooseUpgrade(state, id)) return;
  sfx.upgrade(r);
  upgradeEl.hidden = true;
  toast(UPGRADES.find(u => u.id === id).name.toUpperCase(), 'UPGRADED');
  onWaveStart();
  updateHud();
}

// ---------- effects ----------
const shellGeo = new THREE.BoxGeometry(0.9, 0.12, 0.12);
const shellMat = {
  player: new THREE.MeshBasicMaterial({ color: 0xbff4ff }),
  enemy: new THREE.MeshBasicMaterial({ color: 0xffb070 }),
};
const sphereGeo = new THREE.SphereGeometry(1, 16, 12);
const scorchGeo = new THREE.CircleGeometry(1, 24);

function addEffect(mesh, life, opts = {}) {
  world.add(mesh);
  effects.push({ mesh, age: -(opts.delay || 0), life, ...opts });
}
function fireball(x, y, z, size, color = 0xffa040) {
  const m = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.position.set(x, y, z);
  addEffect(m, 0.35, { grow: size, fade: 1 });
}
function smoke(x, y, z, size, life = 1.6, delay = 0, dark = 0.25) {
  const m = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(dark, dark, dark), transparent: true, opacity: 0.55, depthWrite: false }));
  m.position.set(x + (Math.random() - .5), y, z + (Math.random() - .5));
  addEffect(m, life, { grow: size, fade: 0.55, rise: 1.6, delay });
}
function scorch(x, z, size) {
  const m = new THREE.Mesh(scorchGeo, new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.55, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, 0.02, z); m.scale.setScalar(size);
  addEffect(m, 12, { fade: 0.55, fixed: true });
}
function explosion(x, z, big) {
  fireball(x, 1.1, z, big ? 3.2 : 1.1);
  fireball(x, 1.1, z, big ? 1.8 : 0.6, 0xfff0c0);
  for (let i = 0; i < (big ? 5 : 2); i++) smoke(x, 1.2, z, big ? 2.2 : 1, big ? 2.2 : 1.1, i * 0.08);
  scorch(x, z, big ? 2.6 : 0.9);
}
const sparkGeo = new THREE.BoxGeometry(0.25, 0.25, 0.25);
function debris(x, z, n, color = 0xffb040) {
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.set(x, 1.2, z);
    const a = Math.random() * Math.PI * 2, sp = 6 + Math.random() * 10;
    addEffect(m, 0.6 + Math.random() * 0.5, { fade: 1, vel: new THREE.Vector3(Math.cos(a) * sp, 6 + Math.random() * 8, Math.sin(a) * sp) });
  }
}
function shockwave(x, z, size, color = 0xffc070) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 48), new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, 0.15, z);
  addEffect(m, 0.45, { grow: size, fade: 1 });
}
const v3 = new THREE.Vector3();
function popText(x, y, z, text, cls, force) {
  if (!settings.numbers && !force) return;
  v3.set(x, y, z).project(camera);
  const d = document.createElement('div');
  d.className = 'pop ' + (cls || '');
  d.textContent = text;
  d.style.left = ((v3.x + 1) / 2 * innerWidth + (Math.random() - .5) * 30) + 'px';
  d.style.top = ((1 - v3.y) / 2 * innerHeight) + 'px';
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 900);
}
function dust(x, z) {
  for (let i = 0; i < 3; i++) smoke(x, 0.9, z, 0.9, 0.8, i * 0.04, 0.6);
  fireball(x, 0.9, z, 0.5, 0xffd890);
}
function muzzleFlash(tank) {
  const w = tank.weapon || 'cannon';
  if (w === 'mortar') { // puff from the tube, pointing up
    const x = tank.x + Math.cos(tank.turret) * 1.4, z = tank.z - Math.sin(tank.turret) * 1.4;
    fireball(x, 2.9, z, 0.6, 0xfff0a0);
    smoke(x, 3, z, 1, 1.2, 0, 0.7);
    tankViews.get(tank.id).recoil = 0.6;
    return;
  }
  const m = (w === 'heavy' ? 5.2 : w === 'mg' ? 3 : MUZZLE) * (tank.size || 1) + 0.1;
  const x = tank.x + Math.cos(tank.turret) * m, z = tank.z - Math.sin(tank.turret) * m;
  const big = w === 'heavy' ? 1.7 : w === 'mg' ? 0.45 : 1;
  fireball(x, 1.3, z, 0.55 * big, 0xfff0a0);
  if (w !== 'mg' || Math.random() < 0.3) smoke(x, 1.2, z, 0.6 * big, 0.6 * big, 0, 0.55);
  tankViews.get(tank.id).recoil = w === 'heavy' ? 1.8 : w === 'mg' ? 0.25 : 1;
}
// sound and shake when I fire
function myFireFeel(w) {
  if (w === 'mg') { sfx.mg(); shake = Math.max(shake, 0.06); }
  else if (w === 'heavy') { sfx.heavy(); shake = Math.max(shake, 0.75); hitStop = Math.max(hitStop, 0.03); }
  else if (w === 'mortar') { sfx.lob(); shake = Math.max(shake, 0.3); }
  else { sfx.fire(); shake = Math.max(shake, 0.25); }
}
function wreck(view) {
  view.dead = true;
  view.bar.visible = false;
  eachMaterial(view.root, m => {
    if (m.name === 'marker') { m.emissive.set(0x000000); m.color.set(0x222222); }
    else { m.color.multiplyScalar(0.22); m.emissive?.setRGB(0, 0, 0); }
  });
  view.turret.rotation.z = 0.12;
  view.turret.position.y = 0.9;
  const { x, z } = view.root.position;
  for (let i = 0; i < 6; i++) smoke(x, 1.5, z, 1.4, 3.5, 0.4 + i * 0.5, 0.15);
}

function updateEffects(dt) {
  effects = effects.filter(e => {
    e.age += dt;
    e.mesh.visible = e.age >= 0;
    if (e.age < 0) return true;
    const t = e.age / e.life;
    if (t >= 1) { world.remove(e.mesh); e.mesh.material.dispose(); return false; }
    if (e.grow) e.mesh.scale.setScalar(e.grow * (0.35 + t * 0.9));
    if (e.fade) e.mesh.material.opacity = e.fade * (1 - t) * (e.fixed ? Math.min(1, (1 - t) * 4) : 1);
    if (e.rise) e.mesh.position.y += e.rise * dt;
    if (e.vel) { e.vel.y -= 25 * dt; e.mesh.position.addScaledVector(e.vel, dt); if (e.mesh.position.y < 0.1) { e.mesh.position.y = 0.1; e.vel.multiplyScalar(0.5); e.vel.y *= -0.4; } e.mesh.rotation.x += dt * 8; }
    return true;
  });
}

// ---------- input ----------
const keys = new Set();
addEventListener('keydown', e => {
  keys.add(e.code);
  audio();
  if ((e.code === 'Escape' || e.code === 'KeyP') && state) { togglePause(); return; }
  if (paused) return;
  if (e.code === 'KeyR' && state && !net && !inMenu) newGame();
  if (e.code === 'Space' || e.code === 'KeyE') useOverdrive();
  if (e.code === 'Space') e.preventDefault();
  const n = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
  if (n >= 0 && n < 3 && !net && state?.phase === 'upgrade' && state.offer[n]) pickUpgrade(state.offer[n]);
  else if (n >= 0) selectWeapon(WEAPON_IDS[n]);
  if (e.code === 'KeyQ') cycleWeapon(1);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); mouseDown = false; if (state && !paused) togglePause(true); });
let mouseDown = false;
const mouse = new THREE.Vector2();
const crosshair = document.getElementById('crosshair');
function useOverdrive() {
  if (net) { if (!paused && state.player.charge >= 100) net.od = true; return; }
  if (!state || paused || inMenu || !activateOverdrive(state)) return;
  sfx.overdrive(); shake = Math.max(shake, 1); slowMo = 0.35;
  const p = state.player;
  shockwave(p.x, p.z, 9, ALLY); debris(p.x, p.z, 20, ALLY);
  toast('OVERDRIVE', 'ACTIVE');
}
renderer.domElement.addEventListener('pointerdown', e => { audio(); if (e.button === 0 && e.pointerType === 'mouse') mouseDown = true; });

// ---------- touch: two floating sticks (left half = drive, right half = aim + fire) ----------
const STICK_R = 60;
const sticks = {
  move: { el: document.getElementById('stick-l'), id: null, ox: 0, oy: 0, x: 0, y: 0 },
  aim:  { el: document.getElementById('stick-r'), id: null, ox: 0, oy: 0, x: 0, y: 0 },
};
// where the sticks rest when no thumb is on them (bottom corners, like a mobile game)
function stickHome() {
  const pad = Math.min(130, Math.max(95, innerHeight * 0.27));
  for (const [st, x] of [[sticks.move, pad + 10], [sticks.aim, innerWidth - pad - 10]]) {
    if (st.id !== null) continue;
    st.el.style.left = x + 'px'; st.el.style.top = (innerHeight - pad) + 'px';
    st.el.querySelector('i').style.transform = '';
  }
}
stickHome();
addEventListener('resize', stickHome);
function stickSet(st, cx, cy) {
  let dx = cx - st.ox, dy = cy - st.oy;
  const d = Math.hypot(dx, dy);
  if (d > STICK_R) { dx *= STICK_R / d; dy *= STICK_R / d; }
  st.x = dx / STICK_R; st.y = dy / STICK_R;
  st.el.querySelector('i').style.transform = `translate(${dx}px, ${dy}px)`;
}
renderer.domElement.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'touch' || paused) return;
  e.preventDefault();
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen({ navigationUI: 'hide' })
      .then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
  }
  const st = e.clientX < innerWidth / 2 ? sticks.move : sticks.aim;
  if (st.id !== null) return;
  st.id = e.pointerId; st.ox = e.clientX; st.oy = e.clientY;
  st.el.style.left = e.clientX + 'px'; st.el.style.top = e.clientY + 'px';
  st.el.classList.add('on');
  stickSet(st, e.clientX, e.clientY);
});
addEventListener('pointermove', e => {
  for (const st of Object.values(sticks)) if (st.id === e.pointerId) stickSet(st, e.clientX, e.clientY);
});
function stickEnd(e) {
  for (const st of Object.values(sticks)) if (st.id === e.pointerId) {
    st.id = null; st.x = st.y = 0; st.el.classList.remove('on');
  }
  stickHome();
}
addEventListener('pointerup', stickEnd);
addEventListener('pointercancel', stickEnd);
document.getElementById('btn-od').addEventListener('pointerdown', e => { e.preventDefault(); audio(); useOverdrive(); });
// light aim help for thumbs: lock on to an enemy close to where the stick points
function assistAim(p, a) {
  let best = null, bd = 0.32;
  for (const e of state.enemies) {
    if (!e.alive || !e.ai.awake || Math.hypot(e.x - p.x, e.z - p.z) > 30) continue;
    const d = Math.abs(Math.atan2(Math.sin(angleTo(p.x, p.z, e.x, e.z) - a), Math.cos(angleTo(p.x, p.z, e.x, e.z) - a)));
    if (d < bd) { bd = d; best = e; }
  }
  assistTarget = best;
  return best ? angleTo(p.x, p.z, best.x, best.z) : a;
}
let assistTarget = null;
// how far to throw a mortar shell: the mouse point, the locked enemy, or how far the stick is pushed
function aimDist(p, stickMag) {
  if (sticks.aim.id !== null) {
    if (assistTarget?.alive) return Math.hypot(assistTarget.x - p.x, assistTarget.z - p.z);
    return 8 + Math.min(1, stickMag) * 26;
  }
  return Math.hypot(aimPoint.x - p.x, aimPoint.z - p.z);
}
addEventListener('pointerup', e => { if (e.button === 0) mouseDown = false; });
addEventListener('pointermove', e => {
  mouse.x = (e.clientX / innerWidth) * 2 - 1;
  mouse.y = -(e.clientY / innerHeight) * 2 + 1;
  crosshair.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
});
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('resize', () => {
  fitCamera();
  renderer.setSize(innerWidth, innerHeight);
});
const raycaster = new THREE.Raycaster();
const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.2);
const aimPoint = new THREE.Vector3();

// ---------- HUD ----------
const $ = id => document.getElementById(id);
const overlay = $('overlay'), feed = $('feed'), enemyIcons = $('enemy-icons');
const upgradeEl = $('upgrade'), bannerEl = $('banner');
const hpSegs = [...$('hp-segs').children];
const damageEl = $('damage');
const minimap = $('minimap'), mm = minimap.getContext('2d');
const pauseEl = $('pause');
function canPause() { return !inMenu && overlay.hidden && state.status === 'playing' && (net ? true : state.phase === 'fight'); }
function togglePause(on = !paused) {
  if (on && !canPause()) return;
  paused = on;
  pauseEl.hidden = !on;
  mouseDown = false; keys.clear();
  for (const st of Object.values(sticks)) { st.id = null; st.x = st.y = 0; st.el.classList.remove('on'); }
  stickHome();
  document.body.classList.toggle('playing', !on && canPause());
  syncSettingsUi();
}
function syncSettingsUi() {
  $('set-diff').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === settings.difficulty));
  $('set-vol').value = settings.volume * 100;
  $('set-shake').checked = settings.shake;
  $('set-nums').checked = settings.numbers;
  $('diff-note').hidden = settings.difficulty === state.difficulty;
}
$('set-diff').addEventListener('click', e => {
  const v = e.target.dataset?.v; if (!v) return;
  settings.difficulty = v; saveSettings(); syncSettingsUi();
});
$('set-vol').addEventListener('input', e => { settings.volume = e.target.value / 100; saveSettings(); if (master) master.gain.value = settings.volume; });
$('set-shake').addEventListener('change', e => { settings.shake = e.target.checked; saveSettings(); });
$('set-nums').addEventListener('change', e => { settings.numbers = e.target.checked; saveSettings(); });
$('resume').addEventListener('click', () => togglePause(false));
$('p-restart').addEventListener('click', () => { if (net) togglePause(false); else newGame(); });
$('p-menu').addEventListener('click', () => showMenu());
$('to-menu').addEventListener('click', () => showMenu());
$('m-solo').addEventListener('click', () => { audio(); newGame(); });
// ---------- weapon bar ----------
const WEAPON_ICONS = {
  cannon: '<svg viewBox="0 0 40 24"><rect x="4" y="8" width="16" height="10" rx="2"/><rect x="18" y="11" width="18" height="4" rx="1"/></svg>',
  mg: '<svg viewBox="0 0 40 24"><rect x="4" y="8" width="13" height="10" rx="2"/><rect x="16" y="9" width="20" height="2"/><rect x="16" y="12" width="20" height="2"/><rect x="16" y="15" width="20" height="2"/></svg>',
  mortar: '<svg viewBox="0 0 40 24"><ellipse cx="14" cy="19" rx="10" ry="3"/><rect x="14" y="3" width="7" height="16" rx="2" transform="rotate(35 17 11)"/><path d="M30 4 q4 -3 7 2" stroke="currentColor" fill="none" stroke-width="1.5" stroke-dasharray="2 2"/></svg>',
  heavy: '<svg viewBox="0 0 40 24"><rect x="2" y="7" width="15" height="12" rx="2"/><rect x="15" y="11" width="20" height="5" rx="1"/><rect x="34" y="9" width="5" height="9" rx="1"/></svg>',
};
const SHORT_NAMES = { cannon: 'Cannon', mg: 'Minigun', mortar: 'Mortar', heavy: 'Heavy' };
const weaponsEl = $('weapons');
for (const [i, id] of WEAPON_IDS.entries()) {
  const b = document.createElement('button');
  b.className = 'wpn'; b.dataset.w = id;
  b.innerHTML = `${WEAPON_ICONS[id]}<span>${SHORT_NAMES[id]}</span><kbd>${i + 1}</kbd><i></i>`;
  b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); audio(); selectWeapon(id); });
  weaponsEl.append(b);
}
function myWeapon() { return net ? (net.weapon || state.player.weapon || 'cannon') : state?.player.weapon || 'cannon'; }
function selectWeapon(id) {
  if (!state || inMenu || paused || !WEAPONS[id] || id === myWeapon()) return;
  if (net) net.weapon = id;
  else if (!setWeapon(state, state.player, id)) return;
  sfx.swap();
  const t = myWeapon();
  bannerTip(WEAPONS[t].name, WEAPON_TIPS[t]);
}
function cycleWeapon(dir) {
  const i = WEAPON_IDS.indexOf(myWeapon());
  selectWeapon(WEAPON_IDS[(i + dir + WEAPON_IDS.length) % WEAPON_IDS.length]);
}
const WEAPON_TIPS = {
  cannon: 'All-round gun.',
  mg: 'Hold fire to spray bullets. Shreds light tanks. Watch the heat.',
  mortar: 'Fires over walls. The shell lands where you aim (blue circle).',
  heavy: 'Huge damage, goes through tanks. Slow to reload.',
};
let tipTimer = 0;
function bannerTip(title, text) {
  const el = $('wpn-tip');
  el.innerHTML = `<b>${title}</b> ${text}`;
  el.classList.add('show');
  clearTimeout(tipTimer); tipTimer = setTimeout(() => el.classList.remove('show'), 1800);
}
function updateWeaponBar() {
  if (!state) return;
  const p = state.player, cur = myWeapon();
  const r = Math.min(1, (state.time - p.lastFire) / fireDelay(state, p));
  for (const b of weaponsEl.children) {
    const on = b.dataset.w === cur;
    b.classList.toggle('on', on);
    b.lastChild.style.transform = `scaleX(${on ? r : 1})`;
  }
}
addEventListener('wheel', e => { if (state && !inMenu && !paused && document.body.classList.contains('playing')) cycleWeapon(e.deltaY > 0 ? 1 : -1); }, { passive: true });

// map picker: choosing a map shows it behind the menu straight away
const mapsEl = $('m-maps');
for (const id of MAP_IDS) {
  const b = document.createElement('button');
  b.className = `map-card m-${id}`; b.dataset.map = id;
  b.innerHTML = `<span>${MAP_NAMES[id]}</span>`;
  b.addEventListener('click', () => {
    settings.map = id; saveSettings(); markMap();
    if (inMenu && !net) { setupWorld(createGame(Date.now(), settings.difficulty, id)); document.body.classList.remove('playing'); }
  });
  mapsEl.append(b);
}
function markMap() { mapsEl.querySelectorAll('.map-card').forEach(b => b.classList.toggle('on', b.dataset.map === validMap(settings.map))); }
markMap();
$('m-online').addEventListener('click', () => menuPanel('online'));
$('m-quick').addEventListener('click', () => online({ t: 'quick' }));
$('m-create').addEventListener('click', () => online({ t: 'create', map: settings.map }));
$('m-join').addEventListener('click', () => {
  const code = $('m-code-in').value.trim().toUpperCase();
  if (code.length !== 4) { menuStatus('Type the 4-letter room code.', true); return; }
  online({ t: 'join', code });
});
$('m-code-in').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') $('m-join').click(); });
$('m-back').addEventListener('click', () => menuPanel('main'));
$('m-cancel').addEventListener('click', () => { wsSend({ t: 'leave' }); menuPanel('online'); });
$('pause-btn').addEventListener('click', () => togglePause(true));
// full screen: real full screen where the browser allows it; on iPhone, explain Add to Home Screen
const IOS = /iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 && !document.documentElement.requestFullscreen);
const STANDALONE = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone === true;
const fsBtn = $('fs-btn'), iosTip = $('ios-tip');
function syncFsBtn() { fsBtn.hidden = STANDALONE || !!document.fullscreenElement || !TOUCH; }
syncFsBtn();
document.addEventListener('fullscreenchange', syncFsBtn);
fsBtn.addEventListener('click', () => {
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (req && !IOS) {
    Promise.resolve(req.call(el, { navigationUI: 'hide' }))
      .then(() => screen.orientation?.lock?.('landscape').catch(() => {}))
      .catch(() => { iosTip.hidden = false; });
  } else {
    if (state && !paused) togglePause(true);
    iosTip.hidden = false;
  }
});
$('ios-ok').addEventListener('click', () => { iosTip.hidden = true; });
const btnOd = $('btn-od');
const comboEl = $('combo'), odFill = $('od-fill'), odCard = $('od-card'), buffsEl = $('buffs');
$('restart').addEventListener('click', () => {
  if (!net) return newGame();
  wsSend({ t: 'rematch' });
  $('result-tag').textContent = 'WAITING FOR OPPONENT…';
});
setTimeout(() => $('help').classList.add('hide'), 10000);
let lastStatus = 'playing', shake = 0, hitFlash = 0, damageFlash = 0;

const fmtTime = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function updateHud() {
  const p = state.player;
  $('hp-text').textContent = Math.ceil(p.hp);
  const segsOn = Math.ceil(p.hp / 25);
  hpSegs.forEach((s, i) => s.classList.toggle('off', i >= segsOn));
  $('hp-segs').classList.toggle('low', p.hp <= 25);
  const r = Math.min(1, (state.time - p.lastFire) / fireDelay(state, p));
  $('reload-fill').style.width = (r * 100) + '%';
  $('reload-fill').classList.toggle('ready', r >= 1);
  crosshair.style.setProperty('--p', r);
  $('wave').textContent = state.wave;
  $('heat-fill').style.width = p.heat + '%';
  $('heat-card').classList.toggle('hot', p.overheated);
  $('heat-card').classList.toggle('warm', !p.overheated && p.heat > 65);
  crosshair.classList.toggle('hot', p.overheated);
  if (p.overheated && !wasHot) { sfx.overheat(); popText(p.x, 3, p.z, 'OVERHEAT', 'hurt', true); }
  wasHot = p.overheated;
  odFill.style.width = (p.overdriveUntil > state.time ? (p.overdriveUntil - state.time) / 6 * 100 : p.charge) + '%';
  const ready = p.charge >= 100;
  odCard.classList.toggle('ready', ready);
  btnOd.classList.toggle('ready', ready);
  btnOd.style.setProperty('--p', Math.min(100, p.charge) + '%');
  odCard.classList.toggle('active', p.overdriveUntil > state.time);
  if (ready && !wasReady) { sfx.ready(); toast('OVERDRIVE READY', 'PRESS SPACE'); }
  wasReady = ready;
  const b = [];
  if (p.overdriveUntil > state.time) b.push(`<i style="--c:#35d0ff">OVERDRIVE ${Math.ceil(p.overdriveUntil - state.time)}</i>`);
  if (p.rapidUntil > state.time) b.push(`<i style="--c:${PICKUPS.rapid.color}">RAPID FIRE ${Math.ceil(p.rapidUntil - state.time)}</i>`);
  if (p.powerUntil > state.time) b.push(`<i style="--c:${PICKUPS.power.color}">POWER SHELLS ${Math.ceil(p.powerUntil - state.time)}</i>`);
  const html = b.join('');
  if (buffsEl.innerHTML !== html) buffsEl.innerHTML = html;
  const left = state.time - state.lastKill;
  comboEl.classList.toggle('on', state.combo >= 2 && left < 3.5);
  if (state.combo >= 2) comboEl.style.setProperty('--t', Math.max(0, 1 - left / 3.5));
  $('score').textContent = state.score.toLocaleString();
  const alive = state.enemies.filter(e => e.alive).length;
  $('enemy-count').textContent = alive;
  state.enemies.forEach((e, i) => enemyIcons.children[i]?.classList.toggle('dead', !e.alive));
}

function toast(text, bonus, bad) {
  const d = document.createElement('div');
  d.innerHTML = text + (bonus ? `<b>${bonus}</b>` : '');
  if (bad) d.className = 'bad';
  feed.prepend(d);
  setTimeout(() => d.remove(), 3100);
}

function drawMinimap() {
  const W = minimap.width, k = W / (MAP_HALF * 2);
  const mx = x => (x + MAP_HALF) * k;
  mm.clearRect(0, 0, W, W);
  mm.fillStyle = 'rgba(20,26,33,.9)'; mm.fillRect(0, 0, W, W);
  mm.strokeStyle = 'rgba(255,255,255,.06)'; mm.lineWidth = 1;
  for (let i = 1; i < 6; i++) { mm.beginPath(); mm.moveTo(i * W / 6, 0); mm.lineTo(i * W / 6, W); mm.moveTo(0, i * W / 6); mm.lineTo(W, i * W / 6); mm.stroke(); }
  mm.fillStyle = 'rgba(180,190,200,.55)';
  for (const o of state.obstacles) {
    if (o.type === 'rock') { mm.beginPath(); mm.arc(mx(o.x), mx(o.z), o.r * k, 0, 7); mm.fill(); }
    else mm.fillRect(mx(o.x - o.hw), mx(o.z - o.hd), o.hw * 2 * k, o.hd * 2 * k);
  }
  for (const k of state.pickups) { mm.fillStyle = PICKUPS[k.kind].color; mm.fillRect(mx(k.x) - 3, mx(k.z) - 3, 6, 6); }
  for (const e of state.enemies) {
    mm.fillStyle = e.alive ? '#ff4d3d' : 'rgba(120,120,120,.7)';
    mm.beginPath(); mm.arc(mx(e.x), mx(e.z), 4, 0, 7); mm.fill();
  }
  const p = state.player;
  mm.save(); mm.translate(mx(p.x), mx(p.z)); mm.rotate(-p.angle);
  mm.fillStyle = p.alive ? '#35d0ff' : '#666';
  mm.beginPath(); mm.moveTo(8, 0); mm.lineTo(-5, 5); mm.lineTo(-2, 0); mm.lineTo(-5, -5); mm.closePath(); mm.fill();
  mm.restore();
  mm.strokeStyle = 'rgba(242,181,28,.8)'; mm.lineWidth = 2; mm.strokeRect(1, 1, W - 2, W - 2);
}

function showResult(status) {
  const best = +(localStorage.getItem(BEST_KEY) || 0);
  const isBest = state.score > best;
  if (isBest) localStorage.setItem(BEST_KEY, state.score);
  overlay.querySelector('.modal').classList.toggle('lost', !isBest);
  $('result-tag').textContent = isBest ? 'NEW HIGH SCORE!' : `BEST: ${best.toLocaleString()}`;
  $('result').textContent = `WAVE ${state.wave}`;
  $('st-diff').textContent = DIFFICULTY[state.difficulty].name;
  $('st-combo').textContent = 'x' + state.bestCombo;
  $('st-time').textContent = fmtTime(state.time);
  $('st-acc').textContent = stats.shots ? Math.round((stats.hits / stats.shots) * 100) + '%' : '0%';
  $('st-wave').textContent = state.wave;
  $('st-score').textContent = state.score.toLocaleString();
  $('st-kills').textContent = state.kills;
  overlay.hidden = false;
  document.body.classList.remove('playing');
}

// ---------- main loop ----------
const timer = new THREE.Timer();
const healBeams = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x4be38a, transparent: true }));
healBeams.frustumCulled = false;
scene.add(healBeams);
const camTarget = new THREE.Vector3(), camLook = new THREE.Vector3();
const mortarRing = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.6, 40, 1, 0, Math.PI * 1.7), new THREE.MeshBasicMaterial({ color: 0x35d0ff, transparent: true, opacity: 0.8, depthWrite: false }));
mortarRing.rotation.x = -Math.PI / 2; mortarRing.visible = false;
scene.add(mortarRing);

function frame(now) {
  timer.update(now);
  const realDt = Math.min(timer.getDelta(), 0.05);
  hitStop = Math.max(0, hitStop - realDt);
  slowMo = Math.max(0, slowMo - realDt);
  const dt = hitStop > 0 ? realDt * 0.05 : slowMo > 0 ? realDt * 0.4 : realDt;
  const s = state;

  if (net) netStep(dt);
  else if (s.status === 'playing' && s.phase === 'fight' && !paused && !inMenu) {
    s.time += dt;
    const p = s.player;
    // screen-style driving: W = up the screen, A = left, etc. The camera looks toward -z.
    let ix = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    let iz = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
    const mv = sticks.move;
    if (mv.id !== null && Math.hypot(mv.x, mv.y) > 0.2) { ix += mv.x; iz += mv.y; }
    driveTank(s, p, ix, iz, dt);
    updatePlayer(s, dt);

    const am = sticks.aim, amag = Math.hypot(am.x, am.y);
    let touchFire = false;
    if (am.id !== null && amag > 0.2) {
      p.turret = assistAim(p, angleTo(0, 0, am.x, am.y));
      touchFire = amag > 0.55;
    } else if (!TOUCH) {
      raycaster.setFromCamera(mouse, camera);
      if (raycaster.ray.intersectPlane(aimPlane, aimPoint)) p.turret = angleTo(p.x, p.z, aimPoint.x, aimPoint.z);
    }

    if ((mouseDown || touchFire) && tryFire(s, p, s.time, 0, aimDist(p, amag))) { stats.shots++; muzzleFlash(p); myFireFeel(p.weapon); }
    const before = new Map(s.enemies.map(e => [e.id, e.lastFire]));
    updateEnemies(s, dt, s.time);
    for (const e of s.enemies) if (e.lastFire !== before.get(e.id)) { muzzleFlash(e); e.indirect ? sfx.mortar() : sfx.enemyFire(); }

    for (const ev of [...updateShells(s, dt), ...updateStrikes(s)]) {
      if (ev.type === 'hit') {
        explosion(ev.x, ev.z, false);
        const v = tankViews.get(ev.target.id); if (v) v.flash = 1;
        if (ev.target.team === 'enemy') {
          if (!ev.splash) stats.hits++;
          hitFlash = 0.12;
          popText(ev.x, 2.5, ev.z, (ev.crit ? 'CRIT ' : '') + Math.round(ev.amount), ev.crit ? 'crit' : '');
          sfx.hit(ev.crit);
          if (ev.crit) { debris(ev.x, ev.z, 6, 0xfff07a); shake = Math.max(shake, 0.4); }
        } else {
          damageFlash = 1; shake = Math.max(shake, 0.6); sfx.hurt();
          popText(ev.x, 2.5, ev.z, '-' + Math.round(ev.amount), 'hurt');
        }
        if (!ev.splash && ev.side === 'rear') popText(ev.x, 3.3, ev.z, 'REAR HIT!', 'rear');
        else if (!ev.splash && ev.side === 'front' && ev.target.team === 'enemy' && ev.target.facing.front < 0.5) popText(ev.x, 3.3, ev.z, 'ARMOR', 'armor');
      } else if (ev.type === 'strike') {
        explosion(ev.x, ev.z, true); shockwave(ev.x, ev.z, ev.radius * 1.6, 0xff5a3d); debris(ev.x, ev.z, 10);
        sfx.kill(false); shake = Math.max(shake, 0.7);
      } else if (ev.type === 'wall') dust(ev.x, ev.z);
      else if (ev.type === 'pierce') { fireball(ev.x, 1.2, ev.z, 0.8, 0xfff0a0); popText(ev.x, 3.6, ev.z, 'PIERCE!', 'crit'); }
      else if (ev.type === 'blast') { fireball(ev.x, 1, ev.z, ev.radius, 0xff7a22); shockwave(ev.x, ev.z, ev.radius); }
      else if (ev.type === 'kill') {
        const big = ev.target.kind === 'boss' || ev.target.kind === 'heavy';
        explosion(ev.x, ev.z, true);
        shockwave(ev.x, ev.z, big ? 10 : 6);
        debris(ev.x, ev.z, big ? 30 : 16);
        wreck(tankViews.get(ev.target.id));
        shake = Math.max(shake, big ? 1.6 : 1);
        hitStop = big ? 0.18 : 0.07;
        sfx.kill(big);
        if (ev.target.team === 'enemy') {
          popText(ev.x, 3.5, ev.z, '+' + ev.gained, 'score');
          toast(`${ENEMY_TYPES[ev.target.kind].name.toUpperCase()} DESTROYED`, '+' + ev.gained);
          if (ev.combo >= 2) {
            comboEl.innerHTML = `<b>x${Math.min(ev.combo, 8)}</b><span>${COMBO_NAMES[Math.min(ev.combo, 7)]}</span><i></i>`;
            comboEl.classList.remove('bump'); void comboEl.offsetWidth; comboEl.classList.add('bump');
            sfx.combo(ev.combo);
          }
          if (ev.target.kind === 'boss') { slowMo = 0.8; toast('BOSS DOWN', '+' + ev.gained); }
        } else { toast('YOUR TANK WAS DESTROYED', '', true); slowMo = 1.2; }
      }
    }
    for (const k of updatePickups(s, dt)) {
      sfx.pickup();
      shockwave(k.x, k.z, 3, new THREE.Color(PICKUPS[k.kind].color).getHex());
      popText(k.x, 2.5, k.z, PICKUPS[k.kind].name, 'pick');
    }
    updateStatus(s);
    if (updateWave(s) === 'cleared') { toast(`WAVE ${s.wave} CLEARED`, '+20 ARMOR'); setTimeout(() => { if (state === s && s.phase === 'upgrade') showUpgrades(); }, 1200); }
    updateHud();
  }

  // tanks
  for (const t of [s.player, ...s.enemies]) {
    const v = tankViews.get(t.id);
    v.root.position.set(t.x, 0, t.z);
    v.root.rotation.y = t.angle;
    if (!v.dead) v.turret.rotation.y = t.turret - t.angle;
    if ((t.weapon || 'cannon') !== v.weapon && !v.dead) swapTurret(v, t);
    if (v.turretModel.userData.spin) v.turretModel.userData.spin.rotation.x += dt * (s.time - t.lastFire < 0.3 ? 40 : 2);
    v.recoil = Math.max(0, v.recoil - dt * 6);
    v.turretModel.position.x = -0.25 * v.recoil;
    v.bar.position.set(t.x, v.barY, t.z);
    v.bar.quaternion.copy(camera.quaternion);
    const f = t.hp / t.maxHp;
    v.fg.scale.x = Math.max(0.001, f);
    v.fg.position.x = -1.08 * (1 - f);
    v.bar.visible = !v.dead;
    if (v.flash > 0 && !v.dead) {
      v.flash = Math.max(0, v.flash - dt * 8);
      eachMaterial(v.root, m => { if (m.name !== 'marker' && m.emissive) { m.emissive.setRGB(v.flash, v.flash * 0.9, v.flash * 0.8); } });
    }
    if (v.aura) {
      const od = t.overdriveUntil > s.time;
      v.aura.visible = od;
      if (od) { v.aura.rotation.z += dt * 3; v.aura.material.opacity = 0.5 + 0.4 * Math.sin(s.time * 12); }
    }
  }
  // pickups: spinning glowing crates
  const livePick = new Set();
  for (const k of s.pickups) {
    livePick.add(k.id);
    let m = pickupViews.get(k.id);
    if (!m) {
      const c = new THREE.Color(PICKUPS[k.kind].color);
      m = new THREE.Group();
      const cube = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.6 }));
      const ring = new THREE.Mesh(new THREE.RingGeometry(1, 1.25, 32), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = -0.9;
      m.add(cube, ring); m.userData.cube = cube;
      world.add(m); pickupViews.set(k.id, m);
    }
    m.position.set(k.x, 1.1 + Math.sin(s.time * 4 + k.id) * 0.2, k.z);
    m.userData.cube.rotation.set(s.time * 1.5, s.time * 2, 0);
    m.visible = k.life > 3 || Math.sin(s.time * 20) > 0;
  }
  for (const [id, m] of pickupViews) if (!livePick.has(id)) { world.remove(m); pickupViews.delete(id); }
  // shells (tracers)
  const live = new Set();
  for (const sh of s.shells) {
    live.add(sh.id);
    let m = shellViews.get(sh.id);
    if (!m) {
      m = new THREE.Mesh(shellGeo, shellMat[sh.team]);
      m.rotation.y = Math.atan2(-sh.vz, sh.vx);
      if (sh.size) m.scale.set(sh.size * (sh.size < 1 ? 1.4 : 1), sh.size, sh.size);
      world.add(m); shellViews.set(sh.id, m);
    }
    m.position.set(sh.x, 1.21, sh.z);
  }
  for (const [id, m] of shellViews) if (!live.has(id)) { world.remove(m); shellViews.delete(id); }

  // mortar warnings: red circle that fills up until the shell lands
  const liveStrike = new Set();
  for (const k of s.strikes) {
    liveStrike.add(k.id);
    let v = strikeViews.get(k.id);
    if (!v) {
      v = new THREE.Group();
      const col = k.team === 'player' ? 0x35d0ff : 0xff2a1a;
      const ring = new THREE.Mesh(new THREE.RingGeometry(k.r - 0.18, k.r, 48), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, depthWrite: false }));
      const fill = new THREE.Mesh(new THREE.CircleGeometry(k.r, 48), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.25, depthWrite: false }));
      ring.rotation.x = fill.rotation.x = -Math.PI / 2;
      ring.position.set(k.x, 0.06, k.z); fill.position.set(k.x, 0.06, k.z);
      v.add(ring, fill); v.userData.fill = fill; v.userData.ring = ring;
      if (k.sx != null) { // the shell flying in an arc
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), new THREE.MeshBasicMaterial({ color: k.team === 'player' ? 0xbff4ff : 0xffb070 }));
        v.add(ball); v.userData.ball = ball;
      }
      world.add(v); strikeViews.set(k.id, v);
    }
    const flight = Math.max(0.1, k.at - (k.born ?? k.at - STRIKE_DELAY));
    const t = Math.min(1, 1 - Math.max(0, k.at - s.time) / flight);
    v.userData.fill.scale.setScalar(Math.max(0.01, t));
    v.userData.ring.material.opacity = 0.5 + 0.5 * Math.sin(s.time * 25);
    const ball = v.userData.ball;
    if (ball) {
      const d = Math.hypot(k.x - k.sx, k.z - k.sz), h = 5 + d * 0.22;
      ball.position.set(k.sx + (k.x - k.sx) * t, 2.6 + (0.3 - 2.6) * t + 4 * h * t * (1 - t), k.sz + (k.z - k.sz) * t);
      if (Math.random() < 0.5) smoke(ball.position.x, ball.position.y, ball.position.z, 0.25, 0.25, 0, 0.4);
    }
  }
  for (const [id, v] of strikeViews) if (!liveStrike.has(id)) { world.remove(v); strikeViews.delete(id); }
  // medic repair beams
  const pts = [];
  for (const e of s.enemies) if (e.alive && e.heal) for (const id of e.healing) {
    const o = s.enemies.find(x => x.id === id);
    if (o?.alive) pts.push(e.x, 2, e.z, o.x, 2, o.z);
  }
  healBeams.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  healBeams.material.opacity = 0.6 + 0.4 * Math.sin(s.time * 10);

  updateEffects(dt);

  // screen feedback
  hitFlash = Math.max(0, hitFlash - dt);
  crosshair.classList.toggle('hit', hitFlash > 0);
  damageFlash = Math.max(0, damageFlash - dt * 2);
  damageEl.style.opacity = Math.max(damageFlash, s.player.alive && s.player.hp <= 25 ? 0.35 : 0);
  document.body.classList.toggle('od', s.player.overdriveUntil > s.time);

  // camera follows the player, with a little shake
  camFocus(s.player.x, s.player.z, camTarget).add(CAM_OFFSET);
  camera.position.lerp(camTarget, 1 - Math.pow(0.002, dt));
  camLook.copy(camera.position).sub(CAM_OFFSET);
  shake = Math.max(0, shake - dt * 2.5);
  if (shake > 0 && settings.shake) {
    camera.position.x += (Math.random() - .5) * shake;
    camera.position.y += (Math.random() - .5) * shake;
  }
  camera.lookAt(camLook);
  if (weather) weather.update(realDt, camLook.x, camLook.z);
  updateWeaponBar();
  // mortar: blue circle where the shell will land
  const pl = s.player, showRing = pl.alive && myWeapon() === 'mortar' && !inMenu && document.body.classList.contains('playing');
  mortarRing.visible = showRing;
  if (showRing) {
    const w = WEAPONS.mortar, d = Math.max(w.range[0], Math.min(w.range[1], aimDist(pl, Math.hypot(sticks.aim.x, sticks.aim.y))));
    const tx = pl.x + Math.cos(pl.turret) * d, tz = pl.z - Math.sin(pl.turret) * d;
    mortarRing.position.set(Math.max(-MAP_HALF, Math.min(MAP_HALF, tx)), 0.07, Math.max(-MAP_HALF, Math.min(MAP_HALF, tz)));
    mortarRing.rotation.z += realDt;
  }
  fadeTallCover(realDt);
  sun.position.set(camLook.x - 22, 45, camLook.z + 12);
  sun.target.position.copy(camLook);

  drawMinimap();

  if (s.status !== lastStatus) {
    lastStatus = s.status;
    if (s.status !== 'playing') setTimeout(() => { if (state === s) showResult(s.status); }, 1200);
  }

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

await Promise.all(MODEL_NAMES.map(loadModel));
newGame();
$('loading').remove();
showMenu();
window.__game = { get state() { return state; }, get net() { return net; }, newGame, netMessage: m => onNetMessage(m) }; // for testing in the console
requestAnimationFrame(frame);
