// 1v1 duel rules. Pure logic: runs on the server, tested in Node.
// Two player tanks: tank 0 (team 'player') and tank 1 (team 'enemy'), so shells only hurt the other one.
import {
  createGame, makePlayer, driveTank, tryFire, updateShells, updateStrikes, setWeapon,
  PICKUPS, BUFF_TIME, OVERDRIVE_TIME, HEAT_COOL, OVERHEAT_COOL,
} from './logic.js';

export const DUEL_WINS = 3;          // first to 3 rounds wins (best of 5)
export const COUNTDOWN = 3;          // seconds before a round starts
export const ROUND_BREAK = 3;        // seconds after a round ends
export const PICKUP_EVERY = 7;       // seconds between pickups
export const DUEL_REGEN = 2;         // slow armor repair after 6 s without a hit
const SPAWNS = [[0, 24, Math.PI / 2], [0, -24, -Math.PI / 2]];
export const PICKUP_SPOTS = [[0, 3], [-14, 2], [14, 2], [-22, -14], [22, 14], [-20, 22], [20, -22]];

function placeTanks(s) {
  const flip = s.round % 2 === 0; // swap ends every round
  s.tanks.forEach((t, i) => {
    const [x, z, a] = SPAWNS[flip ? 1 - i : i];
    const fresh = makePlayer(x, z, a);
    Object.assign(t, fresh, { id: t.id, team: t.team, weapon: t.weapon || 'cannon' });
  });
}

export function createDuel(seed = Date.now(), map = 'base') {
  const s = createGame(seed, 'normal', map);
  s.duel = true;
  const a = makePlayer(0, 0, 0), b = makePlayer(0, 0, 0);
  b.id = 'q'; b.team = 'enemy';
  s.player = a; s.enemies = [b];
  s.tanks = [a, b];
  s.strikes = []; s.pickups = []; s.shells = [];
  s.round = 1; s.wins = [0, 0]; s.winner = -1;
  s.status = 'playing';
  s.phase = 'countdown'; s.phaseEnd = s.time + COUNTDOWN;
  s.nextPickupAt = s.time + COUNTDOWN + PICKUP_EVERY;
  placeTanks(s);
  return s;
}

const blank = { ix: 0, iz: 0, aim: null, fire: false, od: false };

// Advance the duel by dt. inputs = [input for tank 0, input for tank 1].
// Returns events for effects: fire, hit, kill, wall, blast, pickup, start, round, over.
export function stepDuel(s, inputs, dt) {
  const events = [];
  if (s.status !== 'playing') return events;
  s.time += dt;
  const [a, b] = s.tanks;

  if (s.phase === 'countdown') {
    s.tanks.forEach((t, i) => { const inp = inputs[i] || blank; if (inp.aim != null) t.turret = inp.aim; });
    if (s.time >= s.phaseEnd) { s.phase = 'fight'; events.push({ type: 'start' }); }
    return events;
  }
  if (s.phase === 'roundover') {
    if (s.time >= s.phaseEnd) {
      s.round += 1;
      placeTanks(s);
      s.shells = []; s.pickups = []; s.strikes = [];
      s.phase = 'countdown'; s.phaseEnd = s.time + COUNTDOWN;
      s.nextPickupAt = s.time + COUNTDOWN + PICKUP_EVERY;
    }
    return events;
  }

  // fight
  s.tanks.forEach((t, i) => {
    const inp = inputs[i] || blank;
    driveTank(s, t, inp.ix || 0, inp.iz || 0, dt);
    if (inp.aim != null && Number.isFinite(inp.aim)) t.turret = inp.aim;
    if (inp.od && t.alive && t.charge >= 100) {
      t.charge = 0; t.overdriveUntil = s.time + OVERDRIVE_TIME;
      events.push({ type: 'overdrive', tank: i });
    }
    if (inp.w) setWeapon(s, t, inp.w);
    if (inp.fire && tryFire(s, t, s.time, 0, inp.ad)) events.push({ type: 'fire', tank: i, weapon: t.weapon });
    if (t.heat > 0) {
      t.heat = Math.max(0, t.heat - (t.overheated ? OVERHEAT_COOL : HEAT_COOL) * dt);
      if (t.heat === 0) t.overheated = false;
    }
    if (t.alive && t.hp < t.maxHp && s.time - t.lastHit >= 6) t.hp = Math.min(t.maxHp, t.hp + DUEL_REGEN * dt);
  });

  for (const ev of updateShells(s, dt)) events.push(ev);
  for (const ev of updateStrikes(s)) events.push(ev);

  // pickups: appear on fixed spots, first tank to drive over takes it
  if (s.time >= s.nextPickupAt) {
    s.nextPickupAt = s.time + PICKUP_EVERY;
    if (s.pickups.length < 3) {
      const free = PICKUP_SPOTS.filter(([x, z]) => !s.pickups.some(k => k.x === x && k.z === z));
      const [x, z] = free[Math.floor(s.rand() * free.length)];
      const kinds = Object.keys(PICKUPS);
      s.pickups.push({ id: s.nextPickupId++, kind: kinds[Math.floor(s.rand() * kinds.length)], x, z, life: 999 });
    }
  }
  s.pickups = s.pickups.filter(k => {
    const i = s.tanks.findIndex(t => t.alive && Math.hypot(k.x - t.x, k.z - t.z) < t.r + 1.2);
    if (i < 0) return true;
    const t = s.tanks[i];
    if (k.kind === 'repair') t.hp = Math.min(t.maxHp, t.hp + 35);
    else if (k.kind === 'rapid') t.rapidUntil = s.time + BUFF_TIME;
    else if (k.kind === 'power') t.powerUntil = s.time + BUFF_TIME;
    else if (k.kind === 'charge') t.charge = Math.min(100, t.charge + 50);
    events.push({ type: 'pickup', tank: i, kind: k.kind, x: k.x, z: k.z });
    return false;
  });

  // round over?
  if (!a.alive || !b.alive) {
    const winner = a.alive ? 0 : b.alive ? 1 : -1; // -1 = both died: draw, nobody scores
    if (winner >= 0) s.wins[winner] += 1;
    s.shells = [];
    events.push({ type: 'round', winner, wins: [...s.wins] });
    if (winner >= 0 && s.wins[winner] >= DUEL_WINS) {
      s.status = 'over'; s.winner = winner;
      events.push({ type: 'over', winner });
    } else {
      s.phase = 'roundover'; s.phaseEnd = s.time + ROUND_BREAK;
    }
  }
  return events;
}

// Small plain object sent to both players many times a second.
const r2 = v => Math.round(v * 100) / 100;
export function snapshot(s) {
  return {
    time: r2(s.time), phase: s.phase, phaseEnd: r2(s.phaseEnd), round: s.round, wins: s.wins,
    status: s.status, winner: s.winner,
    tanks: s.tanks.map(t => ({
      x: r2(t.x), z: r2(t.z), angle: r2(t.angle), turret: r2(t.turret), hp: r2(t.hp), maxHp: t.maxHp,
      alive: t.alive, heat: Math.round(t.heat), overheated: t.overheated, charge: Math.round(t.charge),
      lastFire: r2(t.lastFire), reload: t.reload,
      overdriveUntil: r2(t.overdriveUntil), rapidUntil: r2(t.rapidUntil), powerUntil: r2(t.powerUntil),
      weapon: t.weapon, switchUntil: r2(t.switchUntil),
    })),
    shells: s.shells.map(sh => ({ id: sh.id, x: r2(sh.x), z: r2(sh.z), vx: r2(sh.vx), vz: r2(sh.vz), team: sh.team, size: sh.size })),
    strikes: s.strikes.map(k => ({ id: k.id, x: r2(k.x), z: r2(k.z), sx: r2(k.sx), sz: r2(k.sz), born: r2(k.born), at: r2(k.at), r: k.r, team: k.team })),
    pickups: s.pickups.map(k => ({ id: k.id, kind: k.kind, x: k.x, z: k.z, life: 999 })),
  };
}

// Events carry tank objects; turn them into tank numbers for sending.
export function packEvents(s, events) {
  return events.map(ev => {
    const out = { ...ev };
    if (ev.target) { out.target = s.tanks.indexOf(ev.target); }
    if (typeof out.amount === 'number') out.amount = r2(out.amount);
    if (typeof out.x === 'number') { out.x = r2(out.x); out.z = r2(out.z); }
    return out;
  });
}
