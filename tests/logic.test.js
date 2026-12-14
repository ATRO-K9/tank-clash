import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, moveTank, driveTank, tryFire, updateShells, updateEnemies, updateStatus, updatePlayer,
  MAP_HALF, TANK_RADIUS, RELOAD_PLAYER, SHELL_DAMAGE, ENEMY_DAMAGE, MAX_HP, PLAYER_SPEED,
  REGEN_DELAY, ENEMY_WAKE,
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
  assert.equal(s.enemies.length, 3);
  assert.equal(s.player.hp, MAX_HP);
  assert.ok(s.enemies.every(e => e.alive && e.hp === MAX_HP));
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
  assert.equal(b.hp, MAX_HP);
});

test('status: lost when player dies, won when all enemies die', () => {
  const s = createGame(5);
  updateStatus(s);
  assert.equal(s.status, 'playing');
  s.enemies.forEach(e => { e.alive = false; e.hp = 0; });
  updateStatus(s);
  assert.equal(s.status, 'won');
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
  assert.equal(ENEMY_DAMAGE, 10);
  assert.equal(Math.ceil(MAX_HP / SHELL_DAMAGE), 3);
  const s = bare();
  const e = s.enemies[0];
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
  const sleeper = s.enemies.findIndex((_, i) => ENEMY_WAKE[i] > 1);
  for (let i = 0; i < 50; i++) { s.time += 0.02; updateEnemies(s, 0.02, s.time); }
  const firstIdx = ENEMY_WAKE.indexOf(0);
  assert.notDeepEqual([s.enemies[firstIdx].x, s.enemies[firstIdx].z], start[firstIdx], 'first enemy moves at once');
  assert.deepEqual([s.enemies[sleeper].x, s.enemies[sleeper].z], start[sleeper], 'later enemy still waiting');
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
