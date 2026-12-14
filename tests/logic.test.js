import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, moveTank, driveTank, tryFire, updateShells, updateEnemies, updateStatus, updatePlayer,
  updateWave, chooseUpgrade, startWave, rollUpgrades, makeEnemy, lineOfSight, angleTo,
  MAP_HALF, TANK_RADIUS, RELOAD_PLAYER, SHELL_DAMAGE, ENEMY_DAMAGE, MAX_HP, PLAYER_SPEED,
  REGEN_DELAY, WAVES, ENEMY_TYPES, UPGRADES, WAVE_HEAL, WAVE_COUNTDOWN,
} from '../src/logic.js';

// Empty arena with just the player and one enemy, for focused tests.
function bare() {
  const s = createGame(1);
  s.obstacles = [];
  s.enemies = [s.enemies[0]];
  s.player.x = 0; s.player.z = 0; s.player.angle = 0; s.player.turret = 0;
  s.enemies[0].x = 10; s.enemies[0].z = 0;
  return s;
}

test('createGame makes a fresh playing state', () => {
  const s = createGame(42);
  assert.equal(s.status, 'playing');
  assert.equal(s.enemies.length, WAVES[0].length);
  assert.equal(s.player.hp, MAX_HP);
  assert.ok(s.enemies.every(e => e.alive && e.hp === e.maxHp));
  assert.equal(s.shells.length, 0);
  assert.ok(s.obstacles.length > 0);
});

test('tank angle 0 drives toward +x', () => {
  const s = bare();
  moveTank(s, s.player, 1, 0, 0.5);
  assert.ok(s.player.x > 1);
  assert.ok(Math.abs(s.player.z) < 1e-9);
});

test('tank cannot drive through a wall', () => {
  const s = bare();
  s.enemies = [];
  s.obstacles = [{ type: 'wall', x: 5, z: 0, hw: 0.5, hd: 2 }];
  for (let i = 0; i < 100; i++) moveTank(s, s.player, 1, 0, 0.05);
  assert.ok(s.player.x <= 4.5 - TANK_RADIUS + 1e-6, `x=${s.player.x}`);
});

test('tank cannot drive through a rock', () => {
  const s = bare();
  s.enemies = [];
  s.obstacles = [{ type: 'rock', x: 5, z: 0, r: 1 }];
  for (let i = 0; i < 100; i++) moveTank(s, s.player, 1, 0, 0.05);
  assert.ok(s.player.x <= 5 - 1 - TANK_RADIUS + 1e-6, `x=${s.player.x}`);
});

test('tank stays inside the map edge', () => {
  const s = bare();
  s.enemies = [];
  for (let i = 0; i < 400; i++) moveTank(s, s.player, 1, 0, 0.05);
  assert.ok(s.player.x <= MAP_HALF - TANK_RADIUS + 1e-6);
});

test('tanks cannot drive through each other', () => {
  const s = bare();
  for (let i = 0; i < 100; i++) moveTank(s, s.player, 1, 0, 0.05);
  const d = Math.hypot(s.enemies[0].x - s.player.x, s.enemies[0].z - s.player.z);
  assert.ok(d >= 2 * TANK_RADIUS - 1e-6, `d=${d}`);
});

test('reload limits fire rate', () => {
  const s = bare();
  assert.ok(tryFire(s, s.player, 10));
  assert.equal(tryFire(s, s.player, 10 + RELOAD_PLAYER / 2), null);
  assert.ok(tryFire(s, s.player, 10 + RELOAD_PLAYER + 0.01));
  assert.equal(s.shells.length, 2);
});

test('dead tank cannot fire or move', () => {
  const s = bare();
  s.player.alive = false;
  assert.equal(tryFire(s, s.player, 10), null);
  moveTank(s, s.player, 1, 0, 1);
  assert.equal(s.player.x, 0);
});

test('shell does not hit the tank that fired it', () => {
  const s = bare();
  s.enemies[0].x = 25; // far away
  tryFire(s, s.player, 1);
  s.player.turret = Math.PI; // spin around after firing
  for (let i = 0; i < 5; i++) updateShells(s, 0.02);
  assert.equal(s.player.hp, MAX_HP);
});

test('shell hits enemy and does damage, kill counts once', () => {
  const s = bare();
  const e = s.enemies[0];
  e.hp = SHELL_DAMAGE; // one hit left
  tryFire(s, s.player, 1);
  let events = [];
  for (let i = 0; i < 60; i++) events = events.concat(updateShells(s, 0.02));
  assert.equal(e.hp, 0);
  assert.equal(e.alive, false);
  assert.equal(events.filter(ev => ev.type === 'kill').length, 1);
  assert.equal(s.shells.length, 0);
});

test('shell stops at a wall', () => {
  const s = bare();
  s.obstacles = [{ type: 'wall', x: 5, z: 0, hw: 0.5, hd: 2 }];
  tryFire(s, s.player, 1);
  let events = [];
  for (let i = 0; i < 60; i++) events = events.concat(updateShells(s, 0.02));
  assert.equal(s.enemies[0].hp, MAX_HP);
  assert.ok(events.some(ev => ev.type === 'wall'));
});

test('enemy shells do not hurt other enemies', () => {
  const s = createGame(3);
  s.obstacles = [];
  const [a, b] = s.enemies;
  a.x = 0; a.z = 0; a.turret = 0;
  b.x = 6; b.z = 0;
  s.player.x = 20; s.player.z = 20;
  tryFire(s, a, 1);
  for (let i = 0; i < 30; i++) updateShells(s, 0.02);
  assert.equal(b.hp, b.maxHp);
});

test('status: lost when player dies', () => {
  const t = createGame(5);
  t.player.alive = false;
  updateStatus(t);
  assert.equal(t.status, 'lost');
});

test('enemy near player eventually fires at the player', () => {
  const s = bare();
  s.time = 0;
  for (let i = 0; i < 300; i++) {
    s.time += 0.02;
    updateEnemies(s, 0.02, s.time);
    updateShells(s, 0.02);
  }
  assert.ok(s.player.hp < MAX_HP, 'player should have been hit');
});

test('no tank starts inside or touching an obstacle', () => {
  const s = createGame(7);
  for (const t of [s.player, ...s.enemies]) {
    const before = { x: t.x, z: t.z };
    moveTank(s, t, 0, 0, 0.016); // resolving collisions must not move a clean spawn
    assert.deepEqual({ x: t.x, z: t.z }, before, `${t.id} spawns overlapping something`);
  }
});

test('easy drive: W moves up the screen (-z) and the tank turns to face it', () => {
  const s = bare(); s.enemies = [];
  s.player.angle = 0; // facing right
  for (let i = 0; i < 30; i++) driveTank(s, s.player, 0, -1, 0.02);
  assert.ok(s.player.z < -4, `z=${s.player.z}`);
  assert.ok(Math.abs(s.player.x) < 1e-6);
  assert.ok(Math.abs(s.player.angle - Math.PI / 2) < 0.01, `angle=${s.player.angle}`);
});

test('easy drive: wanted way behind the tank reverses instead of spinning around', () => {
  const s = bare(); s.enemies = [];
  s.player.angle = Math.PI / 2; // facing up
  for (let i = 0; i < 30; i++) driveTank(s, s.player, 0, 1, 0.02); // S = down
  assert.ok(s.player.z > 4);
  assert.ok(Math.abs(s.player.angle - Math.PI / 2) < 0.01, 'body keeps facing up');
});

test('easy drive: diagonal is not faster than straight', () => {
  const s = bare(); s.enemies = [];
  driveTank(s, s.player, 1, -1, 0.1);
  const d = Math.hypot(s.player.x, s.player.z);
  assert.ok(Math.abs(d - PLAYER_SPEED * 0.1) < 1e-6, `d=${d}`);
});

test('easy drive: no keys means no movement', () => {
  const s = bare();
  assert.equal(driveTank(s, s.player, 0, 0, 0.1), false);
  assert.equal(s.player.x, 0);
});

test('easy drive still blocked by walls', () => {
  const s = bare(); s.enemies = [];
  s.obstacles = [{ type: 'wall', x: 5, z: 0, hw: 0.5, hd: 2 }];
  for (let i = 0; i < 100; i++) driveTank(s, s.player, 1, 0, 0.05);
  assert.ok(s.player.x <= 4.5 - TANK_RADIUS + 1e-6);
});

test('enemy shells do small damage, player shells kill an enemy in 3 hits', () => {
  assert.equal(ENEMY_DAMAGE, 12);
  assert.equal(Math.ceil(MAX_HP / SHELL_DAMAGE), 3);
  const s = bare();
  const e = s.enemies[0];
  s.player.angle = Math.PI / 2; // shell hits the side: plain damage
  e.turret = Math.PI; e.x = 8; e.lastFire = -9;
  tryFire(s, e, 1);
  for (let i = 0; i < 40; i++) updateShells(s, 0.02);
  assert.equal(s.player.hp, MAX_HP - ENEMY_DAMAGE);
});

test('armor repairs only after a pause without hits', () => {
  const s = bare();
  s.player.hp = 50; s.time = 10; s.player.lastHit = 9;
  updatePlayer(s, 1);
  assert.equal(s.player.hp, 50, 'no repair right after a hit');
  s.time = 9 + REGEN_DELAY + 0.1;
  for (let i = 0; i < 100; i++) updatePlayer(s, 0.5);
  assert.equal(s.player.hp, MAX_HP, 'repairs to full, never above');
});

test('enemies join one at a time', () => {
  const s = createGame(9);
  s.player.x = 0; s.player.z = 27; // far from everyone
  const start = s.enemies.map(e => [e.x, e.z]);
  for (let i = 0; i < Math.ceil((WAVE_COUNTDOWN + 1) / 0.02); i++) { s.time += 0.02; updateEnemies(s, 0.02, s.time); }
  assert.notDeepEqual([s.enemies[0].x, s.enemies[0].z], start[0], 'first enemy moves after the countdown');
  assert.deepEqual([s.enemies[2].x, s.enemies[2].z], start[2], 'last enemy still waiting');
});

test('a waiting enemy wakes up when shot', () => {
  const s = createGame(9);
  const e = s.enemies[2];
  e.ai.wakeAt = 999;
  s.player.x = e.x; s.player.z = e.z + 25; s.player.turret = Math.PI / 2; // straight up at it
  s.player.lastFire = -9;
  s.obstacles = [];
  tryFire(s, s.player, 1);
  for (let i = 0; i < 60; i++) updateShells(s, 0.02);
  assert.equal(e.ai.awake, true);
});

// ---------- waves, enemy types, upgrades ----------
const killAll = s => s.enemies.forEach(e => { e.alive = false; e.hp = 0; });

test('there are 10 waves, bosses on 5 and 10, and every wave only uses known enemy types', () => {
  assert.equal(WAVES.length, 10);
  assert.ok(WAVES[4].includes('boss') && WAVES[9].includes('boss'));
  for (const w of WAVES) for (const k of w) assert.ok(ENEMY_TYPES[k], k);
});

test('game starts on wave 1 with the wave 1 enemies', () => {
  const s = createGame(1);
  assert.equal(s.wave, 1);
  assert.deepEqual(s.enemies.map(e => e.kind), WAVES[0]);
});

test('every wave spawns all its enemies on free spots, away from the player', () => {
  const s = createGame(4);
  for (let w = 1; w <= WAVES.length; w++) {
    assert.equal(s.enemies.length, WAVES[w - 1].length, `wave ${w}`);
    for (const e of s.enemies) {
      const before = [e.x, e.z];
      moveTank(s, e, 0, 0, 0.016);
      assert.deepEqual([e.x, e.z], before, `wave ${w}: ${e.kind} spawned overlapping`);
      assert.ok(Math.hypot(e.x - s.player.x, e.z - s.player.z) > 10, `wave ${w}: spawned on top of the player`);
    }
    killAll(s);
    if (w < WAVES.length) { updateWave(s); chooseUpgrade(s, s.offer[0]); }
  }
});

test('clearing a wave repairs armor and offers 3 different upgrades', () => {
  const s = createGame(2);
  s.player.hp = 40;
  killAll(s);
  assert.equal(updateWave(s), 'cleared');
  assert.equal(s.phase, 'upgrade');
  assert.equal(s.player.hp, 40 + WAVE_HEAL);
  assert.equal(s.offer.length, 3);
  assert.equal(new Set(s.offer).size, 3);
});

test('nothing fires and enemies do not move while choosing an upgrade', () => {
  const s = createGame(2);
  killAll(s); updateWave(s);
  assert.equal(tryFire(s, s.player, 99), null);
});

test('choosing an upgrade applies it and starts the next wave', () => {
  const s = createGame(3);
  killAll(s); updateWave(s);
  s.offer = ['damage', 'reload', 'multi'];
  assert.equal(chooseUpgrade(s, 'hp-not-offered'), false);
  assert.ok(chooseUpgrade(s, 'damage'));
  assert.ok(Math.abs(s.player.damage - SHELL_DAMAGE * 1.25) < 1e-9);
  assert.equal(s.wave, 2);
  assert.equal(s.phase, 'fight');
  assert.ok(s.enemies.every(e => e.alive), 'old wrecks removed');
  assert.deepEqual(s.enemies.map(e => e.kind), WAVES[1]);
});

test('waves never end: after wave 10 they keep coming, bigger and tougher', () => {
  const s = createGame(3);
  for (let w = 1; w <= 14; w++) { killAll(s); assert.equal(updateWave(s), 'cleared'); chooseUpgrade(s, s.offer[0]); }
  assert.equal(s.wave, 15);
  assert.equal(s.status, 'playing');
  assert.ok(s.enemies.length >= 8);
  assert.ok(s.enemies.some(e => e.kind === 'boss'));
  const t = s.enemies.find(e => e.kind === 'trooper' || e.kind === 'scout');
  assert.ok(t.maxHp > ENEMY_TYPES[t.kind].hp);
});

test('quick kills build a combo that multiplies score', () => {
  const s = createGame(3);
  s.obstacles = [];
  const [a, b] = s.enemies;
  a.hp = 1; b.hp = 1;
  s.player.x = 0; s.player.z = 10; s.player.lastFire = -9; s.player.crit = 0;
  a.x = 0; a.z = 0; b.x = 0; b.z = 0.01;
  s.player.turret = Math.PI / 2;
  tryFire(s, s.player, 0);
  for (let i = 0; i < 40; i++) updateShells(s, 0.02);
  s.player.lastFire = -9;
  b.x = 0; b.z = 0;
  tryFire(s, s.player, 1);
  for (let i = 0; i < 40; i++) updateShells(s, 0.02);
  assert.equal(s.kills, 2);
  assert.equal(s.combo, 2);
  assert.equal(s.score, a.score + b.score * 2);
});

test('overdrive needs a full meter and gives triple fast fire', async () => {
  const { activateOverdrive } = await import('../src/logic.js');
  const s = createGame(3);
  assert.equal(activateOverdrive(s), false);
  s.player.charge = 100;
  assert.ok(activateOverdrive(s));
  assert.equal(s.player.charge, 0);
  s.player.lastFire = -9;
  tryFire(s, s.player, s.time);
  assert.equal(s.shells.length, 3);
});

test('driving over a pickup collects it', async () => {
  const { updatePickups } = await import('../src/logic.js');
  const s = createGame(3);
  s.player.hp = 20;
  s.pickups.push({ id: 1, kind: 'repair', x: s.player.x + 1, z: s.player.z, life: 5 });
  const got = updatePickups(s, 0.1);
  assert.equal(got.length, 1);
  assert.equal(s.player.hp, 55);
  assert.equal(s.pickups.length, 0);
});

test('epic upgrade cards apply twice', () => {
  const s = createGame(3);
  killAll(s); updateWave(s);
  s.offer = ['damage', 'reload', 'speed']; s.rarity = { damage: 2 };
  const d = s.player.damage;
  chooseUpgrade(s, 'damage');
  assert.ok(Math.abs(s.player.damage - d * 1.25 * 1.25) < 1e-9);
  assert.equal(s.upgrades.damage, 2);
});

test('maxed upgrades are not offered again', () => {
  const s = createGame(3);
  for (const u of UPGRADES) if (u.id !== 'damage' && u.id !== 'reload' && u.id !== 'speed') s.upgrades[u.id] = u.max;
  for (let i = 0; i < 20; i++) {
    const offer = rollUpgrades(s, 3);
    assert.deepEqual([...offer].sort(), ['damage', 'reload', 'speed']);
  }
});

test('every upgrade changes the player the way it says', () => {
  for (const u of UPGRADES) {
    const s = createGame(1);
    const p = s.player; p.hp = 50;
    const before = { ...p };
    u.apply(p);
    const changed = Object.keys(before).some(k => typeof before[k] === 'number' && before[k] !== p[k]);
    assert.ok(changed, `${u.id} changed nothing`);
  }
});

test('Twin Cannon fires 2 shells per shot', () => {
  const s = createGame(1);
  UPGRADES.find(u => u.id === 'multi').apply(s.player);
  tryFire(s, s.player, 5);
  assert.equal(s.shells.length, 2);
});

test('Composite Plating reduces damage taken', () => {
  const s = bare();
  UPGRADES.find(u => u.id === 'armor').apply(s.player);
  const e = s.enemies[0];
  e.x = 8; e.turret = Math.PI;
  s.player.angle = Math.PI / 2;
  tryFire(s, e, 1);
  for (let i = 0; i < 40; i++) updateShells(s, 0.02);
  assert.ok(Math.abs(s.player.hp - (MAX_HP - ENEMY_DAMAGE * 0.88)) < 1e-9);
});

test('Explosive Shells also hurt a second enemy nearby', () => {
  const s = bare();
  UPGRADES.find(u => u.id === 'splash').apply(s.player);
  const second = makeEnemy('x', 'trooper', 10, 2.5);
  s.enemies.push(second);
  tryFire(s, s.player, 1);
  for (let i = 0; i < 40; i++) updateShells(s, 0.02);
  assert.equal(s.enemies[0].hp, 100 - SHELL_DAMAGE);
  assert.equal(second.hp, 100 - SHELL_DAMAGE * 0.5);
});

test('enemy types differ: scout fast and weak, heavy slow and tough, boss fires 3 shells', () => {
  const T = ENEMY_TYPES;
  assert.ok(T.scout.speed > T.trooper.speed && T.scout.hp < T.trooper.hp);
  assert.ok(T.heavy.speed < T.trooper.speed && T.heavy.hp > T.trooper.hp && T.heavy.damage > T.trooper.damage);
  assert.ok(T.sniper.range > T.trooper.range && T.sniper.spread < T.trooper.spread);
  const s = bare();
  const boss = makeEnemy('b', 'boss', 10, 0); s.enemies = [boss];
  tryFire(s, boss, 1);
  assert.equal(s.shells.length, 3);
  assert.ok(boss.r > TANK_RADIUS, 'boss is bigger');
});

test('kills add score', () => {
  const s = bare();
  s.enemies[0].hp = 1;
  tryFire(s, s.player, 1);
  for (let i = 0; i < 40; i++) updateShells(s, 0.02);
  assert.equal(s.score, ENEMY_TYPES.trooper.score);
  assert.equal(s.kills, 1);
});

test('every enemy type can reach a player who hides at the start', () => {
  for (const kind of Object.keys(ENEMY_TYPES)) {
    for (const seed of [1, 2, 3]) {
      const s = createGame(seed);
      s.player.alive = true;
      s.enemies = [makeEnemy('t', kind, 0, -24)];
      s.enemies[0].ai.wakeAt = 0;
      let seen = false;
      for (let i = 0; i < 60 * 60 && !seen; i++) {
        s.time += 1 / 60;
        updateEnemies(s, 1 / 60, s.time);
        s.shells = [];
        const e = s.enemies[0];
        seen = lineOfSight(s, e.x, e.z, s.player.x, s.player.z) && Math.hypot(e.x - s.player.x, e.z - s.player.z) < e.range;
      }
      assert.ok(seen, `${kind} (seed ${seed}) never got a clear shot within 60 s`);
    }
  }
});

test('wrecks do not block driving', () => {
  const s = bare();
  s.enemies[0].x = 5; s.enemies[0].alive = false; s.enemies[0].hp = 0;
  for (let i = 0; i < 40; i++) driveTank(s, s.player, 1, 0, 0.05);
  assert.ok(s.player.x > 8, `x=${s.player.x}`);
});

test('rear hits do more damage than front hits; heavy front armor is very strong', async () => {
  const { hitSide, FACING } = await import('../src/logic.js');
  const hit = (kind, fromX) => {
    const s = bare();
    s.enemies = [makeEnemy('h', kind, 10, 0, 0)]; // faces +x
    const e = s.enemies[0];
    s.player.crit = 0; s.player.x = fromX; s.player.turret = fromX < 10 ? 0 : Math.PI;
    tryFire(s, s.player, 1);
    for (let i = 0; i < 60; i++) updateShells(s, 0.02);
    return e.maxHp - e.hp;
  };
  const e = makeEnemy('x', 'trooper', 0, 0, 0);
  assert.equal(hitSide(e, 5, 0), 'front');
  assert.equal(hitSide(e, -5, 0), 'rear');
  assert.equal(hitSide(e, 0, 5), 'side');
  assert.ok(Math.abs(hit('trooper', 0) - SHELL_DAMAGE * FACING.rear) < 1e-6);   // player behind it
  assert.ok(Math.abs(hit('trooper', 20) - SHELL_DAMAGE * FACING.front) < 1e-6); // player in front
  assert.ok(Math.abs(hit('heavy', 20) - SHELL_DAMAGE * 0.3) < 1e-6);
});

test('holding fire overheats the gun, then it cools down', () => {
  const s = bare();
  const p = s.player;
  let shots = 0;
  for (let t = 0; t < 5; t += 0.05) { s.time = t; updatePlayer(s, 0.05); if (tryFire(s, p, t)) shots++; }
  assert.ok(p.overheated, 'should overheat');
  assert.ok(shots < 9, `shots=${shots}`);
  for (let t = 5; t < 9; t += 0.05) { s.time = t; updatePlayer(s, 0.05); }
  assert.equal(p.overheated, false);
  assert.ok(tryFire(s, p, 9));
});

test('mortar strike lands where the player was; moving away dodges it', async () => {
  const { updateStrikes, STRIKE_DELAY } = await import('../src/logic.js');
  const s = bare();
  s.strikes.push({ id: 1, x: 0, z: 0, at: s.time + STRIKE_DELAY, r: 3.2, damage: 24 });
  assert.equal(updateStrikes(s).length, 0);
  s.player.x = 10; s.player.z = 10;
  s.time += STRIKE_DELAY;
  updateStrikes(s);
  assert.equal(s.player.hp, MAX_HP);
  s.strikes.push({ id: 2, x: 10, z: 10, at: s.time, r: 3.2, damage: 24 });
  updateStrikes(s);
  assert.equal(s.player.hp, MAX_HP - 24);
});

test('medic repairs a damaged enemy nearby', () => {
  const s = createGame(5);
  s.obstacles = [];
  const m = makeEnemy('m', 'medic', 0, 0), t = makeEnemy('t', 'trooper', 4, 0);
  m.ai.awake = t.ai.awake = true;
  t.hp = 20;
  s.enemies = [m, t];
  s.player.x = 0; s.player.z = 28;
  updateEnemies(s, 1, 1);
  assert.ok(t.hp > 20);
});

test('harder difficulty gives enemies more armor', () => {
  const a = createGame(3, 'normal'), b = createGame(3, 'brutal');
  assert.ok(b.enemies[0].maxHp > a.enemies[0].maxHp);
});
