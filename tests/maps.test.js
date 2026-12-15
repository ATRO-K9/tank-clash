import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAP_IDS, makeObstacles } from '../src/maps.js';
import { SPAWN_POINTS, MAP_HALF, MAX_MOVE_RADIUS, createGame } from '../src/logic.js';
import { PICKUP_SPOTS, createDuel } from '../src/duel.js';

// distance from a point to an obstacle's edge (negative = inside)
function gap(o, x, z) {
  if (o.type === 'rock') return Math.hypot(x - o.x, z - o.z) - o.r;
  const dx = Math.max(Math.abs(x - o.x) - o.hw, 0), dz = Math.max(Math.abs(z - o.z) - o.hd, 0);
  return Math.hypot(dx, dz);
}
const KEEP_CLEAR = [[0, 24, 4.5], [0, -24, 3], ...SPAWN_POINTS.map(([x, z]) => [x, z, 2.2]), ...PICKUP_SPOTS.map(([x, z]) => [x, z, 2.2])];

// the base map's fuel tank at (5, -26) sits on one staging point; spawning skips blocked points
const allowed = (id, x, z) => id === 'base' && Math.hypot(x - 4.8, z + 25.5) < 1;

for (const id of MAP_IDS) {
  test(`${id}: spawns and pickup spots are clear`, () => {
    const obs = makeObstacles(id);
    for (const [x, z, r] of KEEP_CLEAR) if (!allowed(id, x, z)) for (const o of obs)
      assert.ok(gap(o, x, z) >= r, `${o.model} at ${o.x},${o.z} blocks ${x},${z}`);
  });

  test(`${id}: a tank can reach every spawn and pickup, with no sealed pockets`, () => {
    const obs = makeObstacles(id), step = 0.5, R = MAX_MOVE_RADIUS + 0.05;
    const lim = MAP_HALF - R, n = Math.floor((2 * lim) / step) + 1;
    const free = (i, j) => { const x = -lim + i * step, z = -lim + j * step; return obs.every(o => gap(o, x, z) >= R); };
    const seen = new Uint8Array(n * n), idx = (x, z) => [Math.round((x + lim) / step), Math.round((z + lim) / step)];
    const [si, sj] = idx(0, 24), q = [[si, sj]]; seen[sj * n + si] = 1;
    let reached = 0;
    while (q.length) {
      const [i, j] = q.pop(); reached++;
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]])
        if (a >= 0 && b >= 0 && a < n && b < n && !seen[b * n + a] && free(a, b)) { seen[b * n + a] = 1; q.push([a, b]); }
    }
    let total = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (free(i, j)) total++;
    for (const [x, z] of [...SPAWN_POINTS, ...PICKUP_SPOTS, [0, -24]]) {
      if (allowed(id, x, z)) continue;
      const [i, j] = idx(Math.max(-lim, Math.min(lim, x)), Math.max(-lim, Math.min(lim, z)));
      assert.ok(seen[j * n + i], `${x},${z} not reachable`);
    }
    assert.ok(reached / total > 0.97, `only ${(100 * reached / total).toFixed(1)}% of the open ground is reachable`);
  });
}

test('games and duels use the chosen map; unknown maps fall back to base', () => {
  assert.equal(createGame(1, 'normal', 'ice').map, 'ice');
  assert.equal(createGame(1, 'normal', 'ice').obstacles[0].model, 'iceblock');
  assert.equal(createDuel(1, 'jungle').map, 'jungle');
  assert.equal(createGame(1, 'normal', 'nope').map, 'base');
  assert.equal(createGame(1).map, 'base');
});
