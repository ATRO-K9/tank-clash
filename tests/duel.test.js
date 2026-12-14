import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDuel, stepDuel, snapshot, packEvents, COUNTDOWN, DUEL_WINS } from '../src/duel.js';

const idle = [{}, {}];
const run = (s, inputs, secs, dt = 1 / 30) => { const ev = []; for (let t = 0; t < secs; t += dt) ev.push(...stepDuel(s, inputs, dt)); return ev; };

test('duel starts with a countdown, tanks at opposite ends', () => {
  const s = createDuel(1);
  assert.equal(s.phase, 'countdown');
  assert.ok(s.tanks[0].z > 20 && s.tanks[1].z < -20);
  run(s, idle, COUNTDOWN + 0.1);
  assert.equal(s.phase, 'fight');
});

test('a tank can shoot and hurt the other tank but not itself', () => {
  const s = createDuel(2);
  s.obstacles = [];
  run(s, idle, COUNTDOWN + 0.1);
  const [a, b] = s.tanks;
  a.x = 0; a.z = 5; b.x = 0; b.z = -5; b.angle = Math.PI / 2;
  const aimUp = Math.PI / 2;
  const ev = run(s, [{ aim: aimUp, fire: true }, {}], 0.5);
  assert.ok(ev.some(e => e.type === 'fire' && e.tank === 0));
  assert.ok(b.hp < b.maxHp);
  assert.equal(a.hp, a.maxHp);
  assert.ok(a.charge > 0, 'dealing damage charges overdrive');
});

test('killing the other tank wins the round, sides swap, first to 3 wins', () => {
  const s = createDuel(3);
  for (let r = 0; r < DUEL_WINS; r++) {
    run(s, idle, COUNTDOWN + 0.1);
    assert.equal(s.phase, 'fight');
    const zBefore = s.tanks[0].z;
    s.tanks[1].hp = 0; s.tanks[1].alive = false;
    const ev = run(s, idle, 0.05);
    assert.ok(ev.some(e => e.type === 'round' && e.winner === 0));
    if (r < DUEL_WINS - 1) { run(s, idle, 3.1); assert.equal(s.tanks[0].z, -zBefore); assert.ok(s.tanks[1].alive); }
  }
  assert.equal(s.status, 'over');
  assert.equal(s.winner, 0);
});

test('pickups appear and can be collected', () => {
  const s = createDuel(4);
  run(s, idle, COUNTDOWN + 8);
  assert.ok(s.pickups.length >= 1);
  const k = s.pickups[0];
  s.tanks[0].x = k.x; s.tanks[0].z = k.z;
  const ev = run(s, idle, 0.05);
  assert.ok(ev.some(e => e.type === 'pickup' && e.tank === 0));
});

test('snapshot and events are plain JSON', () => {
  const s = createDuel(5);
  run(s, idle, COUNTDOWN + 0.1);
  const ev = run(s, [{ aim: Math.PI / 2, fire: true }, {}], 0.1);
  JSON.stringify(snapshot(s));
  JSON.stringify(packEvents(s, ev));
});
