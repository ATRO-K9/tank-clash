// Rendering, input and UI. Game rules live in logic.js.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  createGame, moveTank, tryFire, updateShells, updateEnemies, updateStatus,
  angleTo, MAP_HALF,
} from './logic.js';

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fc6e8);
scene.fog = new THREE.Fog(0x8fc6e8, 60, 110);

const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 300);
const CAM_OFFSET = new THREE.Vector3(0, 30, 24);

scene.add(new THREE.HemisphereLight(0xdff1ff, 0x4a5a2a, 1.4));
const sun = new THREE.DirectionalLight(0xfff2d6, 2.4);
sun.position.set(-20, 40, 15);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 120 });
scene.add(sun, sun.target);

// ground: grass tiles drawn on a canvas
function grassTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#6aa84f'; g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#62a047'; g.fillRect(0, 0, 128, 128); g.fillRect(128, 128, 128, 128);
  for (let i = 0; i < 500; i++) {
    g.fillStyle = Math.random() < 0.5 ? '#5d9a43' : '#76b35a';
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(15, 15);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(MAP_HALF * 2, MAP_HALF * 2),
  new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 1 }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
// dirt border outside the play area
const border = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200),
  new THREE.MeshStandardMaterial({ color: 0x7a6a48, roughness: 1 }),
);
border.rotation.x = -Math.PI / 2; border.position.y = -0.02;
scene.add(border);
// low fence posts on the map edge
{
  const post = new THREE.BoxGeometry(0.5, 0.8, 0.5);
  const mat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b });
  const n = 31, inst = new THREE.InstancedMesh(post, mat, n * 4);
  const m = new THREE.Matrix4(); let k = 0;
  for (let i = 0; i < n; i++) {
    const t = -MAP_HALF + (i / (n - 1)) * MAP_HALF * 2;
    for (const [x, z] of [[t, -MAP_HALF], [t, MAP_HALF], [-MAP_HALF, t], [MAP_HALF, t]]) {
      m.makeTranslation(x, 0.4, z); inst.setMatrixAt(k++, m);
    }
  }
  inst.castShadow = true;
  scene.add(inst);
}

// ---------- models ----------
const loader = new GLTFLoader();
const models = {};
async function loadModel(name) {
  try {
    const gltf = await loader.loadAsync(`assets/${name}.glb`);
    models[name] = gltf.scene;
  } catch (e) {
    console.warn(`Model ${name} failed, using a box instead`, e);
    models[name] = null;
  }
}
const FALLBACK = {
  tank_body: () => box(3.2, 0.95, 2.4, 0x999999, 0.475),
  tank_turret: () => { const g = box(1.4, 0.5, 1.4, 0xbbbbbb, 0.25); const b = box(1.7, 0.22, 0.22, 0x333333, 0.28); b.position.x = 1.6; g.add(b); return g; },
  rock: () => box(2.2, 1.5, 2.2, 0x807a70, 0.75),
  wall: () => box(4, 1.7, 1, 0xa86b4c, 0.85),
};
function box(w, h, d, color, y) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color }));
  m.position.y = y;
  const g = new THREE.Group(); g.add(m); return g;
}
function spawn(name) {
  const obj = models[name] ? models[name].clone(true) : FALLBACK[name]();
  obj.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return obj;
}

// Team colour: tint the painted parts (hull/turret/plate), keep treads and barrel dark.
const TEAM = { player: new THREE.Color(0x5fae4a), enemy: new THREE.Color(0xc8503c) };
const PAINTED = new Set(['hull', 'turret', 'plate']);
function paint(obj, color) {
  obj.traverse(o => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    if (PAINTED.has(o.material.name) || !models.tank_body) o.material.color.multiply(color);
  });
}

// ---------- per-game objects ----------
let state, world, tankViews, shellViews, effects;

function makeTankView(tank) {
  const root = new THREE.Group();
  const body = spawn('tank_body');
  const turret = new THREE.Group();
  turret.position.y = 0.95;
  turret.add(spawn('tank_turret'));
  root.add(body, turret);
  paint(root, TEAM[tank.team]);
  // health bar floating above the tank, always facing the camera
  const bar = new THREE.Group();
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.32), new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.7, depthTest: false }));
  const fg = new THREE.Mesh(new THREE.PlaneGeometry(2.24, 0.2), new THREE.MeshBasicMaterial({ color: tank.team === 'player' ? 0x6be05a : 0xff5a3c, transparent: true, depthTest: false }));
  fg.position.z = 0.01;
  bg.renderOrder = 10; fg.renderOrder = 11;
  bar.add(bg, fg);
  bar.position.y = 3.2;
  world.add(root, bar);
  return { root, turret, bar, fg, dead: false };
}

function makeObstacleView(o) {
  const obj = spawn(o.type);
  obj.position.set(o.x, 0, o.z);
  if (o.type === 'wall' && o.hd > o.hw) obj.rotation.y = Math.PI / 2;
  if (o.type === 'rock') obj.rotation.y = (o.x * 7 + o.z * 13) % 6.28;
  world.add(obj);
}

function newGame() {
  if (world) {
    scene.remove(world);
    world.traverse(o => { if (o.isMesh && o.material) o.material.dispose?.(); });
  }
  world = new THREE.Group();
  scene.add(world);
  state = createGame(Date.now());
  tankViews = new Map();
  for (const t of [state.player, ...state.enemies]) tankViews.set(t.id, makeTankView(t));
  state.obstacles.forEach(makeObstacleView);
  shellViews = new Map();
  effects = [];
  overlay.hidden = true;
  lastStatus = 'playing';
  camera.position.copy(new THREE.Vector3(state.player.x, 0, state.player.z).add(CAM_OFFSET));
  updateHud();
}

// ---------- effects ----------
const shellGeo = new THREE.SphereGeometry(0.22, 10, 8);
const shellMat = new THREE.MeshStandardMaterial({ color: 0xffe08a, emissive: 0xffaa33, emissiveIntensity: 2 });
const boomGeo = new THREE.SphereGeometry(1, 16, 12);

function explosion(x, z, size, color = 0xffaa33, y = 1) {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false });
  const m = new THREE.Mesh(boomGeo, mat);
  m.position.set(x, y, z);
  world.add(m);
  effects.push({ mesh: m, age: 0, life: 0.45, size });
}

function wreck(view) {
  view.dead = true;
  view.bar.visible = false;
  view.root.traverse(o => { if (o.isMesh) { o.material.color.multiplyScalar(0.25); } });
  view.turret.rotation.z = 0.25; // knocked barrel
  // lingering smoke
  for (let i = 0; i < 3; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0x333333, transparent: true, opacity: 0.6, depthWrite: false });
    const m = new THREE.Mesh(boomGeo, mat);
    m.position.copy(view.root.position).add(new THREE.Vector3(0, 1.5 + i, 0));
    world.add(m);
    effects.push({ mesh: m, age: -i * 0.25, life: 2.5, size: 1.2, smoke: true });
  }
}

function updateEffects(dt) {
  effects = effects.filter(e => {
    e.age += dt;
    if (e.age < 0) { e.mesh.visible = false; return true; }
    e.mesh.visible = true;
    const t = e.age / e.life;
    if (t >= 1) { world.remove(e.mesh); e.mesh.material.dispose(); return false; }
    e.mesh.scale.setScalar(e.size * (0.4 + t));
    e.mesh.material.opacity = (e.smoke ? 0.6 : 0.9) * (1 - t);
    if (e.smoke) e.mesh.position.y += dt * 1.5;
    return true;
  });
}

// ---------- input ----------
const keys = new Set();
addEventListener('keydown', e => {
  keys.add(e.code);
  if (e.code === 'KeyR') newGame();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); mouseDown = false; });
let mouseDown = false;
const mouse = new THREE.Vector2();
renderer.domElement.addEventListener('pointerdown', e => { if (e.button === 0) mouseDown = true; });
addEventListener('pointerup', e => { if (e.button === 0) mouseDown = false; });
addEventListener('pointermove', e => {
  mouse.x = (e.clientX / innerWidth) * 2 - 1;
  mouse.y = -(e.clientY / innerHeight) * 2 + 1;
});
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const raycaster = new THREE.Raycaster();
const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1); // y = 1
const aimPoint = new THREE.Vector3();

// ---------- HUD ----------
const overlay = document.getElementById('overlay');
const hpFill = document.getElementById('hp-fill');
const enemyCount = document.getElementById('enemy-count');
document.getElementById('restart').addEventListener('click', newGame);
let lastStatus = 'playing';

function updateHud() {
  const p = state.player;
  const pct = (p.hp / p.maxHp) * 100;
  hpFill.style.width = pct + '%';
  hpFill.classList.toggle('low', pct <= 30);
  enemyCount.textContent = state.enemies.filter(e => e.alive).length;
}

function showResult(status) {
  document.getElementById('result').textContent = status === 'won' ? 'Victory!' : 'Tank Destroyed';
  document.getElementById('result-sub').textContent = status === 'won'
    ? `All enemy tanks destroyed with ${state.player.hp} armor left.`
    : 'The enemy got you this time.';
  overlay.hidden = false;
}

// ---------- main loop ----------
const timer = new THREE.Timer();
const camTarget = new THREE.Vector3();

function frame(now) {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.05);
  const s = state;

  if (s.status === 'playing') {
    s.time += dt;
    const p = s.player;
    const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const turn = (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0);
    moveTank(s, p, fwd, turn, dt);

    raycaster.setFromCamera(mouse, camera);
    if (raycaster.ray.intersectPlane(aimPlane, aimPoint)) p.turret = angleTo(p.x, p.z, aimPoint.x, aimPoint.z);

    const fired = [];
    if (mouseDown) { const sh = tryFire(s, p, s.time); if (sh) fired.push(sh); }
    const before = s.shells.length;
    updateEnemies(s, dt, s.time);
    fired.push(...s.shells.slice(before));
    for (const sh of fired) explosion(sh.x, sh.z, 0.5, 0xfff0a0, 1.25); // muzzle flash

    for (const ev of updateShells(s, dt)) {
      if (ev.type === 'hit') explosion(ev.x, ev.z, 1.1);
      else if (ev.type === 'wall') explosion(ev.x, ev.z, 0.8, 0xd9c7a0);
      else if (ev.type === 'kill') { explosion(ev.x, ev.z, 3.2, 0xff7a22); wreck(tankViews.get(ev.target.id)); }
    }
    updateStatus(s);
    updateHud();
  }

  // sync tanks
  for (const t of [s.player, ...s.enemies]) {
    const v = tankViews.get(t.id);
    v.root.position.set(t.x, 0, t.z);
    v.root.rotation.y = t.angle;
    v.turret.rotation.y = t.turret - t.angle;
    v.bar.position.set(t.x, 3.2, t.z);
    v.bar.quaternion.copy(camera.quaternion);
    const f = t.hp / t.maxHp;
    v.fg.scale.x = Math.max(0.001, f);
    v.fg.position.x = -1.12 * (1 - f);
  }
  // sync shells
  const live = new Set();
  for (const sh of s.shells) {
    live.add(sh.id);
    let m = shellViews.get(sh.id);
    if (!m) { m = new THREE.Mesh(shellGeo, shellMat); world.add(m); shellViews.set(sh.id, m); }
    m.position.set(sh.x, 1.25, sh.z);
  }
  for (const [id, m] of shellViews) if (!live.has(id)) { world.remove(m); shellViews.delete(id); }

  updateEffects(dt);

  // camera follows the player
  camTarget.set(s.player.x, 0, s.player.z);
  camera.position.lerp(camTarget.clone().add(CAM_OFFSET), 1 - Math.pow(0.002, dt));
  camera.lookAt(camera.position.clone().sub(CAM_OFFSET));
  sun.position.set(camera.position.x - 20, 40, camera.position.z - 9);
  sun.target.position.set(camera.position.x, 0, camera.position.z - CAM_OFFSET.z);

  if (s.status !== lastStatus) { lastStatus = s.status; if (s.status !== 'playing') setTimeout(() => { if (state === s) showResult(s.status); }, 900); }

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

await Promise.all(['tank_body', 'tank_turret', 'rock', 'wall'].map(loadModel));
document.getElementById('loading').remove();
newGame();
window.__game = { get state() { return state; }, newGame }; // for testing in the console
requestAnimationFrame(frame);
