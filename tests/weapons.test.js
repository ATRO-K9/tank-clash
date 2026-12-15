import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, makeEnemy, tryFire, setWeapon, fireDelay, updateShells, updateStrikes, WEAPONS, SWITCH_TIME } from '../src/logic.js';
import { createDuel, stepDuel, snapshot } from '../src/duel.js';

function arena() {
  const s = createGame(7);
  s.obstacles = [];
  s.player.x = 0; s.player.z = 20; s.player.turret = Math.PI / 2; // facing -z (up the screen)
  s.player.crit = 0;
  return s;
}

test('machine gun fires fast small bullets, the heavy cannon slow big ones', () => {
  const s = arena(), p = s.player;
  const cannon = fireDelay(s, p);
  setWeapon(s, p, 'mg'); assert.ok(fireDelay(s, p) < cannon / 4);
  setWeapon(s, p, 'heavy'); assert.ok(fireDelay(s, p) > cannon * 2);
});

test('switching weapon takes a moment before you can shoot', () => {
  const s = arena(), p = s.player;
  assert.ok(setWeapon(s, p, 'mg'));
  assert.equal(tryFire(s, p, s.time), null);
  s.time += SWITCH_TIME + 0.01;
  assert.ok(tryFire(s, p, s.time));
  assert.equal(s.shells[0].damage, p.damage * WEAPONS.mg.damage);
});

test('mortar lands where you aim (within its range), over walls, and spares you', () => {
  const s = arena(), p = s.player;
  s.obstacles = [{ type: 'wall', x: 0, z: 12, hw: 5, hd: 1 }];
  const e = makeEnemy('e1', 'trooper', 0, 4); e.ai.awake = true; s.enemies = [e];
  setWeapon(s, p, 'mortar'); s.time += 1;
  const k = tryFire(s, p, s.time, 0, 16);
  assert.ok(k && s.shells.length === 0 && s.strikes.length === 1);
  assert.ok(Math.abs(k.z - 4) < 0.01 && Math.abs(k.x) < 0.01);
  assert.equal(tryFire(s, p, s.time + 99, 0, 999) && s.strikes[1].z, 20 - WEAPONS.mortar.range[1]); // too far: max range
  s.strikes.length = 1;
  p.x = 1; p.z = 5; // standing in the blast does not hurt yourself
  const hp = e.hp;
  s.time = k.at;
  updateStrikes(s);
  assert.ok(e.hp < hp);
  assert.equal(p.hp, p.maxHp);
});

test('heavy shell goes through the first tank and hits the one behind', () => {
  const s = arena(), p = s.player;
  const a = makeEnemy('a', 'trooper', 0, 10), b = makeEnemy('b', 'trooper', 0, 2);
  a.ai.awake = b.ai.awake = true; s.enemies = [a, b];
  setWeapon(s, p, 'heavy'); s.time += 1;
  tryFire(s, p, s.time);
  for (let i = 0; i < 60; i++) updateShells(s, 1 / 60);
  assert.ok(a.hp < a.maxHp && b.hp < b.maxHp);
});

test('1v1: players pick weapons, and mortars show in the snapshot', () => {
  const s = createDuel(3, 'base');
  s.phase = 'fight';
  stepDuel(s, [{ w: 'mortar' }, { w: 'mg' }], 1 / 30);
  assert.equal(s.tanks[0].weapon, 'mortar'); assert.equal(s.tanks[1].weapon, 'mg');
  for (let i = 0; i < 20; i++) stepDuel(s, [{ fire: true, ad: 20 }, {}], 1 / 30);
  const snap = JSON.parse(JSON.stringify(snapshot(s)));
  assert.equal(snap.tanks[0].weapon, 'mortar');
  assert.ok(snap.strikes.length >= 1);
});
