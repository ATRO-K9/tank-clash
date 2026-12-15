import { makeObstacles, validMap } from './maps.js';
// Pure game rules. No Three.js here, so it can be tested in Node.
// World is the X/Z ground plane. Angle 0 points to +X; positive angle turns toward -Z
// (matches Three.js rotation.y). The camera looks toward -Z, so -Z is "up the screen".

export const MAP_HALF = 30;          // map is 60 x 60
export const TANK_RADIUS = 1.6;      // player tank; enemies scale this by their size
export const MAX_MOVE_RADIUS = 1.8;  // big tanks collide as if this wide, so they fit through every gap
export const MAX_HP = 100;
export const SHELL_LIFE = 1.6;       // seconds
export const MUZZLE = 3.5;           // distance from tank center to barrel tip (size 1)
export const WAVE_HEAL = 20;         // armor given back after each cleared wave
export const SPLASH_SHARE = 0.5;     // splash hits do this share of the shell damage

// Player starting stats. Upgrades change the copy on the player tank.
export const PLAYER_BASE = {
  hp: 100, speed: 9, reload: 0.6, damage: 35, shellSpeed: 32,
  multishot: 1, multiSpread: 0.09, splash: 0, armor: 0,
  regenRate: 3, regenDelay: 5, crit: 0.1, heatPerShot: 32,
};
// Player weapons. Numbers multiply the tank's own stats, so upgrades help every weapon.
export const WEAPONS = {
  cannon: { name: 'Cannon',       reload: 1,    damage: 1,    speed: 1,    life: 1,   heat: 1,    spread: 0,    splash: 1, splashAdd: 0 },
  mg:     { name: 'Machine Gun',  reload: 0.16, damage: 0.26, speed: 1.35, life: 0.6, heat: 0.2,  spread: 0.07, splash: 0, splashAdd: 0, size: 0.5 },
  mortar: { name: 'Mortar',       reload: 1.9,  damage: 1.8,  heat: 1.15, mortar: true, range: [7, 36], blast: 3.6 },
  heavy:  { name: 'Heavy Cannon', reload: 2.3,  damage: 3,    speed: 1.55, life: 1.3, heat: 2.1,  spread: 0,    splash: 1, splashAdd: 1, pierce: 2, size: 1.7 },
};
export const WEAPON_IDS = Object.keys(WEAPONS);
export const SWITCH_TIME = 0.35; // seconds to change weapon
const NO_WEAPON = WEAPONS.cannon; // enemy tanks fire like a plain cannon

export function setWeapon(s, tank, id) {
  if (!WEAPONS[id] || tank.weapon === id || !tank.alive) return false;
  tank.weapon = id;
  tank.switchUntil = s.time + SWITCH_TIME;
  return true;
}
// seconds between shots right now
export function fireDelay(s, tank) {
  const w = WEAPONS[tank.weapon] || NO_WEAPON;
  return tank.reload * w.reload * (tank.overdriveUntil > s.time ? 0.35 : 1) * (tank.rapidUntil > s.time ? 0.5 : 1);
}

// Gun heat: every shot adds heat; at 100 the gun locks until it cools right down.
export const HEAT_COOL = 26;          // heat lost per second
export const OVERHEAT_COOL = 45;      // heat lost per second while locked
// Hull armor by where a shell lands. Front is strong, rear is weak: flank your targets.
export const FACING = { front: 0.6, side: 1, rear: 1.6 };
export const PLAYER_FACING = { front: 0.8, side: 1, rear: 1.3 };
// Difficulty multiplies enemy armor and damage.
export const DIFFICULTY = {
  normal: { name: 'Normal', hp: 1, dmg: 1 },
  hard:   { name: 'Hard',   hp: 1.25, dmg: 1.2 },
  brutal: { name: 'Brutal', hp: 1.6, dmg: 1.45 },
};
export const COMBO_WINDOW = 3.5;     // seconds between kills to keep a combo going
export const OVERDRIVE_TIME = 6;     // seconds Overdrive lasts
export const BUFF_TIME = 7;          // seconds a Rapid Fire / Power pickup lasts
export const PICKUP_LIFE = 12;       // seconds a dropped pickup stays on the ground
export const PICKUPS = {
  repair: { name: 'REPAIR KIT',  color: '#4be38a' },
  rapid:  { name: 'RAPID FIRE',  color: '#ffd23a' },
  power:  { name: 'POWER SHELLS', color: '#ff5a3d' },
  charge: { name: 'OVERDRIVE CELL', color: '#35d0ff' },
};
// kept for older code/tests
export const SHELL_DAMAGE = PLAYER_BASE.damage;
export const RELOAD_PLAYER = PLAYER_BASE.reload;
export const PLAYER_SPEED = PLAYER_BASE.speed;
export const REGEN_DELAY = PLAYER_BASE.regenDelay;
export const REGEN_RATE = PLAYER_BASE.regenRate;

// Enemy types. keep = [min, max] distance it likes to fight from.
export const ENEMY_TYPES = {
  scout:   { name: 'Scout',   hp: 55,  speed: 8.5, turn: 3.0, turretTurn: 2.2, reload: 1.2, damage: 7,  range: 16, keep: [5, 9],   spread: 0.16, shellSpeed: 30, size: 0.8,  score: 50 },
  trooper: { name: 'Trooper', hp: 100, speed: 5.5, turn: 2.0, turretTurn: 1.5, reload: 1.8, damage: 12, range: 20, keep: [9, 15],  spread: 0.14, shellSpeed: 32, size: 1,    score: 100 },
  heavy:   { name: 'Heavy',   hp: 260, speed: 3.6, turn: 1.3, turretTurn: 1.0, reload: 2.6, damage: 20, range: 18, keep: [6, 11],  spread: 0.10, shellSpeed: 28, size: 1.25, score: 250, front: 0.3 },
  sniper:  { name: 'Sniper',  hp: 70,  speed: 4.5, turn: 1.6, turretTurn: 1.0, reload: 3.0, damage: 22, range: 32, keep: [18, 26], spread: 0.03, shellSpeed: 48, size: 0.95, score: 200 },
  boss:    { name: 'Boss',    hp: 1100, speed: 3.0, turn: 1.0, turretTurn: 1.1, reload: 1.9, damage: 14, range: 24, keep: [9, 14],  spread: 0.08, shellSpeed: 30, size: 1.45, score: 1500, multishot: 3, multiSpread: 0.22, front: 0.35 },
  // lobs shells over cover at where you are standing: a red circle shows where it will land
  mortar:  { name: 'Mortar',  hp: 80,  speed: 4,   turn: 1.6, turretTurn: 1.4, reload: 3.6, damage: 24, range: 36, keep: [17, 25], spread: 0,    shellSpeed: 0,  size: 0.95, score: 250, indirect: true, blast: 3.2 },
  // repairs nearby enemies; kill it first
  medic:   { name: 'Medic',   hp: 90,  speed: 5.5, turn: 2.0, turretTurn: 1.2, reload: 2.6, damage: 6,  range: 16, keep: [12, 18], spread: 0.15, shellSpeed: 30, size: 0.9,  score: 300, heal: 16, healRange: 11 },
};
export const ENEMY_DAMAGE = ENEMY_TYPES.trooper.damage;

// Enemies in each wave, in the order they join the fight.
// The first 10 are hand-made; after that waves are generated and never end.
export const WAVES = [
  ['trooper', 'scout', 'trooper', 'trooper'],
  ['scout', 'trooper', 'scout', 'trooper', 'scout'],
  ['trooper', 'scout', 'mortar', 'trooper', 'scout', 'trooper'],
  ['heavy', 'medic', 'trooper', 'scout', 'heavy', 'trooper'],
  ['scout', 'trooper', 'boss', 'medic', 'scout', 'trooper'],
  ['trooper', 'sniper', 'mortar', 'trooper', 'sniper', 'scout', 'heavy'],
  ['heavy', 'medic', 'sniper', 'heavy', 'trooper', 'mortar', 'scout', 'trooper'],
  ['scout', 'heavy', 'medic', 'sniper', 'heavy', 'mortar', 'trooper', 'sniper', 'heavy'],
  ['heavy', 'sniper', 'medic', 'heavy', 'mortar', 'scout', 'heavy', 'mortar', 'trooper', 'scout'],
  ['scout', 'heavy', 'medic', 'boss', 'mortar', 'heavy', 'sniper', 'medic', 'trooper', 'boss'],
];
const MIX = ['scout', 'scout', 'trooper', 'trooper', 'heavy', 'sniper', 'mortar', 'medic'];
export function waveList(wave, rand = Math.random) {
  if (wave <= WAVES.length) return WAVES[wave - 1];
  const n = Math.min(16, 8 + Math.floor((wave - 10) * 0.7));
  const list = Array.from({ length: n }, () => MIX[Math.floor(rand() * MIX.length)]);
  const bosses = wave % 5 === 0 ? 1 + Math.floor((wave - 10) / 10) : 0;
  for (let b = 0; b < bosses; b++) list.splice(2 + b * 3, 0, 'boss');
  return list;
}
export const waveHp = wave => 1 + 0.09 * (wave - 1);      // enemy armor grows each wave
export const waveDmg = wave => 1 + 0.05 * (wave - 1);     // and they hit harder
export const WAVE_COUNTDOWN = 2.5;               // seconds before the first enemy of a wave moves
export const wakeGap = wave => Math.max(0.8, 3.2 - wave * 0.25); // seconds between enemies joining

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
  { id: 'cooling', name: 'Coolant System',    desc: 'Gun heats up 20% slower',         max: 3, apply: p => { p.heatPerShot *= 0.8; } },
  { id: 'crit',    name: 'Targeting AI',      desc: '+10% chance of a 2.5x CRIT hit',  max: 4, apply: p => { p.crit += 0.1; } },
  { id: 'vamp',    name: 'Salvage Rig',       desc: 'Each kill repairs 8 armor',       max: 3, apply: p => { p.vamp += 8; } },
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

export function makePlayer(x, z, angle) {
  const b = PLAYER_BASE;
  return {
    id: 'p', team: 'player', kind: 'player', size: 1, r: TANK_RADIUS, moveR: TANK_RADIUS,
    x, z, angle, turret: angle,
    hp: b.hp, maxHp: b.hp, alive: true, lastFire: -Infinity, lastHit: -Infinity,
    speed: b.speed, turn: 2.6, reload: b.reload, damage: b.damage, shellSpeed: b.shellSpeed,
    multishot: b.multishot, multiSpread: b.multiSpread, splash: b.splash, armor: b.armor,
    regenRate: b.regenRate, regenDelay: b.regenDelay, crit: b.crit, vamp: 0,
    heat: 0, overheated: false, heatPerShot: b.heatPerShot, facing: PLAYER_FACING,
    charge: 0, overdriveUntil: -1, rapidUntil: -1, powerUntil: -1,
    weapon: 'cannon', switchUntil: -1,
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
    facing: { ...FACING, front: t.front ?? FACING.front },
    indirect: !!t.indirect, blast: t.blast || 0, heal: t.heal || 0, healRange: t.healRange || 0, healing: [],
    ai: { tx: x, tz: z, retarget: 0, stuck: 0, awake: false, wakeAt: 0 },
  };
}

// Fixed map layout. Boxes ('wall' shape): axis-aligned, hw/hd = half sizes.
// Circles ('rock' shape): radius r. `model` says which 3D model to show.
// Places enemies can appear: the red staging zone at the top, then the top corners of the sides.
export const SPAWN_POINTS = [];
for (const z of [-25.5, -21]) for (let x = -24; x <= 24; x += 4.8) SPAWN_POINTS.push([x, z]);
for (const z of [-16, -11]) for (const x of [-26.5, 26.5]) SPAWN_POINTS.push([x, z]);

export function createGame(seed = Date.now(), difficulty = 'normal', map = 'base') {
  const s = {
    map: validMap(map),
    difficulty: DIFFICULTY[difficulty] ? difficulty : 'normal',
    strikes: [], nextStrikeId: 1,
    rand: rng(seed),
    time: 0,
    status: 'playing',       // 'playing' | 'won' | 'lost'
    phase: 'fight',          // 'fight' | 'upgrade'
    wave: 0,
    waveStart: 0,
    score: 0,
    kills: 0,
    combo: 0, lastKill: -Infinity, bestCombo: 0,
    pickups: [], nextPickupId: 1,
    offer: [], rarity: {},               // upgrade ids offered between waves
    upgrades: {},            // id -> times taken
    player: makePlayer(0, 24, Math.PI / 2),
    enemies: [],
    obstacles: makeObstacles(map),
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
  s.pickups = [];
  s.strikes = [];
  const list = waveList(s.wave, s.rand);
  const gap = wakeGap(s.wave);
  // try spawn points in a shuffled order so waves look different
  const points = SPAWN_POINTS.map(p => [p, s.rand()]).sort((a, b) => a[1] - b[1]).map(p => p[0]);
  list.forEach((kind, i) => {
    const r = TANK_RADIUS * ENEMY_TYPES[kind].size;
    const spot = points.find(([x, z]) => isFree(s, x, z, r) && Math.hypot(x - s.player.x, z - s.player.z) > 14)
      ?? points.find(([x, z]) => isFree(s, x, z, r))
      ?? points[i % points.length];
    const e = makeEnemy('e' + s.nextEnemyId++, kind, spot[0], spot[1]);
    const d = DIFFICULTY[s.difficulty];
    e.hp = e.maxHp = e.maxHp * waveHp(s.wave) * d.hp;
    e.damage *= waveDmg(s.wave) * d.dmg;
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
  const speed = tank.speed * (tank.overdriveUntil > s.time ? 1.35 : 1);
  return stepTo(s, tank, tank.x + nx * speed * dt, tank.z + nz * speed * dt);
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
// Fire the tank's weapon. aimDist (mortar only): how far away to drop the shell.
export function tryFire(s, tank, now, spread = 0, aimDist = null) {
  if (!tank.alive || s.status !== 'playing' || s.phase !== 'fight') return null;
  const w = WEAPONS[tank.weapon] || NO_WEAPON;
  const od = tank.overdriveUntil > s.time;
  if (now - tank.lastFire < fireDelay(s, tank)) return null;
  if (tank.overheated || now < (tank.switchUntil ?? -1)) return null;
  tank.lastFire = now;
  if (tank.heatPerShot && !od) {
    tank.heat += tank.heatPerShot * w.heat;
    if (tank.heat >= 100) { tank.heat = 100; tank.overheated = true; }
  }
  const n = (tank.multishot || 1) + (od ? 2 : 0);
  const power = tank.powerUntil > s.time ? 1.6 : 1;
  let first = null;
  if (w.mortar) { // lobbed shell: lands where you aim, over any wall
    const want = Number.isFinite(aimDist) ? aimDist : (w.range[0] + w.range[1]) / 2;
    const d = Math.max(w.range[0], Math.min(w.range[1], want));
    for (let k = 0; k < n; k++) {
      const a = tank.turret + (k - (n - 1) / 2) * 0.12, dd = d + (k ? (s.rand() - 0.5) * 3 : 0);
      const x = Math.max(-MAP_HALF, Math.min(MAP_HALF, tank.x + dirX(a) * dd));
      const z = Math.max(-MAP_HALF, Math.min(MAP_HALF, tank.z + dirZ(a) * dd));
      const strike = {
        id: s.nextStrikeId++, x, z, sx: tank.x, sz: tank.z, born: s.time, at: s.time + 0.55 + dd * 0.028,
        r: w.blast + (tank.splash || 0) * 0.4 + (od ? 1 : 0), damage: tank.damage * w.damage * power,
        team: tank.team, owner: tank.id,
      };
      if (tank.crit && s.rand() < tank.crit) { strike.crit = true; strike.damage *= 2.5; }
      s.strikes.push(strike);
      first ??= strike;
    }
    return first;
  }
  const wobble = (spread ? (s.rand() * 2 - 1) * spread : 0) + (w.spread ? (s.rand() * 2 - 1) * w.spread : 0);
  const muzzle = MUZZLE * (tank.size || 1);
  for (let k = 0; k < n; k++) {
    const a = tank.turret + wobble + (k - (n - 1) / 2) * (tank.multiSpread || 0);
    const speed = (tank.shellSpeed || PLAYER_BASE.shellSpeed) * w.speed;
    const shell = {
      id: s.nextShellId++, owner: tank.id, team: tank.team,
      x: tank.x + dirX(tank.turret) * muzzle,
      z: tank.z + dirZ(tank.turret) * muzzle,
      vx: dirX(a) * speed, vz: dirZ(a) * speed,
      damage: tank.damage * w.damage * power, splash: ((tank.splash || 0) + (od ? 2 : 0)) * w.splash + w.splashAdd,
      life: SHELL_LIFE * w.life,
    };
    if (w.pierce) { shell.pierce = w.pierce; shell.hits = []; }
    if (w.size) shell.size = w.size;
    if (tank.crit && s.rand() < tank.crit) { shell.crit = true; shell.damage *= 2.5; }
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
// Which side of tank t a shell coming from (fx, fz) hits: 'front' | 'side' | 'rear'.
export function hitSide(t, fx, fz) {
  const d = Math.abs(wrap(angleTo(t.x, t.z, fx, fz) - t.angle));
  return d < 0.9 ? 'front' : d > 2.25 ? 'rear' : 'side';
}

function damageTank(s, t, amount, events, x, z, splash = false, crit = false, side = null) {
  if (!t.alive) return;
  const shield = t.overdriveUntil > s.time ? 0.5 : 1;
  const face = side && t.facing ? t.facing[side] : 1;
  const dealt = amount * (1 - (t.armor || 0)) * shield * face;
  t.hp = Math.max(0, t.hp - dealt);
  if (t.hp < 1e-9) t.hp = 0;
  t.lastHit = s.time;
  if (t.ai) t.ai.awake = true; // a hit always wakes an enemy
  events.push({ type: 'hit', x, z, target: t, splash, crit, side, amount: dealt });
  const p = s.player;
  if (s.duel) { // 1v1: the other tank charges its Overdrive by dealing damage
    const o = t === s.player ? s.enemies[0] : s.player;
    if (o.overdriveUntil <= s.time) o.charge = Math.min(100, o.charge + dealt * 0.22);
  } else if (t.team === 'enemy' && p.overdriveUntil <= s.time) p.charge = Math.min(100, p.charge + dealt * 0.22);
  if (t.hp === 0) {
    t.alive = false;
    let gained = 0;
    if (t.team === 'enemy' && !s.duel) {
      s.combo = s.time - s.lastKill <= COMBO_WINDOW ? s.combo + 1 : 1;
      s.lastKill = s.time;
      s.bestCombo = Math.max(s.bestCombo, s.combo);
      gained = (t.score || 0) * Math.min(s.combo, 8);
      s.score += gained; s.kills += 1;
      if (p.alive && p.vamp) p.hp = Math.min(p.maxHp, p.hp + p.vamp);
      dropPickup(s, t);
    }
    events.push({ type: 'kill', x: t.x, z: t.z, target: t, combo: s.combo, gained });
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
        if (!t.alive || t.id === sh.owner || t.team === sh.team || sh.hits?.includes(t.id)) continue;
        if (Math.hypot(sh.x - t.x, sh.z - t.z) < t.r) {
          const side = hitSide(t, sh.x - sh.vx * 0.06, sh.z - sh.vz * 0.06);
          damageTank(s, t, sh.damage ?? 10, events, sh.x, sh.z, false, !!sh.crit, side);
          if (sh.pierce > 0) { // heavy shell punches through and keeps going
            sh.pierce--; sh.hits.push(t.id); sh.damage *= 0.7;
            events.push({ type: 'pierce', x: sh.x, z: sh.z });
            continue;
          }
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

    if (e.heal) { // repair nearby friends
      e.healing = [];
      for (const o of s.enemies) {
        if (o === e || !o.alive || !o.ai.awake || o.hp >= o.maxHp) continue;
        if (Math.hypot(o.x - e.x, o.z - e.z) > e.healRange) continue;
        o.hp = Math.min(o.maxHp, o.hp + e.heal * dt);
        e.healing.push(o.id);
      }
    }
    if (e.indirect) { // mortar: no line of sight needed, aims where you are now
      if (engaged && Math.abs(tdiff) < 0.3 && now - e.lastFire >= e.reload) {
        e.lastFire = now;
        const a = s.rand() * Math.PI * 2, off = s.rand() * 1.5;
        s.strikes.push({
          id: s.nextStrikeId++, x: p.x + Math.cos(a) * off, z: p.z + Math.sin(a) * off,
          at: s.time + STRIKE_DELAY, r: e.blast, damage: e.damage, born: s.time,
        });
      }
    } else if (engaged && Math.abs(tdiff) < 0.12 && lineOfSight(s, e.x, e.z, p.x, p.z)) {
      tryFire(s, e, now, e.spread);
    }
  }
}

// Mortar strikes land after a delay and hurt every tank inside the circle (enemies take half).
export const STRIKE_DELAY = 1.7;
export function updateStrikes(s) {
  const events = [];
  s.strikes = s.strikes.filter(k => {
    if (s.time < k.at) return true;
    events.push({ type: 'strike', x: k.x, z: k.z, radius: k.r });
    for (const t of allTanks(s)) {
      if (!t.alive || Math.hypot(t.x - k.x, t.z - k.z) > k.r + t.r * 0.5) continue;
      if (k.team) { if (t.team !== k.team) damageTank(s, t, k.damage, events, t.x, t.z, true, !!k.crit); } // player mortar
      else damageTank(s, t, k.damage * (t.team === 'enemy' ? 0.5 : 1), events, t.x, t.z, true); // enemy mortar
    }
    return false;
  });
  return events;
}

// Destroyed enemies sometimes drop a pickup. Bigger tanks drop more often.
const DROP_CHANCE = { scout: 0.25, trooper: 0.3, sniper: 0.4, heavy: 0.6, boss: 1 };
function dropPickup(s, t) {
  if (s.rand() >= (DROP_CHANCE[t.kind] ?? 0.3)) return;
  const kinds = Object.keys(PICKUPS);
  const kind = kinds[Math.floor(s.rand() * kinds.length)];
  s.pickups.push({ id: s.nextPickupId++, kind, x: t.x, z: t.z, life: PICKUP_LIFE });
}

// Pickups age out; the player collects them by driving over. Returns collected pickups.
export function updatePickups(s, dt) {
  const p = s.player, got = [];
  s.pickups = s.pickups.filter(k => {
    k.life -= dt;
    if (p.alive && Math.hypot(k.x - p.x, k.z - p.z) < p.r + 1.2) {
      if (k.kind === 'repair') p.hp = Math.min(p.maxHp, p.hp + 35);
      else if (k.kind === 'rapid') p.rapidUntil = s.time + BUFF_TIME;
      else if (k.kind === 'power') p.powerUntil = s.time + BUFF_TIME;
      else if (k.kind === 'charge') p.charge = Math.min(100, p.charge + 50);
      got.push(k); return false;
    }
    return k.life > 0;
  });
  return got;
}

// Overdrive: when the meter is full, a few seconds of triple fast fire, speed and half damage taken.
export function activateOverdrive(s) {
  const p = s.player;
  if (!p.alive || s.phase !== 'fight' || p.charge < 100) return false;
  p.charge = 0;
  p.overdriveUntil = s.time + OVERDRIVE_TIME;
  return true;
}

// Player armor slowly repairs after a few seconds without being hit.
export function updatePlayer(s, dt) {
  const p = s.player;
  if (p.heat > 0) {
    p.heat = Math.max(0, p.heat - (p.overheated ? OVERHEAT_COOL : HEAT_COOL) * dt);
    if (p.heat === 0) p.overheated = false;
  }
  if (s.phase === 'fight' && p.alive && p.hp < p.maxHp && s.time - p.lastHit >= p.regenDelay) {
    p.hp = Math.min(p.maxHp, p.hp + p.regenRate * dt);
  }
}

// Pick `n` different upgrades that are not maxed out yet. Each gets a rarity:
// 1 = common, 2 = epic (applied twice), 3 = legendary (applied three times).
export function rollUpgrades(s, n = 3) {
  const open = UPGRADES.filter(u => (s.upgrades[u.id] || 0) < u.max);
  const picks = [];
  s.rarity = {};
  while (picks.length < n && open.length) {
    const u = open.splice(Math.floor(s.rand() * open.length), 1)[0];
    const left = u.max - (s.upgrades[u.id] || 0);
    const roll = s.rand();
    s.rarity[u.id] = u.id === 'repair' ? 1 : Math.min(left, roll < 0.07 ? 3 : roll < 0.27 ? 2 : 1);
    picks.push(u.id);
  }
  return picks;
}

// Call every frame. When a wave is cleared: repair some armor, then offer upgrades.
// Waves never end: survive as long as you can. Returns 'cleared' | null.
export function updateWave(s) {
  if (s.status !== 'playing' || s.phase !== 'fight') return null;
  if (!s.player.alive) return null;
  if (s.enemies.some(e => e.alive)) return null;
  const p = s.player;
  p.hp = Math.min(p.maxHp, p.hp + WAVE_HEAL);
  s.shells = [];
  s.phase = 'upgrade';
  s.offer = rollUpgrades(s, 3);
  return 'cleared';
}

// Player picked an upgrade between waves: apply it and start the next wave.
export function chooseUpgrade(s, id) {
  if (s.phase !== 'upgrade' || !s.offer.includes(id)) return false;
  const u = UPGRADES.find(x => x.id === id);
  const times = s.rarity?.[id] || 1;
  for (let k = 0; k < times; k++) u.apply(s.player);
  s.upgrades[id] = (s.upgrades[id] || 0) + times;
  startWave(s);
  return true;
}

export function updateStatus(s) {
  if (s.status !== 'playing') return s.status;
  if (!s.player.alive) s.status = 'lost';
  return s.status;
}
