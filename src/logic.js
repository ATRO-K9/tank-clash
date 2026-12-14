// Pure game rules. No Three.js here, so it can be tested in Node.
// World is the X/Z ground plane. Angle 0 points to +X; positive angle turns toward -Z
// (matches Three.js rotation.y).

export const MAP_HALF = 30;          // map is 60 x 60
export const TANK_RADIUS = 1.6;
export const MAX_HP = 100;
export const SHELL_SPEED = 32;
export const SHELL_LIFE = 1.6;       // seconds
export const SHELL_DAMAGE = 35;      // player shell: enemy dies in 3 hits
export const ENEMY_DAMAGE = 10;      // enemy shell: player survives 10 hits
export const RELOAD_PLAYER = 0.6;
export const RELOAD_ENEMY = 2.2;
export const REGEN_DELAY = 4;        // seconds without damage before armor repairs
export const REGEN_RATE = 6;         // armor per second
export const ENEMY_WAKE = [10, 0, 20]; // e1, e2, e3 join the fight at these times (seconds)
export const ENEMY_SPREAD = 0.14;    // enemy aim wobble (radians)
export const MUZZLE = 3.5;           // distance from tank center to barrel tip
export const ENEMY_RANGE = 20;

export const PLAYER_SPEED = 9;
const PLAYER_TURN = 2.6, PLAYER_FACE_TURN = 7;
const ENEMY_SPEED = 5, ENEMY_TURN = 1.8, ENEMY_TURRET_TURN = 1.1;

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

function makeTank(id, team, x, z, angle) {
  return {
    id, team, x, z, angle, turret: angle,
    hp: MAX_HP, maxHp: MAX_HP, alive: true,
    lastFire: -Infinity, lastHit: -Infinity,
    reload: team === 'player' ? RELOAD_PLAYER : RELOAD_ENEMY,
    ai: team === 'enemy' ? { tx: x, tz: z, retarget: 0, stuck: 0, awake: false, wakeAt: 0 } : null,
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

export function createGame(seed = Date.now()) {
  const game = {
    rand: rng(seed),
    time: 0,
    status: 'playing',
    player: makeTank('p', 'player', 0, 24, Math.PI / 2),
    enemies: [
      makeTank('e1', 'enemy', -18, -22, -Math.PI / 2),
      makeTank('e2', 'enemy', 0, -20, -Math.PI / 2),
      makeTank('e3', 'enemy', 18, -22, -Math.PI / 2),
    ],
    obstacles: makeObstacles(),
    shells: [],
    nextShellId: 1,
  };
  game.enemies.forEach((e, i) => { e.ai.wakeAt = ENEMY_WAKE[i] ?? 0; });
  return game;
}

const allTanks = s => [s.player, ...s.enemies];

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

// forward and turn are -1..1. Returns true if the tank actually moved.
export function moveTank(s, tank, forward, turn, dt) {
  if (!tank.alive) return false;
  const isPlayer = tank.team === 'player';
  const speed = isPlayer ? PLAYER_SPEED : ENEMY_SPEED;
  const tspeed = isPlayer ? PLAYER_TURN : ENEMY_TURN;
  tank.angle = wrap(tank.angle + turn * tspeed * dt);
  return stepTo(s, tank,
    tank.x + dirX(tank.angle) * forward * speed * dt,
    tank.z + dirZ(tank.angle) * forward * speed * dt);
}

// Easy screen-style driving for the player: (ix, iz) is the wanted direction on the ground
// (+x = screen right, -z = screen up). The tank moves that way at once and its body swings
// round to face it, reversing instead of spinning when the wanted way is behind it.
export function driveTank(s, tank, ix, iz, dt) {
  if (!tank.alive) return false;
  const len = Math.hypot(ix, iz);
  if (len < 1e-6) return false;
  const nx = ix / len, nz = iz / len;
  const want = angleTo(0, 0, nx, nz);
  let diff = wrap(want - tank.angle);
  if (Math.abs(diff) > Math.PI / 2 + 0.2) diff = wrap(diff + Math.PI); // drive backwards
  const step = PLAYER_FACE_TURN * dt;
  tank.angle = wrap(tank.angle + Math.max(-step, Math.min(step, diff)));
  return stepTo(s, tank, tank.x + nx * PLAYER_SPEED * dt, tank.z + nz * PLAYER_SPEED * dt);
}

// Move a tank toward (x, z), blocked by obstacles, other tanks and the map edge.
function stepTo(s, tank, x, z) {
  const ox = tank.x, oz = tank.z;
  // other tanks (alive or wrecks) block like rocks
  const others = allTanks(s).filter(t => t !== tank)
    .map(t => ({ type: 'rock', x: t.x, z: t.z, r: TANK_RADIUS }));
  ({ x, z } = resolve(x, z, TANK_RADIUS, others.concat(s.obstacles)));
  ({ x, z } = resolve(x, z, TANK_RADIUS, s.obstacles)); // walls win over tank overlap
  tank.x = x; tank.z = z;
  return Math.hypot(x - ox, z - oz) > 1e-4;
}

export function tryFire(s, tank, now, spread = 0) {
  if (!tank.alive || s.status !== 'playing') return null;
  if (now - tank.lastFire < tank.reload) return null;
  tank.lastFire = now;
  const a = tank.turret + (spread ? (s.rand() * 2 - 1) * spread : 0);
  const shell = {
    id: s.nextShellId++, owner: tank.id, team: tank.team,
    x: tank.x + dirX(tank.turret) * MUZZLE,
    z: tank.z + dirZ(tank.turret) * MUZZLE,
    vx: dirX(a) * SHELL_SPEED,
    vz: dirZ(a) * SHELL_SPEED,
    life: SHELL_LIFE,
  };
  s.shells.push(shell);
  return shell;
}

function pointBlocked(x, z, obstacles) {
  for (const o of obstacles) {
    if (o.type === 'rock') { if (Math.hypot(x - o.x, z - o.z) < o.r) return true; }
    else if (Math.abs(x - o.x) <= o.hw && Math.abs(z - o.z) <= o.hd) return true;
  }
  return false;
}

// Moves shells in small sub-steps. Returns events: {type:'hit'|'kill'|'wall'|'expire', x, z, target?}
export function updateShells(s, dt) {
  const events = [];
  const keep = [];
  for (const sh of s.shells) {
    let done = false;
    const steps = Math.max(1, Math.ceil((SHELL_SPEED * dt) / 0.4));
    const sdt = dt / steps;
    for (let i = 0; i < steps && !done; i++) {
      sh.x += sh.vx * sdt; sh.z += sh.vz * sdt; sh.life -= sdt;
      if (Math.abs(sh.x) > MAP_HALF || Math.abs(sh.z) > MAP_HALF || sh.life <= 0) {
        events.push({ type: 'expire', x: sh.x, z: sh.z }); done = true; break;
      }
      if (pointBlocked(sh.x, sh.z, s.obstacles)) {
        events.push({ type: 'wall', x: sh.x, z: sh.z }); done = true; break;
      }
      for (const t of allTanks(s)) {
        if (!t.alive || t.id === sh.owner || t.team === sh.team) continue;
        if (Math.hypot(sh.x - t.x, sh.z - t.z) < TANK_RADIUS) {
          t.hp = Math.max(0, t.hp - (sh.team === 'player' ? SHELL_DAMAGE : ENEMY_DAMAGE));
          t.lastHit = s.time;
          if (t.ai) t.ai.awake = true; // a hit always wakes an enemy
          events.push({ type: 'hit', x: sh.x, z: sh.z, target: t });
          if (t.hp === 0) { t.alive = false; events.push({ type: 'kill', x: t.x, z: t.z, target: t }); }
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

export function updateEnemies(s, dt, now) {
  const p = s.player;
  for (const e of s.enemies) {
    if (!e.alive) continue;
    const ai = e.ai;
    const dist = Math.hypot(p.x - e.x, p.z - e.z);
    const engaged = p.alive && dist < ENEMY_RANGE;
    if (!ai.awake && (s.time >= ai.wakeAt || engaged)) ai.awake = true;
    if (!ai.awake) continue; // waiting for its turn

    // pick a new place to drive to
    ai.retarget -= dt;
    if (ai.retarget <= 0 || Math.hypot(ai.tx - e.x, ai.tz - e.z) < 2 || ai.stuck > 0.8) {
      ai.retarget = 3 + s.rand() * 3;
      ai.stuck = 0;
      if (engaged) {
        // circle the player at a middle distance
        const a = s.rand() * Math.PI * 2, r = 9 + s.rand() * 6;
        ai.tx = p.x + Math.cos(a) * r; ai.tz = p.z + Math.sin(a) * r;
      } else {
        // hunt: head toward the player's area, with some spread
        const lim = MAP_HALF - 4;
        ai.tx = Math.max(-lim, Math.min(lim, p.x + (s.rand() * 2 - 1) * 12));
        ai.tz = Math.max(-lim, Math.min(lim, p.z + (s.rand() * 2 - 1) * 12));
      }
    }

    // drive: turn toward the target, slow down while turning hard
    const want = angleTo(e.x, e.z, ai.tx, ai.tz);
    const diff = wrap(want - e.angle);
    const turn = Math.max(-1, Math.min(1, diff * 2));
    const fwd = Math.abs(diff) > 1.2 ? 0.2 : 1;
    const moved = moveTank(s, e, fwd, turn, dt);
    if (!moved && fwd > 0) ai.stuck += dt; else ai.stuck = 0;

    // aim turret: at the player when engaged, else forward
    const aim = engaged ? angleTo(e.x, e.z, p.x, p.z) : e.angle;
    const tdiff = wrap(aim - e.turret);
    const step = ENEMY_TURRET_TURN * dt;
    e.turret = wrap(e.turret + Math.max(-step, Math.min(step, tdiff)));

    if (engaged && Math.abs(tdiff) < 0.12 && lineOfSight(s, e.x, e.z, p.x, p.z)) {
      tryFire(s, e, now, ENEMY_SPREAD);
    }
  }
}

// Player armor slowly repairs after a few seconds without being hit.
export function updatePlayer(s, dt) {
  const p = s.player;
  if (p.alive && p.hp < p.maxHp && s.time - p.lastHit >= REGEN_DELAY) {
    p.hp = Math.min(p.maxHp, p.hp + REGEN_RATE * dt);
  }
}

export function updateStatus(s) {
  if (s.status !== 'playing') return s.status;
  if (!s.player.alive) s.status = 'lost';
  else if (s.enemies.every(e => !e.alive)) s.status = 'won';
  return s.status;
}
