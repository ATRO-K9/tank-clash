// Rendering, input and UI. Game rules live in logic.js.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  createGame, driveTank, tryFire, updateShells, updateEnemies, updateStatus, updatePlayer,
  updateWave, chooseUpgrade, UPGRADES, WAVES, ENEMY_TYPES,
  angleTo, MAP_HALF, MUZZLE,
} from './logic.js';

const ALLY = 0x35d0ff, FOE = 0xff3b30;
const CONTAINER_COLORS = [0x2f6db5, 0xd2622a, 0x3f8f4f, 0xb83b3b];

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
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

scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x40444a, 1.3));
const sun = new THREE.DirectionalLight(0xfff0dc, 2.8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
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
  const S = 2048, U = S / (MAP_HALF * 2); // pixels per world unit
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const px = x => (x + MAP_HALF) * U;
  // concrete slabs 5 x 5
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) {
    const v = 128 + ((Math.random() * 14) | 0) - 7;
    g.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    g.fillRect(i * 5 * U, j * 5 * U, 5 * U, 5 * U);
  }
  noise(g, S, S, 60000, ['#7d8184', '#909497', '#878b8e', '#6f7376'], 2);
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
  noise(g, S, S, 50000, ['#34383c', '#44484c', '#2e3135', '#4a4e52'], 2);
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
{
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#5b5a55'; g.fillRect(0, 0, 256, 256);
  noise(g, 256, 256, 6000, ['#4c4b46', '#6a6963', '#57564f', '#73716a'], 2);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(40, 40); t.colorSpace = THREE.SRGBColorSpace;
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), new THREE.MeshStandardMaterial({ map: t, roughness: 1 }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.03; outer.receiveShadow = true;
  scene.add(outer);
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
  scene.add(group);
}

// ---------- per-game objects ----------
let state, world, tankViews, shellViews, effects, stats;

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
  return { root, turret, turretModel, bar, fg, recoil: 0, dead: false, barY: 3.0 * (tank.size || 1) };
}

function makeObstacleView(o) {
  const name = o.model ?? (o.type === 'rock' ? 'fuel_tank' : 'wall');
  const obj = spawn(name);
  obj.position.set(o.x, 0, o.z);
  if (o.hd > o.hw) obj.rotation.y = Math.PI / 2;
  if (name === 'container') eachMaterial(obj, m => { if (m.name === 'container' || !models.container) m.color.set(CONTAINER_COLORS[(o.tint ?? 0) % CONTAINER_COLORS.length]); });
  world.add(obj);
}

function newGame() {
  if (world) {
    scene.remove(world);
    world.traverse(o => { if (o.isMesh && o.material !== shellMat.player && o.material !== shellMat.enemy) o.material.dispose?.(); });
  }
  world = new THREE.Group();
  scene.add(world);
  state = createGame(Date.now());
  tankViews = new Map();
  syncTankViews();
  state.obstacles.forEach(makeObstacleView);
  shellViews = new Map();
  effects = [];
  stats = { shots: 0, hits: 0 };
  shake = 0;
  overlay.hidden = true;
  document.body.classList.add('playing');
  feed.replaceChildren();
  upgradeEl.hidden = true;
  onWaveStart();
  lastStatus = 'playing';
  camera.position.copy(new THREE.Vector3(state.player.x, 0, state.player.z).add(CAM_OFFSET));
  updateHud();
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
  bannerEl.innerHTML = `<small>${state.wave === WAVES.length ? 'FINAL WAVE' : boss ? 'BOSS WAVE' : 'INCOMING'}</small>WAVE ${state.wave}<span>${list}</span>`;
  bannerEl.classList.toggle('boss', boss);
  bannerEl.classList.remove('show'); void bannerEl.offsetWidth; bannerEl.classList.add('show');
  document.body.classList.add('playing');
}

function showUpgrades() {
  document.body.classList.remove('playing');
  mouseDown = false;
  $('upgrade-tag').textContent = `WAVE ${state.wave} CLEARED · +${Math.round(30)} ARMOR`;
  $('cards').replaceChildren(...state.offer.map((id, i) => {
    const u = UPGRADES.find(x => x.id === id);
    const lvl = (state.upgrades[id] || 0);
    const b = document.createElement('button');
    b.className = 'card-up';
    b.innerHTML = `<kbd>${i + 1}</kbd><b>${u.name}</b><span>${u.desc}</span><em>${u.max < 99 ? `Level ${lvl} → ${lvl + 1} of ${u.max}` : 'Instant'}</em>`;
    b.addEventListener('click', () => pickUpgrade(id));
    return b;
  }));
  upgradeEl.hidden = false;
}

function pickUpgrade(id) {
  if (!chooseUpgrade(state, id)) return;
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
function dust(x, z) {
  for (let i = 0; i < 3; i++) smoke(x, 0.9, z, 0.9, 0.8, i * 0.04, 0.6);
  fireball(x, 0.9, z, 0.5, 0xffd890);
}
function muzzleFlash(tank) {
  const m = MUZZLE * (tank.size || 1) + 0.1;
  const x = tank.x + Math.cos(tank.turret) * m, z = tank.z - Math.sin(tank.turret) * m;
  fireball(x, 1.21, z, 0.55, 0xfff0a0);
  smoke(x, 1.2, z, 0.6, 0.6, 0, 0.55);
  tankViews.get(tank.id).recoil = 1;
}
function wreck(view) {
  view.dead = true;
  view.bar.visible = false;
  eachMaterial(view.root, m => {
    if (m.name === 'marker') { m.emissive.set(0x000000); m.color.set(0x222222); }
    else m.color.multiplyScalar(0.22);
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
    return true;
  });
}

// ---------- input ----------
const keys = new Set();
addEventListener('keydown', e => {
  keys.add(e.code);
  if (e.code === 'KeyR' && state) newGame();
  const n = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
  if (n >= 0 && state?.phase === 'upgrade' && state.offer[n]) pickUpgrade(state.offer[n]);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); mouseDown = false; });
let mouseDown = false;
const mouse = new THREE.Vector2();
const crosshair = document.getElementById('crosshair');
renderer.domElement.addEventListener('pointerdown', e => { if (e.button === 0) mouseDown = true; });
addEventListener('pointerup', e => { if (e.button === 0) mouseDown = false; });
addEventListener('pointermove', e => {
  mouse.x = (e.clientX / innerWidth) * 2 - 1;
  mouse.y = -(e.clientY / innerHeight) * 2 + 1;
  crosshair.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
});
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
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
$('restart').addEventListener('click', newGame);
setTimeout(() => $('help').classList.add('hide'), 10000);
let lastStatus = 'playing', shake = 0, hitFlash = 0, damageFlash = 0;

const fmtTime = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function updateHud() {
  const p = state.player;
  $('hp-text').textContent = Math.ceil(p.hp);
  const segsOn = Math.ceil(p.hp / 25);
  hpSegs.forEach((s, i) => s.classList.toggle('off', i >= segsOn));
  $('hp-segs').classList.toggle('low', p.hp <= 25);
  const r = Math.min(1, (state.time - p.lastFire) / p.reload);
  $('reload-fill').style.width = (r * 100) + '%';
  $('reload-fill').classList.toggle('ready', r >= 1);
  crosshair.style.setProperty('--p', r);
  $('wave').textContent = `${state.wave}/${WAVES.length}`;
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
  const won = status === 'won';
  overlay.querySelector('.modal').classList.toggle('lost', !won);
  $('result-tag').textContent = won ? 'MISSION COMPLETE' : 'MISSION FAILED';
  $('result').textContent = won ? 'VICTORY' : 'DEFEATED';
  $('st-time').textContent = fmtTime(state.time);
  $('st-acc').textContent = stats.shots ? Math.round((stats.hits / stats.shots) * 100) + '%' : '0%';
  $('st-wave').textContent = `${state.wave}/${WAVES.length}`;
  $('st-score').textContent = state.score.toLocaleString();
  $('st-kills').textContent = state.kills;
  overlay.hidden = false;
  document.body.classList.remove('playing');
}

// ---------- main loop ----------
const timer = new THREE.Timer();
const camTarget = new THREE.Vector3(), camLook = new THREE.Vector3();

function frame(now) {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.05);
  const s = state;

  if (s.status === 'playing' && s.phase === 'fight') {
    s.time += dt;
    const p = s.player;
    // screen-style driving: W = up the screen, A = left, etc. The camera looks toward -z.
    const ix = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const iz = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
    driveTank(s, p, ix, iz, dt);
    updatePlayer(s, dt);

    raycaster.setFromCamera(mouse, camera);
    if (raycaster.ray.intersectPlane(aimPlane, aimPoint)) p.turret = angleTo(p.x, p.z, aimPoint.x, aimPoint.z);

    if (mouseDown && tryFire(s, p, s.time)) { stats.shots++; muzzleFlash(p); shake = Math.max(shake, 0.15); }
    const before = new Map(s.enemies.map(e => [e.id, e.lastFire]));
    updateEnemies(s, dt, s.time);
    for (const e of s.enemies) if (e.lastFire !== before.get(e.id)) muzzleFlash(e);

    for (const ev of updateShells(s, dt)) {
      if (ev.type === 'hit') {
        explosion(ev.x, ev.z, false);
        if (ev.target.team === 'enemy') { stats.hits++; hitFlash = 0.12; }
        else { damageFlash = 1; shake = Math.max(shake, 0.5); }
      } else if (ev.type === 'wall') dust(ev.x, ev.z);
      else if (ev.type === 'blast') fireball(ev.x, 1, ev.z, ev.radius, 0xff7a22);
      else if (ev.type === 'kill') {
        explosion(ev.x, ev.z, true);
        wreck(tankViews.get(ev.target.id));
        shake = Math.max(shake, 0.8);
        if (ev.target.team === 'enemy') toast(`${ENEMY_TYPES[ev.target.kind].name.toUpperCase()} DESTROYED`, '+' + ev.target.score);
        else toast('YOUR TANK WAS DESTROYED', '', true);
      }
    }
    updateStatus(s);
    if (updateWave(s) === 'cleared') { toast(`WAVE ${s.wave} CLEARED`, '+30 ARMOR'); setTimeout(() => { if (state === s && s.phase === 'upgrade') showUpgrades(); }, 1200); }
    updateHud();
  }

  // tanks
  for (const t of [s.player, ...s.enemies]) {
    const v = tankViews.get(t.id);
    v.root.position.set(t.x, 0, t.z);
    v.root.rotation.y = t.angle;
    if (!v.dead) v.turret.rotation.y = t.turret - t.angle;
    v.recoil = Math.max(0, v.recoil - dt * 6);
    v.turretModel.position.x = -0.25 * v.recoil;
    v.bar.position.set(t.x, v.barY, t.z);
    v.bar.quaternion.copy(camera.quaternion);
    const f = t.hp / t.maxHp;
    v.fg.scale.x = Math.max(0.001, f);
    v.fg.position.x = -1.08 * (1 - f);
    v.bar.visible = !v.dead;
  }
  // shells (tracers)
  const live = new Set();
  for (const sh of s.shells) {
    live.add(sh.id);
    let m = shellViews.get(sh.id);
    if (!m) {
      m = new THREE.Mesh(shellGeo, shellMat[sh.team]);
      m.rotation.y = Math.atan2(-sh.vz, sh.vx);
      world.add(m); shellViews.set(sh.id, m);
    }
    m.position.set(sh.x, 1.21, sh.z);
  }
  for (const [id, m] of shellViews) if (!live.has(id)) { world.remove(m); shellViews.delete(id); }

  updateEffects(dt);

  // screen feedback
  hitFlash = Math.max(0, hitFlash - dt);
  crosshair.classList.toggle('hit', hitFlash > 0);
  damageFlash = Math.max(0, damageFlash - dt * 2);
  damageEl.style.opacity = Math.max(damageFlash, s.player.alive && s.player.hp <= 25 ? 0.35 : 0);

  // camera follows the player, with a little shake
  camTarget.set(s.player.x, 0, s.player.z).add(CAM_OFFSET);
  camera.position.lerp(camTarget, 1 - Math.pow(0.002, dt));
  camLook.copy(camera.position).sub(CAM_OFFSET);
  shake = Math.max(0, shake - dt * 2.5);
  if (shake > 0) {
    camera.position.x += (Math.random() - .5) * shake;
    camera.position.y += (Math.random() - .5) * shake;
  }
  camera.lookAt(camLook);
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
buildPerimeter();
newGame();
$('loading').remove();
window.__game = { get state() { return state; }, newGame }; // for testing in the console
requestAnimationFrame(frame);
