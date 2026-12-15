// Map layouts: the cover on each battlefield. Pure data, shared by the game and the server.
// Every layout keeps the same open areas: player spawn (0, 24), the enemy staging zone
// at the top (z -27..-19), side spawns and the 1v1 pickup spots. tests/maps.test.js checks this.

export const MAP_IDS = ['base', 'desert', 'ice', 'jungle'];
export const MAP_NAMES = { base: 'Steel Base', desert: 'Desert Ruins', ice: 'Frozen Pass', jungle: 'Jungle Temple' };

// box cover (blocks tanks and shells): x, z, half width, half depth
const box = (model, x, z, hw, hd, extra) => ({ type: 'wall', model, x, z, hw, hd, ...extra });
// round cover: x, z, radius
const round = (model, x, z, r) => ({ type: 'rock', model, x, z, r });

function base() {
  const B = (x, z, vertical) => vertical ? box('wall', x, z, 0.5, 2) : box('wall', x, z, 2, 0.5);
  const C = (x, z, vertical, tint) => vertical ? box('container', x, z, 1.25, 3, { tint }) : box('container', x, z, 3, 1.25, { tint });
  const F = (x, z) => round('fuel_tank', x, z, 1.1);
  return [
    B(-4, -2, false), B(4, -2, false), B(-6.5, 0.5, true), B(6.5, 0.5, true),
    B(-8, 16, true), B(8, 16, true),
    B(-12, -4, false), B(12, -4, false),
    C(-16, 8, false, 0), C(16, 8, false, 1), C(-20, -8, true, 2), C(20, -8, true, 3), C(0, -13, false, 1),
    F(-22, 18), F(22, 18), F(-25, -2), F(25, -2), F(0, 7), F(-12, -18), F(12, -18), F(5, -26),
  ];
}

function desert() {
  const W = (x, z, hw, hd) => box('ruin', x, z, hw, hd);
  const R = (x, z, r) => round('boulder', x, z, r);
  const K = (x, z) => box('crate', x, z, 1, 1);
  const P = (x, z) => round('palm', x, z, 0.6);
  return [
    // broken walls round the old well in the middle
    W(-4.5, -1, 2.5, 0.6), W(4.5, -1, 2.5, 0.6), W(-7.6, 2.2, 0.6, 1.8), W(7.6, 2.2, 0.6, 1.8),
    W(-14, -11, 0.6, 2.6), W(14, -11, 0.6, 2.6),
    W(-12, 13, 2.6, 0.6), W(12, 13, 2.6, 0.6),
    // boulders
    R(-10, -6, 2), R(10, -6, 2), R(0, -11, 1.7), R(-19, 5, 2.2), R(19, 5, 2.2), R(-25, 8, 1.5), R(25, 8, 1.5),
    R(-6, 19, 1.2), R(6, 19, 1.2),
    // supply crates and palms
    K(-20, -3), K(20, -3), K(-3, 9), K(3, 9),
    P(-25, -6), P(25, -6), P(-17, 21), P(17, 21), P(-8, -15), P(8, -15),
  ];
}

function ice() {
  const I = (x, z, hw, hd) => box('iceblock', x, z, hw, hd);
  const T = (x, z, r = 1) => round('pine', x, z, r);
  const S = (x, z, r) => round('snowrock', x, z, r);
  return [
    // frozen ridge in the middle
    I(0, -4, 3, 0.8), I(-9, 2, 0.8, 3), I(9, 2, 0.8, 3),
    I(-14, 16, 1.5, 1.5), I(14, 16, 1.5, 1.5),
    I(-22, -6, 1.4, 1.4), I(22, -6, 1.4, 1.4),
    // pine groves
    T(-16, -6), T(-17.5, -2.8), T(16, -6), T(17.5, -2.8),
    T(-6, 12), T(6, 12), T(-23, 8, 1.1), T(-25, 11, 1.1), T(23, 8, 1.1), T(25, 11, 1.1),
    T(-6, -12), T(6, -12),
    // snowy boulders
    S(-4, -14.5, 1.5), S(4, -14.5, 1.5), S(-13, 6, 1.3), S(13, 6, 1.3), S(-8, 21, 1.2), S(8, 21, 1.2),
  ];
}

function jungle() {
  const B = (x, z, hw, hd) => box('temple', x, z, hw, hd);
  const T = (x, z, r = 1.2) => round('jtree', x, z, r);
  const L = (x, z, hw, hd) => box('log', x, z, hw, hd);
  return [
    // temple pillars in the middle
    B(-4, -3, 1.2, 1.2), B(4, -3, 1.2, 1.2), B(-4, 4, 1.2, 1.2), B(4, 4, 1.2, 1.2),
    // ruined walls
    B(-16, -14, 0.7, 2.5), B(16, -14, 0.7, 2.5), B(-11, 19, 2.5, 0.7), B(11, 19, 2.5, 0.7),
    // big trees
    T(-12, -8, 1.3), T(12, -8, 1.3), T(-20, 2, 1.3), T(20, 2, 1.3), T(0, -12, 1.4),
    T(-8, 13), T(8, 13), T(-24, 15), T(24, -4),
    // fallen logs
    L(-16, 8, 2.5, 0.5), L(16, 9, 0.5, 2.5), L(-22, -4, 2.2, 0.5),
  ];
}

const BUILD = { base, desert, ice, jungle };
export const validMap = id => (MAP_IDS.includes(id) ? id : 'base');
export function makeObstacles(id = 'base') { return BUILD[validMap(id)](); }
