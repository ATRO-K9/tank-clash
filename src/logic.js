// Pure game rules. No Three.js here, so it can be tested in Node.
// World is the X/Z ground plane. Angle 0 points to +X; positive angle turns toward -Z
// (matches Three.js rotation.y). The camera looks toward -Z, so -Z is "up the screen".

export const MAP_HALF = 30;          // map is 60 x 60
export const TANK_RADIUS = 1.6;      // player tank; enemies scale this by their size
export const MAX_MOVE_RADIUS = 1.8;  // big tanks collide as if this wide, so they fit through every gap
export const MAX_HP = 100;
export const SHELL_LIFE = 1.6;       // seconds
export const MUZZLE = 3.5;           // distance from tank center to barrel tip (size 1)
export const WAVE_HEAL = 30;         // armor given back after each cleared wave
export const SPLASH_SHARE = 0.5;     // splash hits do this share of the shell damage

// Player starting stats. Upgrades change the copy on the player tank.
export const PLAYER_BASE = {
  hp: 100, speed: 9, reload: 0.6, damage: 35, shellSpeed: 32,
  multishot: 1, multiSpread: 0.09, splash: 0, armor: 0,
  regenRate: 6, regenDelay: 4,
};
// kept for older code/tests
export const SHELL_DAMAGE = PLAYER_BASE.damage;
export const RELOAD_PLAYER = PLAYER_BASE.reload;
export const PLAYER_SPEED = PLAYER_BASE.speed;
export const REGEN_DELAY = PLAYER_BASE.regenDelay;
export const REGEN_RATE = PLAYER_BASE.regenRate;

// Enemy types. keep = [min, max] distance it likes to fight from.
export const ENEMY_TYPES = {
  scout:   { name: 'Scout',   hp: 50,  speed: 7.5, turn: 2.6, turretTurn: 1.7, reload: 1.5, damage: 6,  range: 16, keep: [5, 9],   spread: 0.16, shellSpeed: 30, size: 0.8,  score: 50 },
  trooper: { name: 'Trooper', hp: 100, speed: 5,   turn: 1.8, turretTurn: 1.1, reload: 2.2, damage: 10, range: 20, keep: [9, 15],  spread: 0.14, shellSpeed: 32, size: 1,    score: 100 },
  heavy:   { name: 'Heavy',   hp: 240, speed: 3.2, turn: 1.2, turretTurn: 0.8, reload: 3.0, damage: 16, range: 18, keep: [6, 11],  spread: 0.10, shellSpeed: 28, size: 1.25, score: 250 },
  sniper:  { name: 'Sniper',  hp: 70,  speed: 4,   turn: 1.6, turretTurn: 0.7, reload: 3.6, damage: 18, range: 32, keep: [18, 26], spread: 0.03, shellSpeed: 48, size: 0.95, score: 200 },
  boss:    { name: 'Boss',    hp: 900, speed: 2.8, turn: 1.0, turretTurn: 0.9, reload: 2.4, damage: 12, range: 24, keep: [9, 14],  spread: 0.08, shellSpeed: 30, size: 1.45, score: 1500, multishot: 3, multiSpread: 0.22 },
};
export const ENEMY_DAMAGE = ENEMY_TYPES.trooper.damage;

// Enemies in each wave, in the order they join the fight.
export const WAVES = [
  ['trooper', 'trooper', 'trooper'],
  ['scout', 'trooper', 'scout', 'trooper'],
  ['trooper', 'scout', 'sniper', 'trooper', 'scout'],
  ['heavy', 'scout', 'trooper', 'scout', 'heavy'],
  ['scout', 'boss', 'scout'],
  ['trooper', 'sniper', 'scout', 'trooper', 'sniper', 'scout'],
  ['heavy', 'trooper', 'sniper', 'heavy', 'trooper', 'sniper', 'trooper'],
  ['scout', 'heavy', 'scout', 'sniper', 'heavy', 'scout', 'trooper', 'sniper', 'heavy'],
  ['heavy', 'sniper', 'trooper', 'heavy', 'sniper', 'trooper', 'heavy', 'sniper', 'trooper'],
  ['scout', 'heavy', 'sniper', 'boss', 'scout', 'heavy', 'sniper', 'scout'],
];
export const WAVE_COUNTDOWN = 2.5;               // seconds before the first enemy of a wave moves
export const wakeGap = wave => Math.max(1.6, 4.4 - wave * 0.3); // seconds between enemies joining

// Upgrades offered after each wave. max = how many times it can be taken.
export const UPGRADES = [
  { id: 'damage',  name: 'Heavy Shells',      desc: '+25% shell damage',               max: 5, apply: p => { p.damage *= 1.25; } },
  { id: 'reload',  name: 'Autoloader',        desc: '15% faster reload',               max: 5, apply: p => { p.reload *= 0.85; } },
  { id: 'hp',      name: 'Reactive Armor',    desc: '+25 max armor (and repairs 25)',  max: 5, apply: p => { p.maxHp += 25; p.hp = Math.min(p.maxHp, p.hp + 25); } },
  { id: 'speed',   name: 'Engine Boost',      desc: '+12% move speed',                 max: 4, apply: p => { p.speed *= 1.12; } },
  { id: 'multi',   name: 'Twin Cannon',       desc: '+1 shell per shot',               max: 2, apply: p => { p.multishot += 1; } },
  { id: 'regen',   name: 'Repair Drones',     desc: 'Armor repairs faster and sooner', max: 4, apply: p => { p.regenRate += 4; p.regenDelay = Math.max(1.5, p.regenDelay - 0.75); } },
  { id: 'armor',   name: 'Composite Plating', desc: 'Take 12% less damage',            max: 4, apply: p => { p.armor = Math.min(0.6, p.armor + 0.12); } },
  { id: 'velocity',name: 'Velocity Rounds',   desc: '+25% shell speed',                max: 3, apply: p => { p.shellSpeed *= 1.25; } },
  { id: 'splash',  name: 'Explosive Shells',  desc: 'Shells blast nearby enemies',     max: 3, apply: p => { p.splash += 2.5; } },
  { id: 'repair',  name: 'Field Repair',      desc: 'Repair all armor now',            max: 99, apply: p => { p.hp = p.maxHp; } },
];

// Small seeded random generator so games and tests are repeatable.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const dirX = a => Math.cos(a);
export const dirZ = a => -Math.sin(a);
export const angleTo = (fx, fz, tx, tz) => Math.atan2(-(tz - fz), tx - fx);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

function makePlayer(x, z, angle) {
  const b = PLAYER_BASE;
  return {
    id: 'p', team: 'player', kind: 'player', size: 1, r: TANK_RADIUS, moveR: TANK_RADIUS,
    x, z, angle, turret: angle,
    hp: b.hp, maxHp: b.hp, alive: true, lastFire: -Infinity, lastHit: -Infinity,
    speed: b.speed, turn: 2.6, reload: b.reload, damage: b.damage, shellSpeed: b.shellSpeed,
    multishot: b.multishot, multiSpread: b.multiSpread, splash: b.splash, armor: b.armor,
    regenRate: b.regenRate, regenDelay: b.regenDelay,
    ai: null,
  };
}

export function makeEnemy(id, kind, x, z, angle = -Math.PI / 2) {
  const t = ENEMY_TYPES[kind];
  return {
    id, team: 'enemy', kind, size: t.size, r: TANK_RADIUS * t.size,
    moveR: Math.min(MAX_MOVE_RADIUS, TANK_RADIUS * t.size),
    x, z, angle, turret: angle,
    hp: t.hp, maxHp: t.hp, alive: true, lastFire: -Infinity, lastHit: -Infinity,
    speed: t.speed, turn: t.turn, turretTurn: t.turretTurn, reload: t.reload, damage: t.damage,
    shellSpeed: t.shellSpeed, range: t.range, keep: t.keep, spread: t.spread,
    multishot: t.multishot ?? 1, multiSpread: t.multiSpread ?? 0, splash: 0, armor: 0, score: t.score,
    ai: { tx: x, tz: z, retarget: 0, stuck: 0, awake: false, wakeAt: 0 },
  };
}

// Fixed map layout. Boxes ('wall' shape): axis-aligned, hw/hd = half sizes.
// Circles ('rock' shape): radius r. `model` says which 3D model to show.
function makeObstacles() {
  const B = (x, z, vertical) => vertical          // concrete barrier, 4 x 1
    ? { type: 'wall', model: 'wall', x, z, hw: 0.5, hd: 2 }
    : { type: 'wall', model: 'wall', x, z, hw: 2, hd: 0.5 };
  const C = (x, z, vertical, tint) => vertical    // shipping container, 6 x 2.5
    ? { type: 'wall', model: 'container', x, z, hw: 1.25, hd: 3, tint }
    : { type: 'wall', model: 'container', x, z, hw: 3, hd: 1.25, tint };
  const F = (x, z) => ({ type: 'rock', model: 'fuel_tank', x, z, r: 1.1 });
  return [
    // center bunker
    B(-4, -2, false), B(4, -2, false), B(-6.5, 0.5, true), B(6.5, 0.5, true),
    // near the player spawn
    B(-8, 16, true), B(8, 16, true),
    // mid-field barriers
    B(-12, -4, false), B(12, -4, false),
    // containers
    C(-16, 8, false, 0), C(16, 8, false, 1), C(-20, -8, true, 2), C(20, -8, true, 3), C(0, -13, false, 1),
    // fuel tanks
    F(-22, 18), F(22, 18), F(-25, -2), F(25, -2), F(0, 7), F(-12, -18), F(12, -18), F(5, -26),
  ];
}

// Places enemies can appear: the red staging zone at the top, then the top corners of the sides.
const SPAWN_POINTS = [];
for (const z of [-25.5, -21]) for (let x = -24; x <= 24; x += 4.8) SPAWN_POINTS.push([x, z]);
for (const z of [-16, -11]) for (const x of [-26.5, 26.5]) SPAWN_POINTS.push([x, z]);

export function createGame(seed = Date.now()) {
  const s = {
    rand: rng(seed),
    time: 0,
    status: 'playing',       // 'playing' | 'won' | 'lost'
    phase: 'fight',          // 'fight' | 'upgrade'
    wave: 0,
    waveStart: 0,
    score: 0,
    kills: 0,
    offer: [],               // upgrade ids offered between waves
    upgrades: {},            // id -> times taken
    player: makePlayer(0, 24, Math.PI / 2),
    enemies: [],
    obstacles: makeObstacles(),
    shells: [],
    nextShellId: 1,
    nextEnemyId: 1,
  };
  startWave(s);
  return s;
}

const allTanks = s => [s.player, ...s.enemies];

// Is a circle at (x, z) with radius r free of obstacles, tanks and the map edge?
function isFree(s, x, z, r) {
  if (Math.abs(x) > MAP_HALF - r || Math.abs(z) > MAP_HALF - r) return false;
  for (const o of s.obstacles) {
    if (o.type === 'rock') { if (Math.hypot(x - o.x, z - o.z) < r + o.r + 0.3) return false; }
    else {
      const cx = Math.max(o.x - o.hw, Math.min(x, o.x + o.hw));
      const cz = Math.max(o.z - o.hd, Math.min(z, o.z + o.hd));
      if (Math.hypot(x - cx, z - cz) < r + 0.3) return false;
    }
  }
  for (const t of allTanks(s)) if (Math.hypot(x - t.x, z - t.z) < r + t.r + 0.3) return false;
  return true;
}

// Begin the next wave: clear wrecks, place this wave's enemies (asleep), set their join times.
export function startWave(s) {
  s.wave += 1;
  s.phase = 'fight';
  s.offer = [];
  s.waveStart = s.time;
  s.enemies = s.enemies.filter(e => e.alive);
  s.shells = [];
  const list = WAVES[s.wave - 1] || [];
  const gap = wakeGap(s.wave);
  // try spawn points in a shuffled order so waves look different
  const points = SPAWN_POINTS.map(p => [p, s.rand()]).sort((a, b) => a[1] - b[1]).map(p => p[0]);
  list.forEach((kind, i) => {
    const r = TANK_RADIUS * ENEMY_TYPES[kind].size;
    const spot = points.find(([x, z]) => isFree(s, x, z, r) && Math.hypot(x - s.player.x, z - s.player.z) > 14)
      ?? points.find(([x, z]) => isFree(s, x, z, r))
      ?? points[i % points.length];
    const e = makeEnemy('e' + s.nextEnemyId++, kind, spot[0], spot[1]);
    e.ai.wakeAt = s.time + WAVE_COUNTDOWN + i * gap;
    s.enemies.push(e);
  });
  return list.length;
}

// Push a circle (x, z, r) out of obstacles and map edge. Returns new {x, z}.
function resolve(x, z, r, obstacles) {
  for (const o of obstacles) {
    if (o.type === 'rock') {
      const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz), min = r + o.r;
      if (d < min) {
        const nx = d > 1e-9 ? dx / d : 1, nz = d > 1e-9 ? dz / d : 0;
        x = o.x + nx * min; z = o.z + nz * min;
      }
    } else {
      const cx = Math.max(o.x - o.hw, Math.min(x, o.x + o.hw));
      const cz = Math.max(o.z - o.hd, Math.min(z, o.z + o.hd));
      const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
      if (d < r) {
        if (d > 1e-9) { x = cx + (dx / d) * r; z = cz + (dz / d) * r; }
        else {
          // center inside the box: push out along the shortest side
          const pushes = [
            [o.x - o.hw - r - x, 0], [o.x + o.hw + r - x, 0],
            [0, o.z - o.hd - r - z], [0, o.z + o.hd + r - z],
          ].sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
          x += pushes[0][0]; z += pushes[0][1];
        }
      }
    }
  }
  const lim = MAP_HALF - r;
  return { x: Math.max(-lim, Math.min(lim, x)), z: Math.max(-lim, Math.min(lim, z)) };
}

// Tank-style driving (used by enemies). forward and turn are -1..1.
export function moveTank(s, tank, forward, turn, dt) {
  if (!tank.alive) return false;
  tank.angle = wrap(tank.angle + turn * tank.turn * dt);
  return stepTo(s, tank,
    tank.x + dirX(tank.angle) * forward * tank.speed * dt,
    tank.z + dirZ(tank.angle) * forward * tank.speed * dt);
}

// Easy screen-style driving for the player: (ix, iz) is the wanted direction on the ground
// (+x = screen right, -z = screen up). The tank moves that way at once and its body swings
// round to face it, reversing instead of spinning when the wanted way is behind it.
const FACE_TURN = 7;
export function driveTank(s, tank, ix, iz, dt) {
  if (!tank.alive) return false;
  const len = Math.hypot(ix, iz);
  if (len < 1e-6) return false;
  const nx = ix / len, nz = iz / len;
  const want = angleTo(0, 0, nx, nz);
  let diff = wrap(want - tank.angle);
  if (Math.abs(diff) > Math.PI / 2 + 0.2) diff = wrap(diff + Math.PI); // drive backwards
  const step = FACE_TURN * dt;
  tank.angle = wrap(tank.angle + Math.max(-step, Math.min(step, diff)));
  return stepTo(s, tank, tank.x + nx * tank.speed * dt, tank.z + nz * tank.speed * dt);
}

// Move a tank toward (x, z), blocked by obstacles, other tanks and the map edge.
function stepTo(s, tank, x, z) {
  const ox = tank.x, oz = tank.z;
  // living tanks block each other; wrecks are debris you can drive over
  const others = allTanks(s).filter(t => t !== tank && t.alive)
    .map(t => ({ type: 'rock', x: t.x, z: t.z, r: t.moveR }));
  ({ x, z } = resolve(x, z, tank.moveR, others.concat(s.obstacles)));
  ({ x, z } = resolve(x, z, tank.moveR, s.obstacles)); // walls win over tank overlap
  tank.x = x; tank.z = z;
  return Math.hypot(x - ox, z - oz) > 1e-4;
}

// Fire if reloaded. Fires `multishot` shells fanned out. Returns the first shell or null.
export function tryFire(s, tank, now, spread = 0) {
  if (!tank.alive || s.status !== 'playing' || s.phase !== 'fight') return null;
  if (now - tank.lastFire < tank.reload) return null;
  tank.lastFire = now;
  const n = tank.multishot || 1;
  const wobble = spread ? (s.rand() * 2 - 1) * spread : 0;
  const muzzle = MUZZLE * (tank.size || 1);
  let first = null;
  for (let k = 0; k < n; k++) {
    const a = tank.turret + wobble + (k - (n - 1) / 2) * (tank.multiSpread || 0);
    const speed = tank.shellSpeed || PLAYER_BASE.shellSpeed;
    const shell = {
      id: s.nextShellId++, owner: tank.id, team: tank.team,
      x: tank.x + dirX(tank.turret) * muzzle,
      z: tank.z + dirZ(tank.turret) * muzzle,
      vx: dirX(a) * speed, vz: dirZ(a) * speed,
      damage: tank.damage, splash: tank.splash || 0,
      life: SHELL_LIFE,
    };
    s.shells.push(shell);
    first ??= shell;
  }
  return first;
}

function pointBlocked(x, z, obstacles) {
  for (const o of obstacles) {
    if (o.type === 'rock') { if (Math.hypot(x - o.x, z - o.z) < o.r) return true; }
    else if (Math.abs(x - o.x) <= o.hw && Math.abs(z - o.z) <= o.hd) return true;
  }
  return false;
}

// Apply damage to a tank; pushes 'hit' / 'kill' events and adds score for kills.
function damageTank(s, t, amount, events, x, z, splash = false) {
  if (!t.alive) return;
  const dealt = amount * (1 - (t.armor || 0));
  t.hp = Math.max(0, t.hp - dealt);
  if (t.hp < 1e-9) t.hp = 0;
  t.lastHit = s.time;
  if (t.ai) t.ai.awake = true; // a hit always wakes an enemy
  events.push({ type: 'hit', x, z, target: t, splash, amount: dealt });
  if (t.hp === 0) {
    t.alive = false;
    if (t.team === 'enemy') { s.score += t.score || 0; s.kills += 1; }
    events.push({ type: 'kill', x: t.x, z: t.z, target: t });
  }
}

function explode(s, sh, x, z, events, skip) {
  if (!sh.splash) return;
  events.push({ type: 'blast', x, z, radius: sh.splash });
  for (const t of allTanks(s)) {
    if (!t.alive || t === skip || t.team === sh.team) continue;
    if (Math.hypot(t.x - x, t.z - z) < sh.splash + t.r) damageTank(s, t, sh.damage * SPLASH_SHARE, events, t.x, t.z, true);
  }
}

// Moves shells in small sub-steps.
// Returns events: {type:'hit'|'kill'|'wall'|'blast'|'expire', x, z, target?}
export function updateShells(s, dt) {
  const events = [];
  const keep = [];
  for (const sh of s.shells) {
    let done = false;
    const speed = Math.hypot(sh.vx, sh.vz);
    const steps = Math.max(1, Math.ceil((speed * dt) / 0.4));
    const sdt = dt / steps;
    for (let i = 0; i < steps && !done; i++) {
      sh.x += sh.vx * sdt; sh.z += sh.vz * sdt; sh.life -= sdt;
      if (Math.abs(sh.x) > MAP_HALF || Math.abs(sh.z) > MAP_HALF || sh.life <= 0) {
        events.push({ type: 'expire', x: sh.x, z: sh.z }); done = true; break;
      }
      if (pointBlocked(sh.x, sh.z, s.obstacles)) {
        events.push({ type: 'wall', x: sh.x, z: sh.z });
        explode(s, sh, sh.x, sh.z, events, null);
        done = true; break;
      }
      for (const t of allTanks(s)) {
        if (!t.alive || t.id === sh.owner || t.team === sh.team) continue;
        if (Math.hypot(sh.x - t.x, sh.z - t.z) < t.r) {
          damageTank(s, t, sh.damage ?? 10, events, sh.x, sh.z);
          explode(s, sh, sh.x, sh.z, events, t);
          done = true; break;
        }
      }
    }
    if (!done) keep.push(sh);
  }
  s.shells = keep;
  return events;
}

// True if nothing blocks a straight line between two points.
export function lineOfSight(s, ax, az, bx, bz) {
  const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 0.4);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (pointBlocked(ax + (bx - ax) * t, az + (bz - az) * t, s.obstacles)) return false;
  }
  return true;
}

// Clearance from (x, z) to the nearest obstacle edge.
function obstacleGap(s, x, z) {
  let best = Infinity;
  for (const o of s.obstacles) {
    let d;
    if (o.type === 'rock') d = Math.hypot(x - o.x, z - o.z) - o.r;
    else {
      const cx = Math.max(o.x - o.hw, Math.min(x, o.x + o.hw));
      const cz = Math.max(o.z - o.hd, Math.min(z, o.z + o.hd));
      d = Math.hypot(x - cx, z - cz);
    }
    if (d < best) best = d;
  }
  return best;
}

// Can a tank of radius r drive in a straight line from a to b without hitting cover?
export function pathClear(s, ax, az, bx, bz, r) {
  const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 0.5));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (obstacleGap(s, ax + (bx - ax) * t, az + (bz - az) * t) < r) return false;
  }
  return true;
}

// ---------- route finding (A* on a 1-unit grid) ----------
const CELLS = MAP_HALF * 2;
const cellOf = v => Math.max(0, Math.min(CELLS - 1, Math.floor(v + MAP_HALF)));
const centerOf = i => i - MAP_HALF + 0.5;

// Grid of cells a tank of radius r can stand in (cached per radius; the map never changes).
function navGrid(s, r) {
  s._nav ??= {};
  const key = r.toFixed(2);
  if (s._nav[key]) return s._nav[key];
  const g = new Uint8Array(CELLS * CELLS);
  for (let i = 0; i < CELLS; i++) for (let j = 0; j < CELLS; j++) {
    const x = centerOf(i), z = centerOf(j);
    g[j * CELLS + i] = Math.abs(x) <= MAP_HALF - r && Math.abs(z) <= MAP_HALF - r && obstacleGap(s, x, z) >= r ? 1 : 0;
  }
  return (s._nav[key] = g);
}

// Waypoints from a to b for a tank of radius r, or null if there is no way.
export function findPath(s, r, ax, az, bx, bz) {
  const g = navGrid(s, r);
  const start = cellOf(az) * CELLS + cellOf(ax);
  let goal = cellOf(bz) * CELLS + cellOf(bx);
  if (!g[goal]) { // goal is inside cover: use the nearest open cell
    let best = -1, bd = Infinity;
    for (let k = 0; k < g.length; k++) if (g[k]) {
      const d = Math.hypot(centerOf(k % CELLS) - bx, centerOf((k / CELLS) | 0) - bz);
      if (d < bd) { bd = d; best = k; }
    }
    if (best < 0) return null;
    goal = best;
  }
  const gx = goal % CELLS, gz = (goal / CELLS) | 0;
  const h = k => Math.hypot((k % CELLS) - gx, ((k / CELLS) | 0) - gz);
  const cost = new Float32Array(g.length).fill(Infinity);
  const from = new Int32Array(g.length).fill(-1);
  // binary min-heap of [priority, cell]
  const heap = [];
  const push = item => {
    heap.push(item);
    for (let i = heap.length - 1; i > 0;) {
      const pi = (i - 1) >> 1;
      if (heap[pi][0] <= heap[i][0]) break;
      [heap[pi], heap[i]] = [heap[i], heap[pi]]; i = pi;
    }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
      }
    }
    return top;
  };
  const closed = new Uint8Array(g.length);
  push([h(start), start]);
  cost[start] = 0;
  while (heap.length) {
    const [, cur] = pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goal) break;
    const cx = cur % CELLS, cz = (cur / CELLS) | 0;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if (!dx && !dz) continue;
      const nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= CELLS || nz >= CELLS) continue;
      const n = nz * CELLS + nx;
      if (!g[n]) continue;
      if (dx && dz && (!g[cz * CELLS + nx] || !g[nz * CELLS + cx])) continue; // no corner cutting
      const c = cost[cur] + (dx && dz ? Math.SQRT2 : 1);
      if (c < cost[n]) { cost[n] = c; from[n] = cur; push([c + h(n), n]); }
    }
  }
  if (goal !== start && from[goal] < 0) return null;
  const cells = [];
  for (let k = goal; k !== -1 && k !== start; k = from[k]) cells.push(k);
  cells.reverse();
  const pts = cells.map(k => [centerOf(k % CELLS), centerOf((k / CELLS) | 0)]);
  if (pts.length) pts[pts.length - 1] = g[cellOf(bz) * CELLS + cellOf(bx)] ? [bx, bz] : pts[pts.length - 1];
  // smooth: skip waypoints that can be reached in a straight line
  const out = [];
  let px = ax, pz = az, i = 0;
  while (i < pts.length) {
    let j = pts.length - 1;
    while (j > i && !pathClear(s, px, pz, pts[j][0], pts[j][1], r * 0.95)) j--;
    out.push(pts[j]); [px, pz] = pts[j]; i = j + 1;
  }
  return out;
}

// Choose where an enemy wants to be: a free spot at its favourite distance from the player,
// preferring spots that can see the player.
export const HUNT_AFTER = 15; // seconds without seeing the player before driving straight at them
function pickGoal(s, e) {
  const p = s.player;
  if (s.time - (e.ai.lastSeen ?? s.time) > HUNT_AFTER) return [p.x, p.z];
  const g = navGrid(s, e.moveR);
  const [kmin, kmax] = e.keep;
  let fallback = null;
  for (let tries = 0; tries < 16; tries++) {
    const a = s.rand() * Math.PI * 2, r = kmin + s.rand() * (kmax - kmin);
    const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
    if (Math.abs(x) > MAP_HALF || Math.abs(z) > MAP_HALF || !g[cellOf(z) * CELLS + cellOf(x)]) continue;
    if (lineOfSight(s, x, z, p.x, p.z)) return [x, z];
    fallback ??= [x, z];
  }
  return fallback ?? [p.x, p.z];
}

export function updateEnemies(s, dt, now) {
  if (s.phase !== 'fight') return;
  const p = s.player;
  for (const e of s.enemies) {
    if (!e.alive) continue;
    const ai = e.ai;
    const dist = Math.hypot(p.x - e.x, p.z - e.z);
    const engaged = p.alive && dist < e.range;
    if (!ai.awake && (s.time >= ai.wakeAt || dist < Math.min(e.range, 18))) ai.awake = true;
    if (!ai.awake) continue; // waiting for its turn
    ai.lastSeen ??= s.time;
    if (lineOfSight(s, e.x, e.z, p.x, p.z)) ai.lastSeen = s.time;

    // plan a route to a good spot; re-plan now and then, or when it stops making progress
    ai.retarget -= dt;
    const wp = ai.path?.[0];
    const toWp = wp ? Math.hypot(wp[0] - e.x, wp[1] - e.z) : 0;
    if (wp && toWp < (ai.best ?? Infinity) - 0.05) { ai.best = toWp; ai.stuck = 0; } else ai.stuck += dt;
    if (wp && toWp < 1.2) { ai.path.shift(); ai.best = Infinity; }
    if (ai.retarget <= 0 || !ai.path?.length || ai.stuck > 1.5) {
      ai.retarget = 2.5 + s.rand() * 3;
      ai.stuck = 0; ai.best = Infinity;
      [ai.tx, ai.tz] = pickGoal(s, e);
      ai.path = findPath(s, e.moveR, e.x, e.z, ai.tx, ai.tz) || [];
    }

    // drive toward the next waypoint; slow down while turning hard
    const next = ai.path[0];
    if (next) {
      const want = angleTo(e.x, e.z, next[0], next[1]);
      const diff = wrap(want - e.angle);
      const turn = Math.max(-1, Math.min(1, diff * 2));
      const fwd = Math.abs(diff) > 1.2 ? 0.2 : 1;
      moveTank(s, e, fwd, turn, dt);
    }

    // aim turret: at the player when engaged, else forward
    const aim = engaged ? angleTo(e.x, e.z, p.x, p.z) : e.angle;
    const tdiff = wrap(aim - e.turret);
    const step = e.turretTurn * dt;
    e.turret = wrap(e.turret + Math.max(-step, Math.min(step, tdiff)));

    if (engaged && Math.abs(tdiff) < 0.12 && lineOfSight(s, e.x, e.z, p.x, p.z)) {
      tryFire(s, e, now, e.spread);
    }
  }
}

// Player armor slowly repairs after a few seconds without being hit.
export function updatePlayer(s, dt) {
  const p = s.player;
  if (s.phase === 'fight' && p.alive && p.hp < p.maxHp && s.time - p.lastHit >= p.regenDelay) {
    p.hp = Math.min(p.maxHp, p.hp + p.regenRate * dt);
  }
}

// Pick `n` different upgrades that are not maxed out yet.
export function rollUpgrades(s, n = 3) {
  const open = UPGRADES.filter(u => (s.upgrades[u.id] || 0) < u.max);
  const picks = [];
  while (picks.length < n && open.length) picks.push(open.splice(Math.floor(s.rand() * open.length), 1)[0].id);
  return picks;
}

// Call every frame. When a wave is cleared: repair some armor, then offer upgrades
// (or win after the last wave). Returns 'cleared' | 'won' | null.
export function updateWave(s) {
  if (s.status !== 'playing' || s.phase !== 'fight') return null;
  if (!s.player.alive) return null;
  if (s.enemies.some(e => e.alive)) return null;
  const p = s.player;
  p.hp = Math.min(p.maxHp, p.hp + WAVE_HEAL);
  s.shells = [];
  if (s.wave >= WAVES.length) { s.status = 'won'; return 'won'; }
  s.phase = 'upgrade';
  s.offer = rollUpgrades(s, 3);
  return 'cleared';
}

// Player picked an upgrade between waves: apply it and start the next wave.
export function chooseUpgrade(s, id) {
  if (s.phase !== 'upgrade' || !s.offer.includes(id)) return false;
  const u = UPGRADES.find(x => x.id === id);
  u.apply(s.player);
  s.upgrades[id] = (s.upgrades[id] || 0) + 1;
  startWave(s);
  return true;
}

export function updateStatus(s) {
  if (s.status !== 'playing') return s.status;
  if (!s.player.alive) s.status = 'lost';
  return s.status;
}
