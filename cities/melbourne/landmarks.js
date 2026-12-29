// The landmarks around Flinders Street Station, modelled by hand.
// Everything is placed on the city grid: u runs east along Collins Street, v north up Swanston Street.
import * as THREE from 'three';
import { Board, drawFront, rgb, shade } from '../../app/facade.js';
import WAVE from './wave.js';

const CREAM = '#dcc592', PALE = '#e8d6a8', BRICK = '#8f4a3a', COPPER = '#7fa592', LEAD = '#8f959a', WHITE = '#e6e5df';

function kit({ pair, grid }) {
  const cs = Math.cos(grid), sn = Math.sin(grid), at = (u, v) => [u * cs - v * sn, u * sn + v * cs];
  // A board from (u0, v0) to (u1, v1), left end first as seen by someone facing it.
  const board = (u0, v0, u1, v1) => {
    const p = at(u0, v0), q = at(u1, v1), dx = q[0] - p[0], dz = p[1] - q[1], W = Math.hypot(dx, dz), t = [dx / W, dz / W];
    const b = new Board(...pair((p[0] + q[0]) / 2, (p[1] + q[1]) / 2), [p[0], -p[1]], t, [-t[1], t[0]]);
    b.W = W;
    return b;
  };
  let count = 900;
  const front = (u0, v0, u1, v1, c, k, more = {}) => drawFront(null, null, { board: board(u0, v0, u1, v1), c, k, g: [9.6, 9.6, 9.6, 9.6, 9.6], ...more }, count++);
  // Straight walls and a flat top over an outline that runs anticlockwise.
  const mass = (ring, z0, z1, wall, roof = wall) => {
    const [cu, cv] = ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length], [0, 0]), [solid] = pair(...at(cu, cv));
    const P = (p, z) => { const [x, y] = at(p[0], p[1]); return [x, z, -y]; };
    if (wall) ring.forEach((p, k) => { const q = ring[(k + 1) % ring.length]; solid.face([P(p, z0), P(q, z0), P(q, z1), P(p, z1)], rgb(wall)); });
    const flat = ring.map(([u, v]) => new THREE.Vector2(u, v));
    if (roof) for (const t of THREE.ShapeUtils.triangulateShape(flat, [])) solid.face(t.map((k) => P(ring[k], z1)), rgb(roof), [0, 1, 0]);
  };
  const block = (u0, u1, v0, v1, z0, z1, wall, roof) => mass([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], z0, z1, wall, roof);
  // A pitched roof with its ridge along 'u' or 'v', and gable ends in the wall colour.
  const pitch = (u0, u1, v0, v1, eave, ridge, along, colour, wall) => {
    const [solid] = pair(...at((u0 + u1) / 2, (v0 + v1) / 2)), P = (u, v, z) => { const [x, y] = at(u, v); return [x, z, -y]; }, c = rgb(colour), w = wall && rgb(wall);
    if (along === 'v') {
      const m = (u0 + u1) / 2;
      solid.face([P(u0, v1, eave), P(u0, v0, eave), P(m, v0, ridge), P(m, v1, ridge)], c); solid.face([P(u1, v0, eave), P(u1, v1, eave), P(m, v1, ridge), P(m, v0, ridge)], c);
      if (w) { solid.face([P(u0, v0, eave), P(u1, v0, eave), P(m, v0, ridge)], w); solid.face([P(u1, v1, eave), P(u0, v1, eave), P(m, v1, ridge)], w); }
    } else {
      const m = (v0 + v1) / 2;
      solid.face([P(u0, v0, eave), P(u1, v0, eave), P(u1, m, ridge), P(u0, m, ridge)], c); solid.face([P(u1, v1, eave), P(u0, v1, eave), P(u0, m, ridge), P(u1, m, ridge)], c);
      if (w) { solid.face([P(u1, v0, eave), P(u1, v1, eave), P(u1, m, ridge)], w); solid.face([P(u0, v1, eave), P(u0, v0, eave), P(u0, m, ridge)], w); }
    }
  };
  // Something round, or many-sided, standing at a point.
  const round = (u, v, profile, colour, sides = 24, from = 0) => { const b = board(u, v, u + 1, v); b.turned(0, 0, profile, colour, sides, Math.PI * 2, from); return b; };
  // The four faces of a square tower, each handed to fn as a board.
  const four = (u, v, half, fn, turn = 0) => { for (let k = 0; k < 4; k++) { const a = turn + k * Math.PI / 2, nx = Math.sin(a), ny = Math.cos(a); fn(board(u + nx * half + ny * half, v + ny * half - nx * half, u + nx * half - ny * half, v + ny * half + nx * half), k); } };
  const north = (a, b, v, c, k, o) => front(b, v, a, v, c, k, o), south = (a, b, v, c, k, o) => front(a, v, b, v, c, k, o), east = (a, b, u, c, k, o) => front(u, a, u, b, c, k, o), west = (a, b, u, c, k, o) => front(u, b, u, a, c, k, o);
  return { at, board, front, mass, block, pitch, round, four, north, south, east, west };
}

const dome = (r, z, high, power = 1) => Array.from({ length: 9 }, (_, n) => { const a = n / 8 * Math.PI / 2; return [n === 8 ? 0.001 : r * Math.cos(a) ** power, z + high * Math.sin(a)]; });

function station(K, shapes) {
  const { north, south, east, west, front, block, mass, round, four, board } = K, V = -290.6;
  for (const [, z1, ring] of shapes) {
    if (z1 > 26 && z1 < 27.5) mass(ring, 9, 26.4, CREAM, '#b9b2a2');
    else if (Math.abs(z1 - 10.4) < 0.2) mass(ring.map(([u, v]) => [u, Math.min(v, u < -46 ? -291.4 : v)]), 3.5, 10.2, '#4d5256', '#a3a49e');
    else if (Math.abs(z1 - 15.2) < 0.2 && ring.length > 8) { mass(ring, 10, 13.6, '#565c60', null); mass(ring, 13.6, 15.2, '#c9c9c2', '#bdbdb6'); }
    else if (Math.abs(z1 - 18) < 0.2) { mass(ring.map(([u, v]) => [u > -24 ? u - 4 : u, v]), 9, 16, '#3a4347', null); mass(ring, 15.4, 17.6, WHITE, '#d9d9d2'); }
    else if (z1 < 16) mass(ring, 10, z1, '#9aa09c', '#8f9592');
  }
  for (let v = -404; v > -418; v -= 1e3) block(-23.4, -22.6, v, v + 0.8, 9, 15.5, WHITE);
  for (let v = -324; v > -418; v -= 8) block(-21.9, -21.4, v, v + 0.5, 9, 15.6, '#d5d6d2');
  // long skylights and seams over the platforms
  for (const v of [-318, -326, -334, -342, -350, -358, -366]) { block(-258, -94, v - 1.2, v + 1.2, 10.2, 11, '#c9ccc8', '#d7dad6'); }
  const arch = { t: 'a', trim: PALE, c: BRICK, g: 2, frame: 0.8 };
  const brick = (n) => [['b', null, 11.4, { c: CREAM }], ['w', 11.4, 14.8, { n, r: 1, ww: 0.46, wh: 0.78, c: BRICK, trim: PALE, g: 2 }], ['b', 14.8, 15.9, { c: CREAM, d: 0.45 }], ['w', 15.9, 20.2, { n, r: 1, ww: 0.46, wh: 0.72, c: BRICK, trim: PALE, g: 2 }], ['b', 20.2, 20.9, { c: PALE, d: 0.42 }], ['w', 20.9, 24.6, { n, r: 1, ww: 0.46, wh: 0.76, ...arch }], ['co', 24.6, 26.8, { c: CREAM, d: 0.9 }]];
  const stone = [['b', null, 11.2, {}], ['w', 11.2, 15, { n: 3, r: 1, ww: 0.6, wh: 0.76, g: 1 }], ['b', 15, 16, { d: 0.5, c: PALE }], ['arch', 16, 20.9, { w: 5, c: PALE }], ['w', 20.9, 24.8, { n: 3, r: 1, ww: 0.44, wh: 0.7, t: 'a' }], ['b', 24.8, 26.2, {}], ['gable', 26.2, 28.2, { w: 7.6, at: 0.5, round: 1 }]];
  const pavilion = [['b', null, 11.2, {}], ['w', 11.2, 15.4, { n: 3, r: 1, ww: 0.5, wh: 0.76, c: BRICK, pc: PALE, trim: PALE }], ['b', 15.4, 16.2, { d: 0.5 }], ['w', 16.2, 19.6, { n: 3, r: 1, ww: 0.54, wh: 0.8, c: BRICK, pc: PALE, trim: PALE }], ['arch', 19.6, 24.6, { w: 5.2, c: PALE }], ['co', 24.6, 26.6, { d: 0.9 }], ['b', 26.6, 28.4, {}]];
  const grand = [['b', null, 10.8, {}], ['arch', 10.8, 15.2, { w: 9.6, c: PALE }], ['b', 15.2, 16, { d: 0.5, c: PALE }], ['w', 16, 20.6, { n: 4, r: 1, ww: 0.46, wh: 0.76, c: BRICK, trim: PALE, g: 2 }], ['w', 20.6, 24.6, { n: 4, r: 1, ww: 0.46, wh: 0.72, ...arch }], ['co', 24.6, 26.6, { d: 0.9 }], ['bal', 26.6, 28.2, {}]];
  const plain = [['b', null, 11.4, { c: '#8d8a80' }], ['w', 11.4, 24.6, { n: 9, r: 3, ww: 0.44, wh: 0.58, c: BRICK, trim: PALE, g: 2 }], ['co', 24.6, 26.8, { c: CREAM, d: 0.8 }]];
  const run = [[-60.4, -51.7, pavilion], [-73, -60.4, brick(4)], [-81.3, -73, stone], [-100, -81.3, brick(6)], [-108.5, -100, stone], [-121.2, -108.5, brick(4)], [-129.3, -121.2, pavilion], [-142.4, -129.3, grand], [-150.6, -142.4, pavilion], [-163.2, -150.6, brick(4)], [-171, -163.2, stone], [-190.3, -171, brick(6)], [-198.5, -190.3, stone], [-211.8, -198.5, brick(4)], [-219, -211.8, pavilion], [-232, -219, grand], [-241.9, -232, pavilion], [-254.3, -241.9, grand], [-262.5, -254.3, pavilion], [-291, -262.5, plain]];
  for (const [a, b, k] of run) {
    north(a, b, V + (k === pavilion ? 0.7 : k === stone ? 0.35 : 0), CREAM, k);
    south(a, b, -304.1 + (a > -61 ? 1.9 : 0), CREAM, k === stone || k === pavilion ? brick(3) : k === grand ? brick(5) : k);
  }
  west(-304, -291.2, -291.3, CREAM, brick(4));
  // little copper roofs on the pavilions
  for (const u of [-56, -125.2, -146.5, -215.4, -258.4]) {
    block(u - 3.9, u + 3.9, -299.4, -291.6, 26.4, 28.6, CREAM, '#b9b2a2');
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) round(u + a * 3.5, -295.5 + b * 3.5, [[0.6, 28.2], [0.6, 29.8], [0.75, 30], [0.001, 31]], PALE, 8);
    round(u, -295.5, [[3.3, 28.4], [3.3, 29.6], [3.5, 29.8], ...dome(3.4, 29.8, 3.6, 0.9).slice(0, 7), [0.5, 33.6], [0.4, 34.4], [0.001, 35.2]], COPPER, 16);
  }
  for (const u of [-79.5, -194]) block(u - 4, u + 4, -300.2, -295.3, 26.4, 30, BRICK, '#a79f92');
  // the clock tower over Elizabeth Street
  const cu = -236.9, cv = -295.7;
  block(cu - 4.7, cu + 4.7, cv - 4.7, cv + 4.7, 26, 36.6, CREAM, null);
  four(cu, cv, 4.7, (b) => {
    for (let z = 27.4; z < 36; z += 1.6) b.box(-0.05, b.W + 0.05, z, z + 0.75, 0, 0.12, BRICK);
    b.box(0, 1.5, 26, 36.6, 0, 0.3, CREAM); b.box(b.W - 1.5, b.W, 26, 36.6, 0, 0.3, CREAM);
    for (const x of [-1.6, 0, 1.6]) b.pane(b.W / 2 + x - 0.4, b.W / 2 + x + 0.4, 28.6, 31.2, 0.2, '#2f383d', 1, 2);
    b.box(-0.3, b.W + 0.3, 36.2, 37, 0, 0.6, PALE);
  });
  block(cu - 4.4, cu + 4.4, cv - 4.4, cv + 4.4, 36.6, 43.6, CREAM, PALE);
  four(cu, cv, 4.4, (b) => {
    b.turned(b.W / 2, 0.1, [], CREAM);
    b.pane(b.W / 2 - 2, b.W / 2 + 2, 37.9, 41.9, 0.34, '#ffffff', 1, 1, [3, 0, 1]);
    b.ring(Array.from({ length: 25 }, (_, n) => { const a = Math.PI - n / 24 * Math.PI * 2; return [b.W / 2 + Math.cos(a) * 2, 39.9 + Math.sin(a) * 2]; }), 0.35, 0, 0.5, PALE);
    b.box(-0.4, b.W + 0.4, 42.9, 43.8, -0.5, 0.7, PALE); b.box(0, 1.2, 36.6, 43, 0, 0.25, PALE); b.box(b.W - 1.2, b.W, 36.6, 43, 0, 0.25, PALE);
  });
  block(cu - 3.4, cu + 3.4, cv - 3.4, cv + 3.4, 43.6, 48, CREAM, PALE);
  four(cu, cv, 3.4, (b) => { for (const x of [-1.7, 0, 1.7]) b.pane(b.W / 2 + x - 0.55, b.W / 2 + x + 0.55, 44.4, 47, 0.06, '#2c3235', 1, 1); b.box(-0.2, b.W + 0.2, 47.6, 48.2, -0.5, 0.4, PALE); });
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) round(cu + a * 3.6, cv + b * 3.6, [[1.05, 43.6], [1.05, 47.2], [1.25, 47.4], ...dome(1.15, 47.4, 1.5)], PALE, 12);
  round(cu, cv, [[2.9, 48], [2.7, 53], [3.1, 53.2], [3.1, 53.8]], CREAM, 8, Math.PI / 8);
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, b = board(cu, cv, cu + Math.cos(a), cv + Math.sin(a)); b.pane(-0.5, 0.5, 49.2, 52.2, 2.66, '#2c3235', 1, 1); }
  round(cu, cv, [...dome(3, 53.8, 3.6, 0.8).slice(0, 7), [0.6, 57.2], [0.5, 58.4], [0.001, 60]], COPPER, 16);
  // the main entrance on the corner, under the dome
  const D = [-44.9, -305.2], e0 = [-33.2, -305.3], e1 = [-45.2, -293.3];
  const b = board(e0[0], e0[1], e1[0], e1[1]), W = b.W, m = W / 2, w = 4.3, spring = 13.4;
  b.box(0, m - w, 9, 24.6, 0, 1.6, CREAM); b.box(m + w, W, 9, 24.6, 0, 1.6, CREAM);
  b.pane(m - w, m + w, 13.9, 17.7, 0.3, '#3d4c50', 8, 2, [0, 0.4, 0.75]);
  b.box(m - w, m + w, 9, 13.9, 0, 0.12, '#33383a'); b.box(m - w, m + w, 13.0, 13.9, 0, 1.2, '#c8b14e');
  for (let k = 0; k < 9; k++) b.pane(m - w + 0.5 + k * 0.92 - 0.36, m - w + 0.5 + k * 0.92 + 0.36, 13.2, 13.92, 1.24, '#ffffff', 1, 1, [3, 0, 1]);
  b.ring(b.archTop(m - w, m + w, spring, spring + 4.3, 0.2, 1.6, CREAM, 'a'), 0.9, 1.5, 1.95, PALE);
  b.box(m - w, m + w, 17.7, 20.4, 0, 1.6, CREAM);
  b.box(m - w - 0.4, m + w + 0.4, 20.2, 20.8, 1.4, 2.1, PALE);
  for (let k = 0; k <= 5; k++) b.box(m - w + k * w * 0.4 - 0.32, m - w + k * w * 0.4 + 0.32, 20.8, 23.6, 0.4, 1.7, PALE);
  b.pane(m - w, m + w, 20.8, 23.6, 0.35, '#33403f', 10, 1, [0, 0.7, 0.6]); b.box(m - w, m + w, 23.6, 24.6, 0, 1.6, CREAM);
  b.slab([[0, 24.6], [W, 24.6], [W, 26], [m + 5.6, 26], [m, 30.2], [m - 5.6, 26], [0, 26]], 0, 1.7, CREAM);
  for (const s of [-1, 1]) b.slab([[m, 30.7], [m, 30], [m + s * 6, 25.7], [m + s * 6, 26.4]], 0, 2.3, PALE);
  b.pane(m - 1, m + 1, 25.2, 27.2, 1.75, '#ffffff', 1, 1, [3, 0, 1]);
  for (const x of [1.1, W - 1.1]) { b.turned(x, 0.8, [[1.5, 9], [1.5, 27.6], [1.8, 27.9], [1.8, 28.4], ...dome(1.6, 28.4, 2.2)], CREAM, 14); }
  round(...D, [[8.3, 26.4], [8.3, 28], [7.7, 28], [7.7, 31.4], [8.4, 31.7], [8.4, 32.2]], CREAM, 32);
  for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, f = board(D[0], D[1], D[0] + Math.cos(a), D[1] + Math.sin(a)); f.pane(-0.75, 0.75, 28.6, 30.8, 7.74, '#2f3a3c', 2, 1); f.box(-1.15, -0.85, 28, 31.4, 7.4, 8, PALE); f.box(0.85, 1.15, 28, 31.4, 7.4, 8, PALE); }
  round(...D, [[7.9, 32.2], [7.8, 33.4], [7.5, 35], [6.7, 37], [5.3, 38.9], [3.4, 40.3], [2, 40.9], [2, 41.2]], COPPER, 32);
  for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8 + Math.PI / 16, f = board(D[0], D[1], D[0] + Math.cos(a), D[1] + Math.sin(a)); [[7.95, 32.2, 7.9, 34], [7.9, 34, 7.2, 36.2], [7.2, 36.2, 5.4, 38.95], [5.4, 38.95, 2, 41]].forEach(([r0, z0, r1, z1]) => { const c = rgb(shade(COPPER, 1.18)), P = (x, y, z) => f.at(x, y, z); f.solid.face([P(-0.11, z0, r0 + 0.12), P(0.11, z0, r0 + 0.12), P(0.11, z1, r1 + 0.12), P(-0.11, z1, r1 + 0.12)], c); }); }
  round(...D, [[1.5, 41.2], [1.5, 43.2], [1.9, 43.4], [1.7, 43.8], [0.5, 45.2], [0.12, 46.4], [0.001, 48]], shade(COPPER, 0.95), 12);
  east(-321.5, -305.4, -31.2, CREAM, brick(4)); south(-60.4, -30.8, -321.7, CREAM, brick(8)); front(-60.4, -304, -60.4, -321.5, CREAM, brick(4));
  // the verandah that runs the length of Flinders Street
  const awn = board(-52, V, -340, V - 0.6), dark = '#40474b';
  awn.box(0, awn.W, 9.6, 10.3, 0, 4.4, WHITE); awn.box(0, awn.W, 9.1, 9.75, 4.2, 4.5, '#7f8a84');
  for (let x = 6; x < awn.W; x += 12) { const f = 4.6; awn.box(x - 0.12, x + 0.12, 3, 9.6, f - 0.6, f - 0.36, dark); }
  awn.box(0, awn.W, 2.6, 9.7, 0, 0.34, '#6d5a48');
  for (let x = 1; x < awn.W - 5; x += 6) { awn.pane(x, x + 4.6, 5, 9, 0.38, ['#8d7a5e', '#7d8488', '#96805a'][Math.floor(x) % 3], 3, 1, [2, (x * 0.137) % 1, 0.3]); awn.box(x, x + 4.6, 8.5, 9.3, 0.3, 0.55, ['#20262b', '#6d2526', '#22344c', '#e9e4d6', '#2b4a3c'][Math.floor(x / 6) % 5]); }
}

function cathedral(K) {
  const { block, pitch, round, four, north, south, east, west, board } = K, S = '#b9a274', L = '#d9c79c', G = '#7d8078', ROOF = '#7b6a5c', SP = '#c08f62', g = 8.5;
  const lancet = (n, o = {}) => ({ n, r: 1, ww: 0.42, wh: 0.82, t: 'p', g: 2, trim: L, ...o });
  const bands = (b, x0, x1, z0, z1) => { for (let z = z0; z < z1; z += 2.1) b.box(x0, x1, z, z + 0.6, 0, 0.36, L); };
  // nave, choir and aisles
  block(28, 40.4, -243, -170.4, g, 30.6, S, null); pitch(27.4, 41, -243, -170.4, 30.6, 37.4, 'v', ROOF, S);
  block(23.2, 45.1, -243, -200, g, 19, S, null); block(23.4, 45.1, -186.6, -178, g, 19, S, null);
  for (const [a, b] of [[-243, -200], [-186.6, -178]]) {
    const w = board(23.1, b, 23.1, a), e = board(45.2, a, 45.2, b), c = rgb(ROOF);
    for (const f of [w, e]) f.solid.face([f.at(0, 19, 0.5), f.at(f.W, 19, 0.5), f.at(f.W, 23.2, -5), f.at(0, 23.2, -5)], c);
  }
  const aisle = (n) => [['b', null, 13.4, { c: G }], ['w', 13.4, 18.6, lancet(n)], ['co', 18.6, 19.2, { d: 0.25, c: L }]], clear = (n) => [['b', 22.8, 23.6, { c: L }], ['w', 23.6, 30, lancet(n, { pil: 0.5 })], ['co', 30, 30.8, { d: 0.3, c: L }]];
  west(-242.8, -200, 23.1, S, aisle(12)); east(-242.8, -200, 45.2, S, aisle(12)); west(-242.8, -200, 27.9, S, clear(12)); east(-242.8, -200, 40.5, S, clear(12));
  west(-186.6, -170.4, 27.9, S, clear(4)); east(-186.6, -170.4, 40.5, S, clear(4)); west(-186.6, -178, 23.3, S, aisle(2)); east(-186.6, -178, 45.2, S, aisle(2));
  north(28, 40.4, -170.3, S, [['b', null, 17, { c: G }], ['b', 17, 18, { c: L }], ['w', 18, 30.6, { n: 3, r: 1, ww: 0.55, wh: 0.86, t: 'p', g: 2, trim: L }], ['gable', 30.6, 38, { w: 13, at: 0.5 }]]);
  for (let v = -240; v < -200; v += 7.1) for (const u of [22.4, 45]) block(u, u + 0.9, v - 0.5, v + 0.5, g, 17.8, L);
  // transepts
  block(20, 51.1, -199.8, -186.8, g, 28.5, S, null); pitch(20, 51.1, -200.2, -186.4, 28.5, 37, 'u', ROOF, S);
  for (const f of [west, east]) f(-199.8, -186.8, f === west ? 19.9 : 51.2, S, [['b', null, 13, { c: G }], ['w', 13, 18.4, lancet(3, { ww: 0.3 })], ['b', 18.4, 20.4, { c: L }], ['w', 20.4, 28.5, { n: 1, r: 1, ww: 0.5, wh: 0.9, t: 'p', g: 4, trim: L }], ['gable', 28.5, 37.4, { w: 13, at: 0.5 }]]);
  // the central tower and spire
  const cu = 34.1, cv = -193.1, H = 6.6;
  block(cu - H, cu + H, cv - H, cv + H, 30, 61.6, SP, S);
  four(cu, cv, H, (b) => {
    drawFront(null, null, { board: b, c: SP, g: [30, 30, 30, 30, 30], k: [['w', 37.6, 41, { n: 6, r: 1, ww: 0.4, wh: 0.7, t: 'p', c: S }], ['w', 41, 50, { n: 3, r: 1, ww: 0.3, wh: 0.75, t: 'p', g: 2, trim: L }], ['b', 50, 51, { c: L, d: 0.5 }], ['w', 51, 59.4, { n: 3, r: 1, ww: 0.5, wh: 0.86, t: 'p', g: 2, trim: L, pil: 0.4 }], ['co', 59.4, 60.6, { d: 0.5, c: L }], ['bal', 60.6, 62.4, { c: L }]] }, 3);
    b.box(-0.6, 1.4, 30, 62, 0, 0.8, S); b.box(b.W - 1.4, b.W + 0.6, 30, 62, 0, 0.8, S);
    b.box(b.W / 2 - 1.2, b.W / 2 + 1.2, 61, 67.5, -3.2, -1.2, SP); b.pane(b.W / 2 - 0.7, b.W / 2 + 0.7, 63, 66.6, -1.15, '#2c2a26', 2, 1); b.slab([[b.W / 2 - 1.6, 67.5], [b.W / 2 + 1.6, 67.5], [b.W / 2, 71.5]], -3.6, -1.1, L);
  });
  const pin = (u, v, z, r, h) => round(u, v, [[r, z], [r, z + h * 0.45], [r * 1.3, z + h * 0.47], [0.001, z + h]], S, 8, Math.PI / 8);
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) pin(cu + a * 6, cv + b * 6, 61.6, 1.15, 13);
  round(cu, cv, [[5.7, 61.6], [5.1, 68], [0.12, 100.4], [0.001, 100.5]], SP, 8, Math.PI / 8); round(cu, cv, [[0.08, 100], [0.08, 103]], '#c9a84a', 6);
  for (const z of [72, 78, 84]) { const r = 5.1 * (100.4 - z) / 32.4; round(cu, cv, [[r + 0.12, z], [r + 0.1, z + 0.5]], L, 8, Math.PI / 8); }
  // the two towers on Flinders Street
  for (const u of [24.9, 43.3]) {
    const v = -247.2, h = 4.2;
    block(u - h, u + h, v - h, v + h, g, 40.4, S, S);
    four(u, v, h, (b, k) => {
      drawFront(null, null, { board: b, c: S, g: [g, g, g, g, g], k: [['b', null, 14.6, { c: G }], ['b', 14.6, 15.2, { c: L, d: 0.45 }], ['w', 15.2, 22.6, { n: 1, r: 1, ww: 0.26, wh: 0.9, t: 'p', g: 2, trim: L, c: G }], ['b', 22.6, 23.4, { c: L, d: 0.45 }], ['w', 23.4, 27.4, { n: 2, r: 1, ww: 0.24, wh: 0.72, t: 'p', trim: L }], ['b', 27.4, 32, { c: G }], ['co', 32, 32.6, { d: 0.25, c: L }], ['w', 32.6, 36, { n: 5, r: 1, ww: 0.5, wh: 0.72, t: 'p', c: SP }], ['w', 36, 39, { n: 4, r: 1, ww: 0.4, wh: 0.7, t: 'p', c: SP }], ['co', 39, 40.4, { d: 0.35, c: L }]] }, 11 + k);
      b.ring(Array.from({ length: 17 }, (_, n) => { const a = Math.PI - n / 16 * Math.PI * 2; return [b.W / 2 + Math.cos(a) * 0.9, 29.8 + Math.sin(a) * 0.9]; }), 0.3, 0.2, 0.5, L);
      bands(b, 0.9, b.W - 0.9, 16, 22);
      b.box(-0.5, 1.1, g, 38, 0, 0.75, L); b.box(b.W - 1.1, b.W + 0.5, g, 38, 0, 0.75, L);
      b.box(b.W / 2 - 0.8, b.W / 2 + 0.8, 40, 43.6, -2.6, -1, SP); b.pane(b.W / 2 - 0.45, b.W / 2 + 0.45, 40.9, 43.2, -0.95, '#2c2a26', 2, 1); b.slab([[b.W / 2 - 1.1, 43.6], [b.W / 2 + 1.1, 43.6], [b.W / 2, 46.2]], -2.8, -0.9, L);
    });
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) pin(u + a * 3.7, v + b * 3.7, 40.4, 0.7, 6.4);
    round(u, v, [[3.3, 40.4], [3, 44], [0.08, 60.7], [0.001, 60.8]], SP, 8, Math.PI / 8);
  }
  block(29.1, 39.1, -250.4, -243, g, 34.6, S, S);
  const f = board(29.1, -250.5, 39.1, -250.5), m = f.W / 2, dark = '#29333c';
  f.box(0, f.W, 17, 19, 0, 0.8, G); f.box(0, f.W, 19, 19.5, 0, 0.6, L);
  f.box(0, m - 1.5, g, 17, 0, 1.4, S); f.box(m + 1.5, f.W, g, 17, 0, 1.4, S); f.box(m - 1.5, m + 1.5, 15.6, 17, 0, 1.4, S);
  f.pane(m - 1.5, m + 1.5, g, 15.6, 0.1, '#3a2a20', 2, 1); f.ring(f.archTop(m - 1.5, m + 1.5, 13, 15.6, 0, 1.4, S, 'p'), 0.5, 1.3, 1.6, L);
  f.slab([[m - 2.8, 16.2], [m + 2.8, 16.2], [m, 19.4]], 0, 1.5, L);
  f.box(0, f.W, 19.5, 33, 0, 0.3, S);
  const win = (x0, x1, z0, z1, n) => { f.pane(x0, x1, z0, z1, 0.4, dark, n, 4, [0, 0.3, 0.9]); f.ring(f.archTop(x0, x1, z1 - (x1 - x0) * 0.75, z1, 0.3, 0.55, S, 'p'), 0.35, 0.3, 0.9, L); };
  win(m - 2.3, m + 2.3, 20.2, 30.4, 4); win(m - 4.4, m - 3, 20.6, 27.6, 1); win(m + 3, m + 4.4, 20.6, 27.6, 1);
  for (let x = 0.5; x < f.W - 0.6; x += 0.92) f.box(x, x + 0.4, 31.4, 33.6, 0.3, 0.65, L);
  f.box(0, f.W, 33.6, 34.8, -0.4, 0.8, L); f.slab([[m - 3.2, 34.8], [m + 3.2, 34.8], [m, 38.6]], -0.5, 0.6, S);
  round(34.1, -250.3, [[0.1, 38.4], [0.1, 40.2]], L, 6);
  // steps up from the street
  for (let k = 0; k < 4; k++) block(30.4 - k * 0.4, 37.8 + k * 0.4, -253.4 - k * 0.45, -250, 8, 10 - k * 0.3, '#8d9294', '#9ba0a2');
}

// Federation Square's folded skins: sandstone, zinc and glass triangles.
function square(K, shapes) {
  const { at, mass, board, pitch } = K, SKIN = [['#d8c3a0', '#cdb48e', '#dfcdaf'], ['#8f999d', '#7f8a8f', '#a2abad'], ['#4e6468', '#5d7478', '#6d8385']];
  const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const skin = (ring, z0, z1, mix) => {
    ring.forEach((p, k) => {
      const q = ring[(k + 1) % ring.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L < 1.5) return;
      // rings run anticlockwise, so walking along an edge the outside is on the right: left end first
      const b = board(p[0], p[1], q[0], q[1]), n = Math.max(1, Math.round(L / 2.6)), r = Math.max(1, Math.round((z1 - z0) / 2.9)), w = L / n, h = (z1 - z0) / r, id = Math.round(p[0] * 3 + p[1]);
      b.box(0, L, z0 - 0.5, z0, -0.2, 0.7, '#4b5357');
      for (let i = 0; i < n; i++) for (let j = 0; j < r; j++) {
        const flip = hash(i + id, j) > 0.5, A = [w * i, z0 + h * j], B = [w * (i + 1), z0 + h * j], C = [w * (i + 1), z0 + h * (j + 1)], D = [w * i, z0 + h * (j + 1)];
        for (const t of flip ? [[A, B, C], [A, C, D]] : [[A, B, D], [B, C, D]]) {
          const cx = (t[0][0] + t[1][0] + t[2][0]) / 3, cz = (t[0][1] + t[1][1] + t[2][1]) / 3;
          // big drifting patches, broken up at the edges
          const f = Math.sin(cx * 0.42 + id) + Math.sin(cz * 0.5 + cx * 0.23 + id * 2) + (hash(cx + id, cz) - 0.5) * 1.1, s = f > mix[0] ? 0 : f > mix[1] ? 1 : 2;
          const c = SKIN[s][Math.floor(hash(cz, cx + id) * 3)], out = s === 2 ? 0.12 : 0.34 + hash(cx, cz + 5) * 0.14;
          const g = [cx, cz], inner = t.map(([x, y]) => [x + (g[0] - x) * 0.035, y + (g[1] - y) * 0.035]);
          if (s === 2) { const v = inner.map(([x, y]) => b.at(x, y, out)); b.glass.face(v, rgb(c), b.dir(0, 0, 1), { cell: [[0.3, 0.3], [0.7, 0.3], [0.5, 0.7]], pane: [[6, 6], [6, 6], [6, 6]], look: Array(3).fill([1, hash(cx, cz), 0.3]) }); }
          else b.slab(inner, 0, out, c);
        }
      }
    });
  };
  for (const [z0, z1, ring] of shapes) {
    const cu = ring.reduce((s, p) => s + p[0], 0) / ring.length, cv = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    if (z1 - z0 < 5 && z0 > 15) { mass(ring, z0, z1, '#8b9599', '#a9afb0'); continue; }
    mass(ring, z0 - 1, z1, '#59646a', '#a3a9aa');
    if (cu < 70 && cv > -330) { ring.forEach((p, k) => { const q = ring[(k + 1) % ring.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 1.5) return; const b = board(p[0], p[1], q[0], q[1]); for (let z = z0; z < z1 - 0.3; z += 1.5) for (let x = 0; x < L; x += 3) b.box(x + 0.03, Math.min(L, x + 2.97), z + 0.03, z + 1.47, 0, 0.12, ['#8d989d', '#949fa3', '#87929a'][Math.floor(hash(x + p[0], z) * 3)]); b.pane(L * 0.3, L * 0.7, z0 + 9, z0 + 12, 0.16, '#39474d', 3, 1); }); continue; }
    if (z0 > 14) { skin(ring, z0, z1, [0.1, -1.1]); continue; }
    const base = Math.min(z0 + 4.2, z1 - 1);
    ring.forEach((p, k) => { const q = ring[(k + 1) % ring.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L > 2.5) board(p[0], p[1], q[0], q[1]).pane(0.3, L - 0.3, z0 - 0.5, base - 0.5, 0.1, '#4b5a5f', Math.max(1, Math.round(L / 2.4)), 1, [2, hash(p[0], p[1]), 0.3]); });
    skin(ring, base, z1, cu > 80 ? [0.0, -1.0] : [0.6, -0.4]);
  }
  // the glass atrium between the galleries
  const b = board(162.6, -295.6, 184.8, -296.4);
  b.pane(0, b.W, 11.5, 29.6, 0.6, '#4d7a78', 1, 1, [1, 0.5, 0.4]);
  for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) { const w = b.W / 9, h = 18 / 7, x = i * w, z = 11.5 + j * h, f = hash(i, j + 40) > 0.5, p = f ? [x, z] : [x + w, z], q = f ? [x + w, z + h] : [x, z + h], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy), ox = -dy / l * 0.09, oy = dx / l * 0.09; b.slab([[p[0] - ox, p[1] - oy], [q[0] - ox, q[1] - oy], [q[0] + ox, q[1] + oy], [p[0] + ox, p[1] + oy]], 0.5, 0.85, '#cfd8d6'); b.box(x, x + w, z - 0.07, z + 0.07, 0.5, 0.8, '#cfd8d6'); }
}

function towers(K, { land }) {
  const { block, round, four, board, pitch } = K;
  // The Melbourne Walk site between Bourke and Little Collins Streets has no building in the 2023 survey.
  // These are the buildings the 2018 scan shows there.
  { const V = 173.5, g = { g: [9.8, 9.8, 9.8, 9.8, 9.8] }, l = { g: [6.6, 6.6, 6.6, 6.6, 6.6] }, shop = (z1, n, c, sign, hall = 0) => ['shop', null, z1, { n, c, sign, hall }], roof = '#a9aaa4';
    block(-140.2, -131.2, 158, V, 8, 16.2, '#7f8688', roof); block(-141, -122.5, 122, 158, 8, 30.4, '#c3c1b8', roof);
    block(-131.2, -120, 158, V, 8, 32, '#a3743f', roof); block(-120, -113.8, 122, V, 8, 31.8, '#cfcfc8', roof); block(-122.5, -120, 122, 158, 8, 30.4, '#c3c1b8', roof); block(-124.2, -112.5, 78.2, 122, 5, 37.8, '#d8d5c6', roof);
    K.north(-140, -131.4, V, '#6d7577', [shop(14.4, 2, '#454b4d', '#2c5a78', 1), ['b', 14.4, 16.2, {}]], g);
    K.north(-131, -120, V, '#a3743f', [shop(15, 3, '#54402a', '#262322'), ['w', 15, 28.6, { n: 8, r: 4, ww: 0.62, wh: 0.84, pil: 0.3, sp: '#7c5a34' }], ['b', 28.6, 32, { d: 0.3 }]], g);
    K.north(-120, -113.8, V, '#dadad4', [shop(17.6, 2, '#62686a', '#3a3f42', 1), ['cw', 17.6, 30.4, { n: 5, r: 5, mc: '#4a5a5c', sp: '#2b393c' }], ['b', 30.4, 31.8, {}]], g);
    K.south(-124, -112.7, 78.2, '#d8d5c6', [shop(13.5, 3, '#55585a', '#6c2b2b'), ['b', 13.5, 16.5, {}], ['w', 16.5, 37, { n: 4, r: 6, ww: 0.82, wh: 0.44, g: 2 }], ['b', 37, 37.8, {}]], l);
    for (let a = -141; a < -112.6; a += 0.7) for (let b = a > -124 ? 78.5 : 122; b < V; b += 0.7) { const [x, y] = K.at(a, b); land.fill(x, -y); } }
  // Town Hall clock tower
  const S = '#b7ad93', L = '#d2c9b0', u = 18.3, v = -24.6;
  block(u - 2.9, u + 2.9, v - 2.9, v + 2.9, 28, 45.4, S, L);
  four(u, v, 2.9, (b) => {
    const m = b.W / 2;
    b.pane(m - 0.7, m + 0.7, 31, 35, 0.1, '#30383a', 2, 2); b.ring(b.archTop(m - 0.7, m + 0.7, 34.2, 35, 0, 0.2, S, 'a'), 0.25, 0, 0.35, L);
    b.box(-0.2, b.W + 0.2, 36, 36.7, 0, 0.4, L); b.pane(m - 1.35, m + 1.35, 37.9, 40.6, 0.22, '#ffffff', 1, 1, [3, 0, 1]);
    b.ring(Array.from({ length: 25 }, (_, n) => { const a = Math.PI - n / 24 * Math.PI * 2; return [m + Math.cos(a) * 1.35, 39.25 + Math.sin(a) * 1.35]; }), 0.28, 0, 0.35, L);
    b.box(-0.3, b.W + 0.3, 41.6, 42.4, 0, 0.6, L); for (const x of [0, b.W - 0.7]) b.box(x, x + 0.7, 28, 45, 0, 0.25, L);
    b.pane(m - 0.6, m + 0.6, 43, 44.6, 0.1, '#30383a', 1, 1); b.box(-0.35, b.W + 0.35, 45, 45.6, -0.5, 0.5, L);
  });
  round(u, v, [[3.7, 45.6], [3.3, 46.4], [2.1, 47.8], [1.2, 48.8]], '#6d6a62', 4, Math.PI / 4);
  round(u, v, [[1, 48.8], [1, 51], [1.25, 51.2], ...dome(1.1, 51.2, 1.4)], L, 8, Math.PI / 8); round(u, v, [[0.07, 52], [0.07, 55]], '#4b4f52', 5);
  pitch(37, 70, -18, 14, 36, 41, 'v', '#a9aca6', '#c9c6b8');
  // Manchester Unity's corner tower
  const M = '#e2d9c0', q = [-24.2, -26.2];
  const tier = (h, z0, z1, n) => { block(q[0] - h, q[0] + h, q[1] - h, q[1] + h, z0, z1, M, M); four(q[0], q[1], h, (b) => { for (let k = 0; k <= n; k++) b.box(b.W * k / n - 0.28, b.W * k / n + 0.28, z0, z1 + 1.2, 0, 0.5, M); for (let k = 0; k < n; k++) b.pane(b.W * k / n + 0.35, b.W * (k + 1) / n - 0.35, z0 + 0.8, z1 - 0.8, 0.06, '#3b464b', 1, Math.max(2, Math.round((z1 - z0) / 3))); }); };
  tier(4.4, 44, 58, 4); tier(3.4, 58, 64, 3); tier(2.3, 64, 68, 2);
  round(...q, [[1.5, 68], [1.2, 71], [0.35, 73], [0.12, 78], [0.001, 80]], M, 8, Math.PI / 8);
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) round(q[0] + a * 4.2, q[1] + b * 4.2, [[0.6, 58], [0.6, 61], [0.001, 64]], M, 4, Math.PI / 4);
  // the Forum's clock tower and minaret
  const F = '#cfc6ac', T = '#8fb0a0';
  { const cu = 207.3, cv = -256.3;
    four(cu, cv, 4.4, (b, k) => { if (k !== 2) return; for (const x of [-2.6, 0, 2.6]) { b.pane(b.W / 2 + x - 0.65, b.W / 2 + x + 0.65, 14.5, 30.5, 0.15, '#2d2924', 1, 8); b.ring(b.archTop(b.W / 2 + x - 0.65, b.W / 2 + x + 0.65, 29.8, 30.5, 0.1, 0.25, F, 'a'), 0.3, 0, 0.45, '#efe6cd'); } b.box(-0.2, b.W + 0.2, 44.6, 46.8, 0, 0.6, F); });
    round(cu, cv, [[4.1, 46.4], [4, 49], [3.5, 50.6]], F, 12); four(cu, cv, 3.6, (b) => { b.pane(b.W / 2 - 1.3, b.W / 2 + 1.3, 47.2, 49.8, 0.55, '#ffffff', 1, 1, [3, 0, 1]); });
    round(cu, cv, [[3.4, 50.4], [3.7, 51.4], [3.6, 52.8], [2.9, 54.2], [1.6, 55.3], [0.4, 56.2], [0.001, 57.4]], T, 20);
    const mu = 176.6, mv = -251.4; block(mu - 1.7, mu + 1.7, mv - 1.7, mv + 1.7, 28, 40, F, F); round(mu, mv, [[1.9, 40], [1.9, 40.5], [1.35, 40.6], [1.35, 43.4], [1.7, 43.6], [1.7, 44]], F, 12); round(mu, mv, [[1.35, 44], [1.5, 44.7], [1.1, 45.8], [0.3, 46.6], [0.001, 47.6]], T, 14); }
  // the stone offices beside St Paul's: the long side over the cathedral, and its turret
  { const C = '#c9bb98', L2 = '#ddd1b1', win = (n) => ({ n, r: 1, ww: 0.42, wh: 0.7, trim: L2, g: 2 });
    K.west(-260.3, -194, 71.75, C, [['b', null, 15, { c: '#a89b7c' }], ['w', 15, 19.4, win(14)], ['co', 19.4, 20, { d: 0.25, c: L2 }], ['w', 20, 24.4, win(14)], ['w', 24.4, 28.8, win(14)], ['w', 28.8, 33.2, { ...win(14), t: 'a' }], ['co', 33.2, 34, { d: 0.35, c: L2 }], ['w', 34, 37.6, { ...win(18), t: 'p', g: 1 }], ['co', 37.6, 38.6, { d: 0.5, dent: 1, c: L2 }], ['gable', 38.6, 43.4, { w: 9, at: 0.42 }], ['gable', 38.6, 43.4, { w: 9, at: 0.8 }]]);
    const cu = 75.1, cv = -244.6; block(cu - 3, cu + 3, cv - 3.2, cv + 3.2, 36, 47.4, C, L2);
    four(cu, cv, 3.1, (b) => { drawFront(null, null, { board: b, c: C, g: [36, 36, 36, 36, 36], k: [['w', 39, 42.6, { n: 3, r: 1, ww: 0.42, wh: 0.7, trim: L2 }], ['w', 42.6, 46.6, { n: 3, r: 1, ww: 0.44, wh: 0.76, t: 'a', trim: L2 }], ['co', 46.6, 47.6, { d: 0.45, c: L2 }]] }, 41); });
    round(cu, cv, [[2.5, 47.4], [2.3, 50], [2.7, 50.2], [2.2, 51.6], [1, 53], [0.001, 54.6]], L2, 8, Math.PI / 8); }
  // Scots' Church spire
  { const cu = 200.8, cv = -17.8, C = '#a08a68'; block(cu - 3.4, cu + 3.4, cv - 3.4, cv + 3.4, 22, 52, C, C);
    four(cu, cv, 3.4, (b) => { drawFront(null, null, { board: b, c: C, g: [22, 22, 22, 22, 22], k: [['w', 26, 38, { n: 1, r: 1, ww: 0.3, wh: 0.8, t: 'p', g: 2, trim: '#d0bf9a' }], ['b', 38, 39, { c: '#d0bf9a' }], ['w', 39, 50, { n: 2, r: 1, ww: 0.4, wh: 0.84, t: 'p', trim: '#d0bf9a' }], ['co', 50, 52, { d: 0.4, c: '#d0bf9a' }]] }, 31); });
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) round(cu + a * 3, cv + b * 3, [[0.55, 52], [0.55, 54], [0.001, 58]], C, 8);
    round(cu, cv, [[3.1, 52], [2.8, 55], [0.1, 84], [0.001, 84.2]], '#b39c78', 8, Math.PI / 8); }
  // the General Post Office clock tower at Bourke and Elizabeth Streets
  { const cu = -215, cv = 209, C = '#cbb996', L2 = '#ddcfae', D = '#b9a98a', h = 4.1, ring = (b, x, z, r, w, c) => b.ring(Array.from({ length: 25 }, (_, n) => { const a = Math.PI - n / 24 * Math.PI * 2; return [x + Math.cos(a) * r, z + Math.sin(a) * r]; }), w, 0, 0.4, c);
    block(cu - h, cu + h, cv - h, cv + h, 30, 52.4, C, L2);
    four(cu, cv, h, (b) => { const m = b.W / 2;
      for (const x of [0, b.W - 1.3]) { b.box(x, x + 1.3, 33.4, 45, 0, 0.32, L2); b.box(x + 0.1, x + 1.2, 46.2, 51.4, 0, 0.3, L2); }
      b.pane(m - 0.75, m + 0.75, 34.2, 38, 0.1, '#30383a', 2, 2); b.ring(b.archTop(m - 0.75, m + 0.75, 37.2, 38, 0, 0.2, C, 'a'), 0.3, 0, 0.4, L2);
      b.box(-0.25, b.W + 0.25, 39, 39.7, 0, 0.5, D);
      for (const x of [-0.75, 0.75]) b.pane(m + x - 0.4, m + x + 0.4, 40.6, 43, 0.1, '#30383a', 1, 1);
      b.box(-0.45, b.W + 0.45, 45, 46.2, -0.4, 0.75, D);
      b.pane(m - 1.9, m + 1.9, 46.8, 50.6, 0.3, '#ffffff', 1, 1, [3, 0, 1]); ring(b, m, 48.7, 1.95, 0.35, '#5b5548');
      b.box(-0.5, b.W + 0.5, 51.6, 52.7, -0.5, 0.8, D);
      for (let x = 0.2; x < b.W; x += 0.7) b.box(x, x + 0.32, 51.2, 51.6, 0, 0.6, L2); });
    // the steep red-brown roof, the open belfry and its cap
    round(cu, cv, [[5.6, 52.7], [4.9, 54.4], [4.3, 56], [4.5, 56.3]], '#8a5f4b', 4, Math.PI / 4);
    four(cu, cv, 3.4, (b) => { const m = b.W / 2; b.box(m - 0.7, m + 0.7, 53, 55.2, -0.6, 0.2, L2); b.pane(m - 0.35, m + 0.35, 53.6, 54.9, 0.24, '#30383a', 1, 1); });
    round(cu, cv, [[2.5, 56.3], [2.5, 61.4], [2.95, 61.6], [2.95, 62.2]], C, 8, Math.PI / 8);
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, b = board(cu, cv, cu + Math.cos(a), cv + Math.sin(a)); b.pane(-0.5, 0.5, 57.2, 60.8, 2.36, '#2c3235', 1, 1); }
    round(cu, cv, [...dome(2.7, 62.2, 2.8, 0.8).slice(0, 7), [0.5, 65], [0.45, 66.2], [0.001, 67.6]], '#7b8a90', 16); round(cu, cv, [[0.06, 67], [0.06, 70]], '#4b4f52', 5);
    // flags over the entrances
    for (const [a, b, da, db] of [[-200, 205.2, 0, -1], [-219.4, 251.6, -1, 0]]) { const f = board(a, b, a + da, b + db); f.box(0, 3, 26.5, 26.58, -0.04, 0.04, '#d8d8d2'); f.box(1.4, 2.95, 25.4, 26.45, -0.03, 0.03, '#b3362c'); } }
  // St Michael's Uniting Church: striped brick bell tower on Collins Street
  { const cu = 253.1, cv = -16.4, C = '#80574a', L2 = '#d6c8a6', h = 3.15;
    block(cu - h, cu + h, cv - h, cv + h, 23, 60, C, C);
    four(cu, cv, h, (b) => { const m = b.W / 2;
      for (const x of [0, b.W - 0.8]) b.box(x, x + 0.8, 23, 60, 0, 0.28, L2);
      b.pane(m - 0.9, m + 0.9, 25, 29.6, 0.08, '#30302c', 2, 2); b.ring(b.archTop(m - 0.9, m + 0.9, 28.7, 29.6, 0, 0.2, C, 'a'), 0.35, 0, 0.35, L2);
      b.box(m - 0.18, m + 0.18, 39.4, 51.8, 0, 0.22, L2); b.box(0, b.W, 38.4, 39.4, 0, 0.3, L2);
      for (const x of [-1.15, 1.15]) for (const z of [42, 48.2]) { b.pane(m + x - 0.35, m + x + 0.35, z, z + 1.7, 0.08, '#30302c', 1, 1); b.box(m + x - 0.5, m + x + 0.5, z - 0.25, z, 0, 0.25, L2); }
      b.box(-0.1, b.W + 0.1, 51.8, 53.4, 0, 0.4, L2);
      for (const x of [-1.4, 0, 1.4]) { b.pane(m + x - 0.45, m + x + 0.45, 53.6, 56, 0.1, '#25262a', 1, 1); b.ring(b.archTop(m + x - 0.45, m + x + 0.45, 55.5, 56, 0, 0.25, C, 'a'), 0.22, 0, 0.35, L2); }
      b.box(-0.35, b.W + 0.35, 57, 58, 0, 0.6, L2); b.slab([[m - 2.4, 58], [m + 2.4, 58], [m, 62.4]], -0.6, 0.2, C); for (const s of [-1, 1]) b.slab([[m, 63], [m, 62.3], [m + s * 2.6, 57.9], [m + s * 2.6, 58.6]], -0.6, 0.4, L2); });
    round(cu, cv, [[4.4, 60], [0.001, 72.5]], '#655048', 4, Math.PI / 4); round(cu, cv, [[0.06, 72], [0.06, 74.5]], '#4b4f52', 5);
    const f = board(249.6, 7.2, 249.6, 3.6); f.box(0, f.W, 36.5, 41, -1.6, 0.2, C); round(251.4, 5.4, [[2.6, 41], [0.001, 47]], '#5b4a44', 4, Math.PI / 4); }
  // the Queen Victoria Women's Centre on Lonsdale Street: red brick towers with cream bands and little domes
  { const C = '#96503f', L2 = '#e0d2ad';
    for (const cu of [104.5, 120.1]) { const cv = 445.4, h = 2.95;
      block(cu - h, cu + h, cv - h, cv + h, 17, 40.6, C, L2);
      four(cu, cv, h, (b) => { const m = b.W / 2;
        for (const z of [20.2, 24.8, 30, 34.6]) b.box(-0.12, b.W + 0.12, z, z + 0.7, 0, 0.3, L2);
        for (const x of [0, b.W - 0.55]) b.box(x, x + 0.55, 17, 39.4, 0, 0.18, L2);
        for (const z of [21.8, 26.6, 31.6, 36.2]) for (const x of [-0.62, 0.62]) { b.pane(m + x - 0.38, m + x + 0.38, z, z + 2.1, 0.08, '#30383a', 1, 2); b.box(m + x - 0.5, m + x + 0.5, z + 2.1, z + 2.35, 0, 0.24, L2); b.box(m + x - 0.5, m + x + 0.5, z - 0.2, z, 0, 0.24, L2); }
        b.box(-0.3, b.W + 0.3, 39.2, 40, 0, 0.45, L2); b.box(-0.45, b.W + 0.45, 40, 40.8, -0.5, 0.65, L2); });
      block(cu - 2.1, cu + 2.1, cv - 2.1, cv + 2.1, 40.6, 44, C, L2);
      four(cu, cv, 2.1, (b) => { const m = b.W / 2; for (const x of [0, b.W - 0.6]) b.box(x, x + 0.6, 40.8, 43.4, 0, 0.2, L2); for (const x of [-0.6, 0.6]) { b.pane(m + x - 0.35, m + x + 0.35, 41.3, 42.9, 0.08, '#30383a', 1, 1); b.ring(b.archTop(m + x - 0.35, m + x + 0.35, 42.5, 42.9, 0, 0.2, C, 'a'), 0.16, 0, 0.3, L2); } b.box(-0.35, b.W + 0.35, 43.2, 44, -0.4, 0.5, L2); });
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) round(cu + a * 2.5, cv + b * 2.5, [[0.3, 40.8], [0.3, 41.8], [0.001, 42.8]], L2, 6);
      round(cu, cv, [[1.6, 44], [1.6, 45.6], [1.85, 45.8], ...dome(1.7, 45.8, 1.9)], L2, 8, Math.PI / 8); round(cu, cv, [[0.06, 47.4], [0.06, 49.6]], '#4b4f52', 5); } }
  // the banking chamber dome at 333 Collins Street
  { const cu = -319.5, cv = -65; round(cu, cv, [[5.6, 31], [5.6, 33.4], [6, 33.7], ...dome(5.6, 33.7, 4, 0.9).slice(0, 8), [0.7, 37.7], [0.7, 39.2], [0.001, 40.2]], '#8ba79a', 24); }
}

// Lines on the road, crossings, lamps, signals and trams along the detailed streets.
// The State Library of Victoria: the stone front with its portico and steps on Swanston Street, and the
// eight-sided domed reading room behind. Its window walls come from tools/melbourne_fronts.py.
function library(K, { pair, land }) {
  const { at, board, front, mass, block, round } = K, S = '#a7a08d', L = '#c6bfab', C = '#dcc89c', C2 = '#e6d6b0', ROOF = '#a4b0b6', P8 = Math.PI / 8;
  const [solid] = pair(...at(102.3, 590.4)), P = (u, v, z) => { const [x, y] = at(u, v); return [x, z, -y]; };
  // the front block, with the porch cut into it
  mass([[45.1, 546.4], [116.9, 546.6], [116.9, 549], [99.7, 549], [99.7, 556.9], [68.5, 556.9], [68.5, 624.2], [73.5, 624.2], [73.5, 631.9], [74.8, 634.9], [46, 634.9], [46, 623.2], [49.8, 623.2], [49.8, 601.7], [49.3, 579.7], [49.3, 558.5], [45.1, 558.5]], 22, 39.5, S, ROOF);
  block(45.1, 57, 546.4, 558.5, 39, 42.4, L, '#8f979a'); block(46, 74.8, 623.2, 634.9, 39, 42.4, L, '#8f979a');
  K.pitch(50, 68.4, 558.6, 623.1, 39.5, 42, 'v', ROOF, L);
  // steps, porch floor and eight columns
  const v0 = 579.4, v1 = 602, floor = 25.9;
  for (let k = 0; k < 8; k++) block(39.2 + k * 0.42, 50, v0 - (k < 4 ? 0.8 : 0), v1 + (k < 4 ? 0.8 : 0), 22, floor - (7 - k) * 0.2, '#bdb6a3', '#cfc8b5');
  for (const v of [v0 - 0.9, v1 - 0.3]) block(39.4, 45, v, v + 1.2, 22, 26.8, S, L);
  for (let k = 0; k < 8; k++) {
    const v = v0 + 1.5 + k * (v1 - v0 - 3) / 7, u = 44;
    block(u - 0.85, u + 0.85, v - 0.85, v + 0.85, floor, floor + 0.35, L); round(u, v, [[0.82, floor + 0.35], [0.72, floor + 0.8], [0.7, 29.5], [0.6, 34], [0.62, 34.1], [0.88, 34.9]], L, 16);
    block(u - 0.9, u + 0.9, v - 0.9, v + 0.9, 34.9, 35.2, L);
    // the long banners that hang between the columns
    if (k < 7) { const w = v + (v1 - v0 - 3) / 14, b = board(44.6, w + 0.75, 44.6, w - 0.75); b.box(0, 1.5, 28.6, 34.2, -0.04, 0.04, ['#c9473e', '#c9473e', '#e9e7df', '#3a4650', '#e9e7df', '#d8a93a', '#d8a93a'][k]); }
  }
  block(43, 50, v0, v1, 35.2, 37.6, L, L); block(42.6, 50, v0 - 0.4, v1 + 0.4, 37.6, 38.1, '#d3ccb8', ROOF);
  { const b = board(43, v1, 43, v0), W = b.W, m = W / 2;
    b.box(0, W, 36, 36.15, 0, 0.14, S); b.slab([[-0.2, 38.1], [W + 0.2, 38.1], [m, 42]], -6.5, -0.35, S);
    for (const s of [-1, 1]) b.slab([[m, 42.5], [m, 41.8], [m + s * (m + 0.5), 38], [m + s * (m + 0.5), 38.7]], -6.6, 0.45, '#d3ccb8');
    for (let x = 0.3; x < W - 0.3; x += 0.75) b.box(x, x + 0.36, 37.3, 37.6, 0, 0.3, '#d3ccb8');
    for (const s of [-1, 1]) solid.face([[m, 42.5, 0.45], [m + s * (m + 0.5), 38.7, 0.45], [m + s * (m + 0.5), 38.7, -7], [m, 42.5, -7]].map((p) => b.at(...p)), rgb(ROOF)); }
  // the reading room: eight tall cream walls
  const ring = [[91.9, 565.2], [112.5, 565.1], [127.3, 579.7], [127.5, 600.6], [112.9, 615.5], [92, 615.6], [77.2, 601], [77.1, 580]];
  mass(ring, 23, 53.4, C, '#b9b3a2');
  ring.forEach((p, k) => {
    const q = ring[(k + 1) % 8], main = k % 2 === 0, w = main ? { n: 5, r: 1, ww: 0.42, wh: 0.72, t: 'a', trim: C2, pil: 0.24 } : { n: 10, r: 3, ww: 0.42, wh: 0.66, sp: C };
    const [a, b] = [p, q], n = [b[1] - a[1], a[0] - b[0]], l = Math.hypot(...n), o = 0.04;
    front(a[0] + n[0] / l * o, a[1] + n[1] / l * o, b[0] + n[0] / l * o, b[1] + n[1] / l * o, C, main ? [['b', 40, 46.6, {}], ['w', 46.6, 51.6, w], ['co', 51.6, 53.6, { d: 0.8, c: C2 }]] : [['b', 40, 41.6, {}], ['w', 41.6, 51.6, w], ['co', 51.6, 53.6, { d: 0.8, c: C2 }]], { g: [38, 38, 38, 38, 38] });
  });
  block(74.6, 77.4, 584.7, 596.4, 36, 45.6, C, C2);
  // the drum with its curved buttresses, then the ribbed glass dome
  const cu = 102.3, cv = 590.4, k8 = 1 / Math.cos(P8);
  round(cu, cv, [[20.2 * k8, 53.2], [20.2 * k8, 56.4], [20.8 * k8, 56.5], [20.8 * k8, 57.1], [19.2 * k8, 57.2]], C, 8, P8);
  const D = [[19.2, 57.1], [17.4, 58.7], [14.6, 60.7], [11, 62.6], [7, 64.1], [3.4, 64.9]];
  [['#a3b2bb', 0, 2], ['#7f929c', 1, 2], ['#8ea0a9', 2, 3], ['#a3b2bb', 3, 4], ['#b3c0c6', 4, 5]].forEach(([c, a, b]) => round(cu, cv, D.slice(a, b + 1 - (a === 0 ? 1 : a === 1 ? 0 : 0)).map(([r, z]) => [r * k8, z]), c, 8, P8));
  const spot = (r, a, z) => P(cu + Math.sin(a) * r, cv + Math.cos(a) * r, z);
  for (let k = 0; k < 8; k++) {
    const a = P8 + k * Math.PI / 4;
    for (let n = 0; n < 5; n++) {
      const [r0, z0] = D[n], [r1, z1] = D[n + 1];
      const bar = (t, w, up, c) => {
        // t runs across one of the eight faces, 0 at one rib and 1 at the next
        const e = (r, z, s) => { const A = [Math.sin(a) * r * k8, Math.cos(a) * r * k8], B = [Math.sin(a + Math.PI / 4) * r * k8, Math.cos(a + Math.PI / 4) * r * k8], l = Math.hypot(B[0] - A[0], B[1] - A[1]), f = t + s * w / l; return P(cu + A[0] + (B[0] - A[0]) * f, cv + A[1] + (B[1] - A[1]) * f, z + up); };
        solid.face([e(r0, z0, -1), e(r0, z0, 1), e(r1, z1, 1), e(r1, z1, -1)], rgb(c));
      };
      bar(0.001, 0.55, 0.22, C2); bar(0.999, 0.55, 0.22, C2);
      if (n < 4) for (const t of [0.17, 0.33, 0.5, 0.67, 0.83]) bar(t, 0.07, 0.07, '#cfd8dc');
    }
    // arched windows and a buttress on each corner of the drum
    const m = a + Math.PI / 8, nu = Math.sin(m), nv = Math.cos(m), x = cu + nu * 20.25, y = cv + nv * 20.25, b = board(x + nv, y - nu, x - nv, y + nu);
    const out = b.n[0] * (at(nu, nv)[0]) - b.n[1] * (at(nu, nv)[1]) > 0 ? b : board(x - nv, y + nu, x + nv, y - nu);
    for (const o of [-4, 4]) { out.pane(1 + o - 0.75, 1 + o + 0.75, 53.7, 55.9, 0.06, '#39424a', 2, 2); out.ring(out.archTop(1 + o - 0.75, 1 + o + 0.75, 55.1, 55.9, 0, 0.18, C, 'a'), 0.28, 0, 0.3, C2); }
    const s0 = spot(20 * k8, a, 0), tb = board(cu + Math.sin(a) * 20 * k8, cv + Math.cos(a) * 20 * k8, cu + Math.sin(a) * 27 * k8, cv + Math.cos(a) * 27 * k8);
    if (s0) tb.slab([[0, 53.3], [5.4, 53.3], [4.4, 53.8], [2.4, 54.6], [0.9, 55.8], [0, 57]], -0.45, 0.45, C2), tb.slab([[0, 53.3], [0, 57], [0.9, 55.8], [2.4, 54.6], [4.4, 53.8], [5.4, 53.3]], 0.45, 0.46, C2);
  }
  round(cu, cv, [[3.7, 64.7], [3.7, 65.5], [3.3, 65.6], [2, 66.3], [0.001, 66.9]], '#c4ced2', 8, P8);
  for (let u = 39; u < 50; u += 0.5) for (let v = v0; v < v1; v += 0.5) { const [x, y] = at(u, v); land.fill(x, -y); }
}

// RMIT Building 1 on La Trobe Street: the corner tower with its steep spire
function rmit(K) {
  const { block, four, round, pitch } = K, C = '#b59c78', L = '#d3bb92', u = 120.6, v = 672.3, h = 3.3;
  block(u - h, u + h, v - h, v + h, 24, 56, C, L);
  four(u, v, h, (b) => drawFront(null, null, { board: b, c: C, g: [25.8, 25.8, 25.8, 25.8, 25.8], k: [['w', 28.6, 38, { n: 1, r: 2, ww: 0.42, wh: 0.7, t: 'a', g: 2, trim: L }], ['co', 38, 38.8, { d: 0.3, c: L }], ['w', 38.8, 45, { n: 2, r: 1, ww: 0.42, wh: 0.78, t: 'a', trim: L }], ['co', 45, 45.7, { d: 0.35, c: L }], ['w', 45.7, 53.4, { n: 3, r: 1, ww: 0.44, wh: 0.82, t: 'p', trim: L }], ['co', 53.4, 56.4, { d: 0.6, c: L, dent: 1 }]] }, 23));
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) round(u + a * 3, v + b * 3, [[0.55, 56], [0.55, 57.8], [0.001, 60]], L, 8);
  round(u, v, [[4.4, 56.3], [3.6, 57.4], [0.12, 64], [0.001, 65]], '#4f565b', 4, Math.PI / 4);
  // the old Magistrates' Court turret on the Russell Street corner
  round(207, 676, [[4.6, 45.4], [4.4, 46], [0.12, 55], [0.001, 56]], '#8f4a38', 8, Math.PI / 8);
}

// Slate mansard caps on the old hospital building in Queen Street, and pinnacles on two churches
// The Supreme Court on William Street: the library dome over its ring of columns
function court(K, { pair }) {
  const { at, round } = K, [solid] = pair(...at(-642.6, 358.4)), u = -642.6, v = 358.4, S = '#c3b89c', S2 = '#d6ccb2', D = '#6f7a7c', D2 = '#8a9595';
  round(u, v, [[15.4, 32], [15.4, 36.2], [15.8, 36.5], [15.8, 37.2], [13, 37.3]], S, 32);
  round(u, v, [[11.6, 37], [11.6, 46.6]], S, 32);
  for (let k = 0; k < 24; k++) {
    const a = k * Math.PI / 12, b = a + Math.PI / 24;
    round(u + 14 * Math.cos(a), v + 14 * Math.sin(a), [[0.75, 37.2], [0.62, 37.7], [0.52, 45.4], [0.78, 45.9], [0.78, 46.6]], S2, 8);
    if (k % 2) round(u + 11.2 * Math.cos(b), v + 11.2 * Math.sin(b), [[0.75, 38.6], [0.75, 44], [0.001, 44.6]], '#39424a', 8);
  }
  round(u, v, [[14.8, 46.5], [14.8, 47.4], [15.4, 47.7], [15.4, 48.4], [12.4, 48.5], [12.4, 50.6], [12.8, 50.8], [12.8, 51.3], [11.6, 51.4]], S2, 32);
  round(u, v, dome(11.6, 51.4, 8.6, 0.95).slice(0, 8), D, 32);
  // ribs down the dome
  const R = dome(11.75, 51.4, 8.75, 0.95).slice(0, 8);
  for (let k = 0; k < 16; k++) {
    const a = k * Math.PI / 8, e = 0.24, P = ([r, z], s) => [u + r * Math.cos(a) - s * e * Math.sin(a), v + r * Math.sin(a) + s * e * Math.cos(a), z], q = (p) => { const [x, y] = at(p[0], p[1]); return [x, p[2], -y]; };
    for (let n = 0; n < R.length - 1; n++) solid.face([q(P(R[n], -1)), q(P(R[n], 1)), q(P(R[n + 1], 1)), q(P(R[n + 1], -1))], rgb(D2));
  }
  round(u, v, [[2.7, 59.4], [2.7, 60.2], [1.9, 60.3], [1.9, 62.4], [2.3, 62.6], [2.3, 62.9], ...dome(1.9, 62.9, 1.5).slice(0, 8), [0.001, 64.4]], S2, 12);
}

function roofs(K) {
  const { round } = K, SL = '#4d5054', L = '#aba796';
  round(-485.4, 566, [[5.4, 43.4], [3.1, 47.8], [3.3, 47.9], [3.2, 48.3], [0.001, 49.4]], SL, 4, Math.PI / 4);
  for (const v of [548.4, 583.4]) round(-485, v, [[4.6, 39.8], [2.4, 43.8], [2.6, 43.9], [0.001, 44.6]], SL, 4, Math.PI / 4);
  for (const v of [557, 575.2]) K.block(-487, -485.8, v - 0.9, v + 0.9, 41, 45.4, L);
  for (const u of [-365.7, -355.3]) round(u, 677.2, [[0.8, 17], [0.8, 30], [1, 30.2], [0.001, 34.4]], '#a9a598', 8);
  for (const v of [548.9, 555.1]) round(-23.4, v, [[0.6, 20], [0.6, 33.4], [0.8, 33.6], [0.001, 36.6]], '#a9a897', 8);
}

// Southern Cross Station: the wave roof, drawn at its measured heights, over glass walls.
function cross(K, { pair }) {
  const { at, mass, front } = K, W = '#dfe0db', E = '#c3c6c2', G = '#3a525c', nj = WAVE.length - 1, ni = WAVE[0].length - 1;
  const spot = (j, i) => { const v = -27.5 + j * 212 / nj, w = -1319.5 - (v + 23) / 208 * 37; return [w + (-1180.2 - w) * i / ni, v, WAVE[j][i] / 10]; };
  const P = ([u, v, z], d = 0) => { const [x, y] = at(u, v); return [x, z - d, -y]; };
  const face = (pts, c, n) => { const [solid] = pair(pts[0][0], -pts[0][2]); solid.face(pts, rgb(c), n); };
  // the office floors along the railway side, and the bridge that carries Bourke Street over the tracks
  mass([[-1319.5, -27], [-1356, -27], [-1360, -7], [-1372, 48], [-1389, 129], [-1398, 127], [-1408, 176], [-1399, 179], [-1371, 185], [-1357, 187], [-1356.4, 184.5]].reverse(), 5, 22.3, '#8d9895', '#a3aaa7');
  mass([[-1239, 184.5], [-1185, 184.5], [-1185, 200], [-1192, 202], [-1239, 202]], 9, 22.3, '#5d7078', '#a9aeab');
  mass([[-1357, 184.5], [-1239, 184.5], [-1239, 189], [-1357, 189]], 9, 22.3, '#5d7078', '#a9aeab');
  const glazed = (n) => [['cw', null, 21.4, { n, r: 3, mc: '#a9b6b8', sp: '#48606a' }], ['b', 21.4, 22.6, { c: '#c3c6c2' }]];
  front(-1184.9, 184.5, -1184.9, 200, G, glazed(8), { g: [10.4, 10.4, 10.4, 10.4, 10.4] });
  front(-1192, 202.1, -1239, 202.1, G, glazed(20), { g: [9, 9, 9, 9, 9] });
  for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
    const a = spot(j, i), b = spot(j, i + 1), c = spot(j + 1, i + 1), d = spot(j + 1, i);
    face([P(a), P(b), P(c)], W); face([P(a), P(c), P(d)], W);
  }
  // the rim, then the glass below it, set back under the roof
  const rim = (list, inset, bays) => {
    for (let k = 0; k < list.length - 1; k++) {
      const p = list[k], q = list[k + 1];
      face([P(p, 0.9), P(q, 0.9), P(q), P(p)], E);
      const m = inset(p), n = inset(q);
      face([P(p, 0.9), P(m, 0.9), P(n, 0.9), P(q, 0.9)], '#a9adaa');
      face([P([m[0], m[1], 5]), P([n[0], n[1], 5]), P(n, 0.7), P(m, 0.7)], G);
    }
    for (let k = 0; k + bays < list.length; k += bays) {
      const run = list.slice(k, k + bays + 1), m = inset(run[0]), n = inset(run[bays]), z = Math.min(...run.map((r) => r[2])) - 1.2, z0 = 15;
      front(m[0], m[1], n[0], n[1], G, [['cw', null, z, { n: bays * 3, r: 4, mc: '#8fa0a4', sp: '#2f454e' }]], { g: [z0, z0, z0, z0, z0].map(() => (m[0] > -1185 ? 10 : 9.5)) });
    }
  };
  const east = [], south = [], north = [];
  for (let j = 0; j <= nj; j++) east.push(spot(j, ni));
  for (let i = 0; i <= ni; i++) { south.push(spot(0, i)); north.push(spot(nj, ni - i)); }
  rim(east, ([u, v, z]) => [u - 2.2, v, z], 2); rim(south, ([u, v, z]) => [Math.min(u, -1182.4), v + 1.6, z], 2); rim(north, ([u, v, z]) => [Math.min(u, -1182.4), v - 0.4, z], 2);
}

// The top of Spring Street: Parliament House, the Old Treasury, the Windsor Hotel's towers and the Princess Theatre's domes.
function spring(K, { pair, land }) {
  const { at, mass, block, round, four, board } = K, S = '#d6cbb2', T = '#e4dbc6', STEP = '#a9a79d', SLATE = '#7c8287', P = (u, v, z) => { const [x, y] = at(u, v); return [x, z, -y]; };
  const hip = (u0, u1, v0, v1, z0, z1, i, c) => {
    const [solid] = pair(...at((u0 + u1) / 2, (v0 + v1) / 2)), a = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], b = [[u0 + i, v0 + i], [u1 - i, v0 + i], [u1 - i, v1 - i], [u0 + i, v1 - i]];
    a.forEach((p, k) => { const n = (k + 1) % 4; solid.face([P(...p, z0), P(...a[n], z0), P(...b[n], z1), P(...b[k], z1)], rgb(c)); });
    solid.face(b.map((p) => P(...p, z1)), rgb(c), [0, 1, 0]);
  };
  const walk = (u0, u1, v0, v1) => { for (let u = u0; u < u1; u += 0.5) for (let v = v0; v < v1; v += 0.5) { const [x, y] = at(u, v); land.fill(x, -y); } };
  // Parliament House: the bluestone base, the wide steps and the colonnade
  mass([[727, 147], [741, 147], [741, 142], [754, 142], [755, 165], [801, 165], [803, 172], [804, 200], [804, 235], [789, 238], [742, 238], [742, 236], [726, 236], [726, 228], [723, 228], [723, 218], [726, 218], [727, 212], [727, 163], [724, 163], [724, 154], [727, 154]], 32, 41, '#6f7473', '#a6a79f');
  for (let k = 0; k < 16; k++) block(710.6 + k * 0.76, 727.2, 170.6, 210.8, 32, 34.6 + k * 0.387, STEP, '#bcbab0');
  for (const v of [168.4, 210.8]) { block(710.6, 727, v, v + 2.2, 32, 36.6, '#8a8c88', T); block(717, 727, v, v + 2.2, 32, 40.5, '#8a8c88', T); }
  for (const v of [169.5, 211.9]) { round(711.8, v, [[0.5, 36.6], [0.3, 37.1], [0.12, 37.4], [0.1, 40.4], [0.3, 40.6]], '#3c4244', 8); round(711.8, v, dome(0.42, 40.6, 0.7), '#f1ead2', 8); }
  for (let k = 0; k < 10; k++) {
    const v = 171 + k * 4.42, u = 724.4;
    block(u - 0.95, u + 0.95, v - 0.95, v + 0.95, 40.2, 40.8, T);
    round(u, v, [[0.9, 40.8], [0.76, 41.3], [0.74, 45], [0.62, 50.6], [0.92, 51.3]], T, 14); block(u - 0.95, u + 0.95, v - 0.95, v + 0.95, 51.3, 51.6, T);
  }
  block(723.4, 728, 169, 213, 51.6, 53.6, S, S); block(722.7, 728, 168.4, 213.6, 53.6, 54.3, T, '#b9b6a9'); block(724.2, 728.4, 169, 213, 54.3, 57.6, S, S); block(723.9, 728.4, 168.8, 213.2, 57.6, 58.1, T, '#b9b6a9');
  walk(710, 727, 168, 213);
  // the Old Treasury
  for (let k = 0; k < 9; k++) block(717.4 + k * 0.74, 724.4, -58.4, -24.8, 26, 29.9 + k * 0.4, '#9d9788', '#b7b1a1');
  for (const v of [-59.6, -24.8]) block(717.2, 724.4, v, v + 1.2, 26, 34, '#8d897d', '#c9b98f');
  hip(723.4, 741.8, -73, -10.2, 51, 53.3, 4.4, SLATE);
  for (const v of [-66.5, -56, -49, -33.5, -20.5, -16]) block(731.4, 733.2, v, v + 1.3, 51, 54.4, '#cbb285', '#8a7a5c');
  walk(717, 724, -60, -23);
  // the Windsor Hotel
  const W = '#d2c5a5', C = '#e2d8bf';
  for (const v of [103.8, 118.6]) {
    const u = 673.2, h = 2.8;
    block(u - h, u + h, v - h, v + h, 56, 66, W, C);
    four(u, v, h, (b) => drawFront(null, null, { board: b, c: W, g: [57, 57, 57, 57, 57], k: [['w', 57.4, 59.4, { n: 4, r: 1, ww: 0.44, wh: 0.7 }], ['co', 59.4, 60, { d: 0.3, c: C }], ['w', 60, 64.8, { n: 1, r: 1, ww: 0.3, wh: 0.74, t: 'a', trim: C, pil: 0.3 }], ['co', 64.8, 66.2, { d: 0.5, c: C }]] }, 7400 + v));
    round(u, v, [[4.1, 66.2], [3.7, 67.6], [2.9, 69.2], [1.7, 70.4], [1.5, 70.6], [0.001, 70.7]], SLATE, 4, Math.PI / 4);
  }
  for (const v of [82.6, 141.1]) round(673.2, v, [[3.8, 60.4], [2.4, 61.6], [0.001, 61.7]], SLATE, 4, Math.PI / 4);
  // the Princess Theatre: three domes with crowns, the middle one largest
  const crown = (u, v, r, z, high) => {
    const q = (k, y) => [r * k * Math.SQRT2, z + high * y];
    round(u, v, [q(1, 0), q(0.98, 0.18)], C, 4, Math.PI / 4); round(u, v, [q(0.94, 0.18), q(0.86, 0.36), q(0.7, 0.54), q(0.52, 0.66)], '#6d7478', 4, Math.PI / 4);
    round(u, v, [q(0.58, 0.66), q(0.58, 0.72), q(0.46, 0.73), q(0.46, 0.84), q(0.54, 0.86)], '#e8dcb8', 4, Math.PI / 4); round(u, v, [q(0.46, 0.86), q(0.24, 0.95), q(0.001, 1)], '#6d7478', 4, Math.PI / 4);
    round(u, v, [[0.08, z + high], [0.05, z + high + 1.6]], '#c9a94a', 6);
  };
  crown(673.2, 258.1, 3.5, 48.4, 6.6); crown(673.2, 297.9, 3.5, 48.4, 6.6); crown(672.4, 278.5, 5, 48.4, 8);
}

// The tools for painting lines and placing lamps, signals and trams along the streets of one grid.
function ways(K, { pair, paint, land, grid }) {
  const { at, round } = K, cs = Math.cos(grid), sn = Math.sin(grid), line = rgb('#e9e9e4'), yellow = rgb('#e3b23c');
  const high = (u, v) => { const [x, y] = at(u, v); return land.heightAt(x, -y); }, shut = (u, v) => { const [x, y] = at(u, v); return land.blocked(x, -y); };
  const strip = (u0, v0, u1, v1, w, c = line) => {
    const L = Math.hypot(u1 - u0, v1 - v0), n = Math.max(1, Math.ceil(L / 3)), nu = -(v1 - v0) / L * w / 2, nv = (u1 - u0) / L * w / 2;
    for (let k = 0; k < n; k++) {
      const a = k / n, b = (k + 1) / n, U = (t) => u0 + (u1 - u0) * t, V = (t) => v0 + (v1 - v0) * t, P = (u, v) => { const [x, y] = at(u, v); return [x, high(u, v) + 0.035, -y]; };
      paint.face([P(U(a) - nu, V(a) - nv), P(U(b) - nu, V(b) - nv), P(U(b) + nu, V(b) + nv), P(U(a) + nu, V(a) + nv)], c, [0, 1, 0]);
    }
  };
  const lay = (S) => {
    for (const { axis, kerb, tram, cuts, small, lanes = [] } of Object.values(S)) for (let k = 0; k < cuts.length - 1; k++) {
      const a = cuts[k] + 19, b = cuts[k + 1] - 19;
      for (const c of tram) if (axis === 'u') strip(a, c, b, c, 0.12, yellow); else strip(c, a, c, b, 0.12, yellow);
      for (const c of lanes) for (let x = a; x < b - 3; x += 9) axis === 'u' ? strip(x, c, x + 3, c, 0.12) : strip(c, x, c, x + 3, 0.12);
      
      for (let x = a + 6, n = 0; x < b; x += small ? 32 : 27, n++) for (const i of small ? [n % 2] : [0, 1]) {
        const s = i ? 1 : -1, c = kerb[i] + s * 0.8, u = axis === 'u' ? x : c, v = axis === 'u' ? c : x;
        if (shut(u, v)) continue;
        const g = high(u, v), P = '#3c4347', h = small ? 6.2 : 8.6, r = axis === 'u' ? [0, -s] : [-s, 0], arm = K.board(u, v, u + r[0], v + r[1]);
        round(u, v, [[0.2, g - 0.3], [0.2, g + 0.9], [0.1, g + 1.1], [0.07, g + h]], P, 8);
        arm.box(0, small ? 1 : 2.4, g + h - 0.1, g + h, -0.04, 0.04, P); arm.box(small ? 0.5 : 1.6, small ? 1.2 : 2.6, g + h - 0.18, g + h - 0.04, -0.16, 0.16, '#d9d8d0');
      }
    }
  };
  // crossings, stop lines and signals
  const signals = (pairs) => {
    for (const [X, Y] of pairs) for (const i of [0, 1]) {
      const s = i ? 1 : -1, u = Y.kerb[i] + s, v = X.kerb[i] + s, [x0, x1] = X.kerb, [y0, y1] = Y.kerb, xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
      for (const d of [0, 3.2]) { strip(u + s * d, x0, u + s * d, x1, 0.16); strip(y0, v + s * d, y1, v + s * d, 0.16); }
      strip(u + s * 4.8, i ? x0 : xm, u + s * 4.8, i ? xm : x1, 0.4); strip(i ? ym : y0, v + s * 4.8, i ? y1 : ym, v + s * 4.8, 0.4);
      for (const j of [0, 1]) {
        const t = j ? 1 : -1, a = u, b = X.kerb[j] + t * 0.9;
        if (shut(a, b)) continue;
        const g = high(a, b);
        round(a, b, [[0.09, g - 0.3], [0.09, g + 4.6]], '#4a5155', 8);
        const f = s === t ? K.board(a - 0.3, b, a + 0.3, b) : K.board(a, b - 0.3, a, b + 0.3);
        for (const z of [0.1, -0.35]) f.box(0.12, 0.48, g + 3.4, g + 4.6, z, z + 0.25, '#1e2224');
        [['#7a2a24', 4.38], ['#7d6424', 4], ['#3fbf6a', 3.62]].forEach(([c, z]) => { f.box(0.2, 0.4, g + z - 0.1, g + z + 0.1, 0.35, 0.38, c); f.box(0.2, 0.4, g + z - 0.1, g + z + 0.1, -0.38, -0.35, c); });
      }
    }
  };
  // Trams waiting at stops: long, low, white with a dark window band and green ends.
  const tram = (u, v, axis, length, kind) => {
    const [solid] = pair(...at(u, v)), W = 1.32, half = length / 2;
    const place = (l, w, z) => { const a = axis === 'u' ? u + l : u + w, b = axis === 'u' ? v + w : v + l, t = (high(axis === 'u' ? u - half : u, axis === 'u' ? v : v - half) * (half - l) + high(axis === 'u' ? u + half : u, axis === 'u' ? v : v + half) * (half + l)) / length; const [x, y] = at(a, b); return [x, t + z, -y]; };
    const body = kind ? '#e8e9e6' : '#f1f1ed', band = '#20272b', low = kind ? '#4d8f3a' : '#d7dad8', roof = '#b7bcbd';
    // [distance from the end, half width, roof height]
    const ribs = [], nose = [[0, 0.72, 2.5], [0.35, 1, 2.95], [1.1, 1.24, 3.2], [2.2, W, 3.3]];
    nose.forEach(([d, w, h]) => ribs.push([-half + d, w, h, d < 2]));
    const parts = Math.round(length / 10);
    for (let k = 1; k < parts; k++) { const m = -half + length * k / parts; ribs.push([m - 0.45, W, 3.3], [m - 0.4, W - 0.16, 3.1, 0, 1], [m + 0.4, W - 0.16, 3.1, 0, 1], [m + 0.45, W, 3.3]); }
    [...nose].reverse().forEach(([d, w, h]) => ribs.push([half - d, w, h, d < 2]));
    const levels = [0.22, 0.75, 1.2, 2.45];
    for (let k = 0; k < ribs.length - 1; k++) {
      const [l0, w0, h0, end0, fold0] = ribs[k], [l1, w1, h1, end1, fold1] = ribs[k + 1], fold = fold0 && fold1;
      for (const s of [-1, 1]) {
        const zs0 = [...levels, h0 - 0.25], zs1 = [...levels, h1 - 0.25];
        for (let j = 0; j < 4; j++) {
          const c = fold ? '#3a4044' : j === 0 ? low : j === 1 ? body : j === 2 ? band : (end0 && end1 ? '#58a03f' : body);
          solid.face([place(l0, s * w0, zs0[j]), place(l1, s * w1, zs1[j]), place(l1, s * w1, zs1[j + 1]), place(l0, s * w0, zs0[j + 1])], rgb(c));
        }
        solid.face([place(l0, s * w0, h0 - 0.25), place(l1, s * w1, h1 - 0.25), place(l1, s * w1 * 0.8, h1), place(l0, s * w0 * 0.8, h0)], rgb(fold ? '#3a4044' : roof));
      }
      solid.face([place(l0, -w0 * 0.8, h0), place(l1, -w1 * 0.8, h1), place(l1, w1 * 0.8, h1), place(l0, w0 * 0.8, h0)], rgb(roof));
      // doors and window posts
      if (!fold && l1 - l0 > 4) for (const s of [-1, 1]) for (let x = l0 + 1.4, n = 0; x < l1 - 1; x += 1.75, n++) {
        const door = n % 4 === 1, z0 = door ? 0.35 : 1.2, w = s * (W + 0.012), e = door ? 1.35 : 0.09;
        if (!door) solid.face([place(x, w, z0), place(x + e, w, z0), place(x + e, w, 2.45), place(x, w, 2.45)], rgb('#3f484c'));
        else { solid.face([place(x, w, z0), place(x + e, w, z0), place(x + e, w, 2.6), place(x, w, 2.6)], rgb('#e0a92e')); for (const o of [0.08, 0.71]) solid.face([place(x + o, w * 1.006, z0 + 0.1), place(x + o + 0.56, w * 1.006, z0 + 0.1), place(x + o + 0.56, w * 1.006, 2.45), place(x + o, w * 1.006, 2.45)], rgb('#2a3236')); }
      }
    }
    for (const [l, d] of [[-half, -1], [half, 1]]) {
      const l2 = l + d * 0.02, q = (z0, z1, w, c, o = 0) => solid.face([place(l2 + d * o, -w, z0), place(l2 + d * o, w, z0), place(l2 + d * o, w, z1), place(l2 + d * o, -w, z1)], rgb(c));
      q(0.22, 2.25, 0.72, '#58a03f'); q(1.15, 2.05, 0.68, '#171c1f', 0.01); q(2.06, 2.25, 0.5, '#f0a830', 0.01); q(2.25, 2.5, 0.58, roof);
      for (const s of [-0.5, 0.5]) { const [a, b] = [s - 0.12, s + 0.12]; solid.face([place(l2 + d * 0.02, a, 0.7), place(l2 + d * 0.02, b, 0.7), place(l2 + d * 0.02, b, 0.88), place(l2 + d * 0.02, a, 0.88)], rgb('#fffbe8')); }
    }
    for (let l = -half + 3; l < half; l += length - 6 > 12 ? (length - 6) : 5) for (const s of [-1, 1]) solid.face([place(l - 1.1, s * 1.1, 0.02), place(l + 1.1, s * 1.1, 0.02), place(l + 1.1, s * 1.1, 0.5), place(l - 1.1, s * 1.1, 0.5)], rgb('#22272a'));
    for (let l = -half; l <= half; l += 0.4) for (let w = -W; w <= W; w += 0.4) { const [x, , z] = place(l, w, 0); land.fill(x, z); }
  };
  return { strip, lay, signals, tram };
}

function street(K, tools) {
  const { strip, lay, signals, tram } = ways(K, tools);
  // Each street: which way it runs, its kerbs, the edges of the tram lanes, and where cross streets cut it.
  const us = [-467.7, -238.3, -5, 230.4], ue = [230.4, 460.2], uw = [-698.8, -467.7], uk = [-933.2, -698.8], up = [-1166.8, -933.2], ug = [460.2, 691.4], vs = [-276, -43.7, 72.6, 188.7, 304.7, 421, 536.3, 653.2], vn = [653.2, 780, 905.7];
  const S = {
    flinders: { axis: 'u', kerb: [-288.1, -263.7], tram: [-280.9, -272.5], cuts: us }, collins: { axis: 'u', kerb: [-52.9, -34.6], tram: [-46.7, -39], cuts: [...us, 460.2] },
    elizabeth: { axis: 'v', kerb: [-247, -229.7], tram: [-240.8, -233.7], cuts: vs }, swanston: { axis: 'v', kerb: [-10.4, 0.4], tram: [], cuts: vs }, lane: { axis: 'u', kerb: [-162.6, -156], tram: [], cuts: [-460, -250, -241, -13, 3, 222], small: 1 },
    little: { axis: 'u', kerb: [68.8, 75.8], tram: [], cuts: us, small: 1 },
    littleB: { axis: 'u', kerb: [301.5, 308], tram: [], cuts: us, small: 1 }, littleL: { axis: 'u', kerb: [533.2, 539.3], tram: [], cuts: us, small: 1 }, latrobe: { axis: 'u', kerb: [642.6, 663.9], tram: [649.9, 656.3], cuts: [...us, 460.2] }, lonsdale: { axis: 'u', kerb: [411.5, 431], tram: [], cuts: us, lanes: [415, 424.4, 427.7] },
    bourkeW: { axis: 'u', kerb: [178.2, 198.2], tram: [184.7, 191.4], cuts: us.slice(0, 2) }, mall: { axis: 'u', kerb: [181.6, 196.6], tram: [], cuts: us.slice(1, 3) }, bourkeE: { axis: 'u', kerb: [178.2, 196.2], tram: [185.3, 192.2], cuts: us.slice(2) },
    queen: { axis: 'v', kerb: [-480.8, -457.8], tram: [], cuts: vs, lanes: [-476.6, -473, -465.6, -462] }, russell: { axis: 'v', kerb: [214.9, 237.9], tram: [], cuts: vs, lanes: [219, 222.6, 230.2, 233.8] },
    exhibition: { axis: 'v', kerb: [447.6, 472.7], tram: [], cuts: vs, lanes: [451.4, 455, 465.4, 469] },
    // William Street and the blocks between it and Queen Street
    william: { axis: 'v', kerb: [-712.3, -691], tram: [-704.6, -698.1], cuts: [-157, ...vs.slice(1)] },
    flindersW: { axis: 'u', kerb: [-286.4, -262.4], tram: [-281.7, -269.6], cuts: [-598, -467.7] }, laneW: { axis: 'u', kerb: [-160.8, -155.8], tram: [], cuts: [-602, -467.7], small: 1 },
    collinsW: { axis: 'u', kerb: [-52.2, -34.2], tram: [-46.5, -38], cuts: uw }, littleW: { axis: 'u', kerb: [70.1, 78.1], tram: [], cuts: uw, small: 1 }, bourkeWW: { axis: 'u', kerb: [179.2, 198.2], tram: [186.2, 195], cuts: uw },
    littleBW: { axis: 'u', kerb: [301.2, 307.2], tram: [], cuts: uw, small: 1 }, lonsdaleW: { axis: 'u', kerb: [409.5, 431.5], tram: [], cuts: uw, lanes: [413.2, 416.8, 424.6, 428.2] }, littleLW: { axis: 'u', kerb: [532.8, 539], tram: [], cuts: uw, small: 1 },
    latrobeW: { axis: 'u', kerb: [642, 663], tram: [649.4, 656.2], cuts: uw },
    // Spring Street and the blocks between Exhibition Street and it
    spring: { axis: 'v', kerb: [681.8, 701.2], tram: [689, 696], cuts: vs.slice(0, 5) }, springN: { axis: 'v', kerb: [681, 689.6], tram: [], cuts: [304.7, 421] }, springNN: { axis: 'v', kerb: [680.8, 701.8], tram: [], cuts: vs.slice(5), lanes: [684.4, 688, 694.6, 698.2] },
    flindersG: { axis: 'u', kerb: [-285.4, -262.8], tram: [-277, -270.4], cuts: ug }, laneG: { axis: 'u', kerb: [-160.6, -152.8], tram: [], cuts: ug, small: 1 }, collinsG: { axis: 'u', kerb: [-50.8, -32.2], tram: [-44.7, -38.7], cuts: ug }, littleG: { axis: 'u', kerb: [72, 78.2], tram: [], cuts: ug, small: 1 },
    bourkeG: { axis: 'u', kerb: [181.6, 200.2], tram: [187.7, 193.9], cuts: ug }, littleBG: { axis: 'u', kerb: [303.2, 310.2], tram: [], cuts: ug, small: 1 }, lonsdaleG: { axis: 'u', kerb: [411.6, 434.2], tram: [], cuts: ug, lanes: [415, 418.8, 427, 430.8] },
    littleLG: { axis: 'u', kerb: [535.9, 542.3], tram: [], cuts: ug, small: 1 }, latrobeG: { axis: 'u', kerb: [643.4, 664.8], tram: [650.3, 658.5], cuts: ug },
    // north of La Trobe Street, up to Franklin Street
    queenN: { axis: 'v', kerb: [-476.8, -455.8], tram: [], cuts: vn, lanes: [-473, -459.4] }, elizabethN: { axis: 'v', kerb: [-244, -226], tram: [-238.8, -232], cuts: vn }, swanstonN: { axis: 'v', kerb: [-12.4, 3.6], tram: [], cuts: vn }, williamN: { axis: 'v', kerb: [-709.4, -688.2], tram: [-702.2, -695.4], cuts: vn },
    russellN: { axis: 'v', kerb: [218, 241], tram: [], cuts: [653.2, 785], lanes: [221.8, 225, 233.8, 237.2] }, mackenzie: { axis: 'u', kerb: [773.2, 786.4], tram: [], cuts: [230, 372], small: 1 }, exhibitionN: { axis: 'v', kerb: [450, 463.6], tram: [], cuts: [678, 742] },
    // around Flagstaff Gardens
    spencerN: { axis: 'v', kerb: [-1175.6, -1152.4], tram: [], cuts: [653.2, 782, 907, 1018], lanes: [-1172, -1168.4, -1159.8, -1156.2] }, kingN: { axis: 'v', kerb: [-943, -920.8], tram: [], cuts: [653.2, 782, 907, 1030], lanes: [-939.6, -936, -928, -924.6] },
    jeffcott: { axis: 'u', kerb: [775, 789.4], tram: [], cuts: [-1260, -1166.8, -933.2] }, batman: { axis: 'u', kerb: [897.6, 918.6], tram: [], cuts: [-1260, -1166.8, -933.2] },
    therryW: { axis: 'u', kerb: [1028.7, 1036], tram: [], cuts: [-400, -236], small: 1 }, therry: { axis: 'u', kerb: [1025.6, 1039], tram: [], cuts: [-236, -62] },
    elizabethT: { axis: 'v', kerb: [-244.3, -224.6], tram: [-236.8, -231], cuts: [905.7, 1032] }, elizabethV: { axis: 'v', kerb: [-250.5, -217.4], tram: [-236.8, -231], cuts: [1032, 1120] },
    beckett: { axis: 'u', kerb: [772.4, 787.4], tram: [], cuts: [-698.8, -590, -467.7, -238.3, -5], small: 1 }, franklin: { axis: 'u', kerb: [895.2, 917.2], tram: [], cuts: us.slice(0, 3), lanes: [899, 902.6, 909.8, 913.4] },
    // Spencer Street and the blocks between it and King Street
    spencer: { axis: 'v', kerb: [-1177, -1153.6], tram: [-1170.6, -1163], cuts: vs, lanes: [-1173.8, -1159.8] },
    flindersP: { axis: 'u', kerb: [-289, -262.6], tram: [-282, -276], cuts: [-1166.8, -1030] }, flindersP2: { axis: 'u', kerb: [-289.5, -263], tram: [-281.4, -274.8], cuts: [-1068, -933.2] }, laneP: { axis: 'u', kerb: [-172, -156.6], tram: [], cuts: up, small: 1 },
    collinsP: { axis: 'u', kerb: [-51, -32.8], tram: [-43.2, -37.4], cuts: up }, littleP: { axis: 'u', kerb: [71.2, 83.6], tram: [], cuts: up, small: 1 }, bourkeP: { axis: 'u', kerb: [181, 202.4], tram: [189.2, 196], cuts: up },
    littleBP: { axis: 'u', kerb: [303.8, 312], tram: [], cuts: up, small: 1 }, lonsdaleP: { axis: 'u', kerb: [411.4, 435.2], tram: [], cuts: up, lanes: [415.2, 419, 427.4, 431.2] }, littleLP: { axis: 'u', kerb: [534.4, 542], tram: [], cuts: up, small: 1 },
    latrobeP: { axis: 'u', kerb: [646.4, 668], tram: [651.4, 660], cuts: up },
    // King Street and the blocks between it and William Street
    king: { axis: 'v', kerb: [-944, -921.6], tram: [], cuts: vs, lanes: [-940.4, -936.6, -929, -925.3] },
    flindersK: { axis: 'u', kerb: [-293, -263], tram: [-277.8, -271.4], cuts: [-933.2, -796] }, flindersK2: { axis: 'u', kerb: [-285, -262.9], tram: [-276.4, -270.4], cuts: [-834, -698.8] }, laneK: { axis: 'u', kerb: [-170.4, -157.6], tram: [], cuts: uk, small: 1 },
    collinsK: { axis: 'u', kerb: [-51.8, -33.8], tram: [-45.2, -38.8], cuts: uk }, littleK: { axis: 'u', kerb: [71.2, 79.3], tram: [], cuts: [-933.2, -796], small: 1 }, littleK2: { axis: 'u', kerb: [70.7, 83.4], tram: [], cuts: [-834, -698.8], small: 1 },
    bourkeK: { axis: 'u', kerb: [180.6, 198.8], tram: [188.2, 194.2], cuts: uk }, littleBK: { axis: 'u', kerb: [302.4, 309.6], tram: [], cuts: uk, small: 1 }, lonsdaleK: { axis: 'u', kerb: [410.8, 434.2], tram: [], cuts: uk, lanes: [414.6, 418.4, 426.6, 430.4] },
    littleLK: { axis: 'u', kerb: [534, 541.2], tram: [], cuts: uk, small: 1 }, latrobeK: { axis: 'u', kerb: [642.4, 665.2], tram: [650.2, 657.4], cuts: uk },
    // the blocks between Russell and Exhibition Streets, where most kerbs step sideways
    flindersE: { axis: 'u', kerb: [-286.8, -264.2], tram: [-278.4, -271.4], cuts: ue }, laneE: { axis: 'u', kerb: [-161, -153.6], tram: [], cuts: ue, small: 1 },
    littleE: { axis: 'u', kerb: [70, 78.4], tram: [], cuts: ue, small: 1 }, bourkeE2: { axis: 'u', kerb: [180.2, 198.4], tram: [185.2, 191.9], cuts: ue },
    littleBE: { axis: 'u', kerb: [302.9, 311], tram: [], cuts: ue, small: 1 }, lonsdaleE: { axis: 'u', kerb: [407.6, 432.4], tram: [], cuts: ue, lanes: [411.4, 415, 425, 428.6] }, littleLE: { axis: 'u', kerb: [534.9, 541.6], tram: [], cuts: ue, small: 1 },
  };
  lay(S);
  // centre lines, only where there is no planted island in the way
  const CENTRE = [[-933.2, [[-173, -154], [14, 24], [126, 132], [359, 365], [370, 401], [469, 476], [592, 632]]], [-469.3, [[-235, -223], [-217, -187], [-131, -100], [-93, -80], [-2, 7], [11, 22], [28, 35], [41, 48], [96, 104], [109, 116], [122, 129], [135, 142], [231, 242], [247, 259], [265, 273], [277, 284], [321, 332], [337, 349], [354, 363], [367, 377], [384, 401], [479, 490], [496, 508], [512, 519], [552, 561], [567, 577], [583, 598], [624, 630]]], [226.4, [[-145, -140], [-100, -95], [-88, -80], [-20, -11], [-6, 9], [14, 28], [34, 45], [101, 109], [115, 123], [129, 142], [263, 268], [276, 282], [335, 347], [352, 366], [372, 383], [389, 401], [474, 507], [596, 630]]], [460.2, [[-243, -215], [-202, -195], [-142, -134], [-129, -121], [-101, -92], [-86, -77], [-22, -15], [-9, -2], [3, 12], [17, 23], [29, 36], [42, 49], [85, 92], [97, 105], [137, 144], [232, 241], [283, 288], [442, 449], [482, 488], [550, 557], [562, 570], [575, 583], [588, 630]]]];
  for (const [u, runs] of CENTRE) for (const [a, b] of runs) for (const d of [-0.12, 0.12]) strip(u + d, a, u + d, b, 0.1);
  for (const [a, b] of [[-434, -416], [-411, -396], [-390, -368], [-340, -317], [-312, -296], [-279, -273], [-220, -202], [-114, -98], [-82, -56], [75, 87], [188, 211]]) for (const d of [-0.12, 0.12]) strip(a, 419.6 + d, b, 419.6 + d, 0.1);
  for (const [a, b] of [[-901, -847], [-805, -724]]) for (const d of [-0.12, 0.12]) strip(a, 422.5 + d, b, 422.5 + d, 0.1);
  signals([...[S.flinders, S.collins, S.lonsdale, S.latrobe].flatMap((x) => [S.queen, S.elizabeth, S.swanston, S.russell].map((y) => [x, y])), [S.bourkeW, S.queen], [S.bourkeW, S.elizabeth], [S.bourkeE, S.swanston], [S.bourkeE, S.russell], ...[S.flindersE, S.collins, S.bourkeE2, S.lonsdaleE, S.latrobe].map((x) => [x, S.exhibition]), ...[S.collinsW, S.bourkeWW, S.lonsdaleW, S.latrobeW].map((x) => [x, S.william]), ...[S.flindersK, S.collinsK, S.bourkeK, S.lonsdaleK, S.latrobeK].map((x) => [x, S.king]), ...[S.flindersP, S.collinsP, S.bourkeP, S.lonsdaleP, S.latrobeP].map((x) => [x, S.spencer]), [S.flindersG, S.spring], [S.collinsG, S.spring], [S.bourkeG, S.spring], [S.lonsdaleG, S.springNN], [S.latrobeG, S.springNN], ...[S.queenN, S.elizabethN, S.swanstonN].map((y) => [S.beckett, y]), [S.franklin, S.queenN], [S.franklin, S.elizabethN], [S.therry, S.elizabethT], ...[S.jeffcott, S.batman].flatMap((x) => [[x, S.spencerN], [x, S.kingN]])]);
  tram(-185, -274.5, 'u', 33, 0); tram(105, -277.7, 'u', 24, 1);
  tram(75, -40.6, 'u', 33, 0); tram(-330, -43.8, 'u', 24, 1);
  tram(-7.5, -200, 'v', 33, 0); tram(-3, 32, 'v', 24, 1);
  tram(-92, 186.4, 'u', 33, 0); tram(-360, 189.5, 'u', 24, 1); tram(120, 190.4, 'u', 33, 1);
  tram(-236, -226, 'v', 24, 1); tram(-238, 128, 'v', 24, 0); tram(-238.7, 0, 'v', 33, 0);
  tram(-236.3, 372, 'v', 33, 1); tram(-4.8, 352, 'v', 33, 0);
  tram(-3, 486, 'v', 33, 1);
  tram(-125, 655, 'u', 33, 0); tram(72, 651.5, 'u', 24, 1); tram(330, 190, 'u', 33, 0); tram(385, -40.6, 'u', 33, 0);
  tram(-570, -39.8, 'u', 33, 0); tram(-560, 654.2, 'u', 33, 1); tram(-540, -274, 'u', 24, 1); tram(-575, 192.6, 'u', 33, 0);
  tram(560, -40.2, 'u', 33, 0); tram(610, 189.3, 'u', 33, 1); tram(691, 60, 'v', 33, 0); tram(694.2, -150, 'v', 24, 1); tram(560, 656.6, 'u', 24, 0);
  tram(-1050, -38.8, 'u', 33, 0); tram(-1000, 194.4, 'u', 33, 1); tram(-1090, 653.4, 'u', 24, 1); tram(-1165, 130, 'v', 33, 0); tram(-1168.8, -110, 'v', 24, 1);
  tram(-237.2, 720, 'v', 33, 0); tram(-233.4, 850, 'v', 24, 1); tram(-7.6, 745, 'v', 33, 1); tram(-701, 850, 'v', 24, 1);
  tram(-800, -40.4, 'u', 33, 0); tram(-860, -273, 'u', 24, 1); tram(-770, 192.6, 'u', 33, 1); tram(-845, 655.6, 'u', 33, 0);
  tram(-233.9, 975, 'v', 33, 0);
}

// Queen Victoria Market and the City Baths. Their streets run 28 degrees off the city grid, so T places things
// on that second grid: r runs along Victoria Street, t towards it from the south.
function market(K, tools) {
  const T = kit({ ...tools, grid: tools.grid - 28 * Math.PI / 180 }), { land } = tools, { strip, lay, signals, tram } = ways(T, tools);
  const ground = (G, a, b) => { const [x, y] = G.at(a, b); return land.heightAt(x, -y); };
  const ROOF = '#d9dbd7', SEAM = '#c6c9c5', POST = '#5d6b62', END = '#ece8dc', CREAM_WALL = '#d8c79c', WARES = ['#a8695a', '#c9b27a', '#7f9674', '#71848f', '#c9c4b6', '#8f7079', '#b98f66'];
  // An open shed: posts, a pitched roof that steps down with the street, boarded gables and tables of goods.
  const shed = (G, a0, a1, b0, b1, rise = 2.3, eave = 4.2, step = 13.7) => {
    const n = Math.max(1, Math.round((a1 - a0) / step)), m = (b0 + b1) / 2, w = b1 - b0;
    for (let k = 0; k < n; k++) {
      const p = a0 + (a1 - a0) * k / n, q = a0 + (a1 - a0) * (k + 1) / n, g = ground(G, (p + q) / 2, m), e = g + eave;
      G.pitch(p, q, b0 - 0.3, b1 + 0.3, e, e + rise, 'u', k % 2 ? ROOF : '#d3d6d2', END);
      G.block(p, q, m - 0.5, m + 0.5, e + rise - 0.1, e + rise + 0.25, SEAM);
      for (const b of [b0, b1]) { G.block(p, q, b - 0.12, b + 0.12, e - 0.45, e, END); for (const a of [p + 0.3, (p + q) / 2]) G.block(a - 0.09, a + 0.09, b - 0.09, b + 0.09, ground(G, a, b) - 0.4, e, POST, null); }
      G.block(p - 0.1, p + 0.1, b0, b1, e - 0.3, e, END);
      for (const side of [-1, 1]) for (let a = p + 1.6, i = 0; a < q - 2.4; a += 4.3, i++) {
        const b = m + side * w * 0.24, z = ground(G, a + 1.5, b), c = WARES[(k * 5 + i * 3 + (side > 0 ? 2 : 0) + Math.round(b0)) % 7];
        G.block(a, a + 3, b - 0.7, b + 0.7, z - 0.2, z + 0.85, i % 3 ? '#8c8f8a' : c, '#cdbf9f');
        G.block(a + 0.2, a + 1.2, b - 0.5, b + 0.5, z + 0.85, z + 1.1, WARES[(k + i * 2) % 7]); G.block(a + 1.6, a + 2.7, b - 0.5, b + 0.5, z + 0.85, z + 1.05, WARES[(k * 3 + i + 4) % 7]);
      }
    }
  };
  for (const [b0, b1, rise, eave] of [[690.6, 700], [700, 720, 3.6, 5], [720, 738], [738, 755.6], [759.6, 776.6], [780.4, 797], [801.6, 818.2], [823, 839.8], [843.4, 859.2]]) shed(T, -1030.6, -867, b0, b1, rise, eave);
  // the sheds on the Elizabeth Street side, and the brick and cream halls
  shed(K, -374, -302.6, 1052.4, 1066); shed(K, -364, -302.6, 1072, 1085.8); shed(K, -354, -302.6, 1091, 1103.4);
  K.block(-301.9, -275.9, 1043, 1104.6, 17, 28.4, '#b9876a', '#b9b6ae'); K.pitch(-302.2, -275.6, 1043.2, 1104.6, 28.4, 32, 'v', '#c9ccc8', '#a5684f');
  K.mass([[-348, 1104.6], [-258.2, 1104.6], [-261.9, 1129.8], [-336.4, 1129.8]], 17, 29, CREAM_WALL, '#b9b6ae'); K.pitch(-336, -262, 1105.4, 1129.2, 29, 32.6, 'u', '#c9ccc8', CREAM_WALL);
  for (let u = -326; u < -268; u += 9) K.block(u, u + 3, 1115.6, 1119, 31.6, 33.4, '#dfe1dd', '#eceeea');
  // the row of small gabled shops along Victoria Street
  const shop = (a, b, gable) => {
    const g = ground(T, (a + b) / 2, 877), top = g + (gable ? 4.4 : 4.9);
    T.block(a, b, 865.6, 874.4, g - 1.4, top, gable ? '#8f9492' : '#a0604c', '#b9bbb6');
    if (gable) T.pitch(a, b, 865.6, 874.7, top, top + 1.5, 'v', ROOF, '#cfd1cd'); else T.block(a, b, 874.2, 874.8, top, top + 0.8, END);
    const f = T.board(b, 874.6, a, 874.6), W = b - a, n = Math.max(1, Math.round(W / 5.5));
    f.box(0.15, W - 0.15, top - 1.75, top - 1.6, 0, 2.6, '#9ea4a3'); f.box(0.15, W - 0.15, top - 1.75, top - 1.3, 2.5, 2.62, '#c4c8c6');
    for (let k = 0; k < n; k++) { const x = W * k / n; f.pane(x + 0.4, x + W / n - 1.6, g + 0.6, g + 2.4, 0.06, '#33403f', 2, 1); f.box(x + W / n - 1.4, x + W / n - 0.5, g, g + 2.4, 0, 0.08, ['#7a4438', '#3f5a4c', '#46525a'][k % 3]); }
  };
  for (let k = 0; k < 12; k++) shop(-935 + k * 5.7, -929.3 + k * 5.7, true);
  for (let k = 0; k < 9; k++) shop(-992 + k * 5.66, -986.34 + k * 5.66, true);
  for (const [a, b] of [[-1030, -1019.6], [-1019.6, -1011.4], [-1011.4, -1003], [-1003, -992]]) shop(a, b, false);
  { const g = ground(T, -938, 877); T.block(-941, -935, 859, 874.4, g - 1.4, g + 4.4, '#c0503c', '#b9bbb6'); }
  // the City Baths: two red cupolas over the entrance, and long tiled roofs
  const RED = '#a94f38', TILE = '#c8733f', BAND = '#e2d5b4', WALL = '#994a3c';
  for (const t of [844.6, 859.4]) {
    T.round(-415.6, t, [[2.5, 29.4], [2.5, 32.8], [2.8, 33], [2.8, 33.4]], BAND, 8, Math.PI / 8); T.round(-415.6, t, [...dome(2.6, 33.4, 3), [0.001, 37.6]], RED, 16);
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, b = T.board(-415.6, t, -415.6 + Math.cos(a), t + Math.sin(a)); b.pane(-0.4, 0.4, 30.6, 32.4, 2.36, '#2f3638', 1, 1); }
  }
  T.pitch(-414.5, -357, 846.6, 872.6, 30.2, 35.4, 'u', TILE, WALL); K.pitch(39, 90, 921.6, 941, 30.4, 35.6, 'u', TILE, WALL);
  T.pitch(-417, -404, 828, 846, 30.2, 33.2, 'v', TILE, WALL);
  for (const u of [43, 50]) K.round(u, 931.3, [[1, 34], [1, 36.6], [1.25, 36.7], [0.001, 38.4]], RED, 8);
  // the Eight Hour Day monument, with its globe, on the Russell Street corner
  { const g = ground(T, -193, 868); T.block(-194.6, -191.4, 866.4, 869.6, g - 0.4, g + 1, '#b9b3a6'); T.block(-193.9, -192.1, 867.1, 868.9, g + 1, g + 3.4, '#a89d8f'); T.round(-193, 868, [[0.62, g + 3.4], [0.5, g + 9], [0.8, g + 9.2], [0.8, g + 9.6], [0.4, g + 9.8], ...dome(0.75, g + 10.5, 0.8)], '#a0705c', 12); }
  // the old gaol's little cupola
  { K.round(203, 735, [[1.6, 42.6], [1.6, 46.4], [1.9, 46.6], [1.9, 47], ...dome(1.6, 47, 2.4)], '#a3a49e', 8); }
  // the streets around them
  const S = {
    victoriaW: { axis: 'u', kerb: [879, 901.4], tram: [886.8, 892.8], cuts: [-1051, -847, -768] }, victoria: { axis: 'u', kerb: [879, 901.4], tram: [886.8, 892.4], cuts: [-706, -568, -435] },
    peel: { axis: 'v', kerb: [-1064.6, -1037], tram: [-1053.8, -1047.6], cuts: [650, 888], lanes: [-1058.4, -1042.8] }, swanstonV: { axis: 'v', kerb: [-446.6, -424.4], tram: [-440.2, -433.4], cuts: [800, 890] },
    victoriaE: { axis: 'u', kerb: [877, 898.4], tram: [], cuts: [-435, -310, -182, -50, 85], lanes: [880.4, 884, 891.6, 895] },
    russellT: { axis: 'v', kerb: [-201, -176], tram: [], cuts: [] }, lygonT: { axis: 'v', kerb: [-59, -36], tram: [], cuts: [] },
  };
  lay(S); signals([[S.victoriaE, S.russellT], [S.victoriaE, S.lygonT], [S.victoriaW, S.peel], [S.victoria, S.swanstonV]]);
  tram(-910, 888.4, 'u', 33, 0); tram(-610, 891, 'u', 24, 1);
}

// St James Old Cathedral: a brick nave behind a square tower that turns eight-sided near the top.
// Dudley Street, just north of it, runs 5.5 degrees off the city grid.
function flagstaff(K, tools) {
  const { block, pitch, round, four, east, west, south } = K, BRICKS = '#7d5f50', STONE = '#cdbf9f', SLATE = '#7c7a78', u = -961.2, v = 930.9, h = 3.05;
  block(-968, -954.6, 933.8, 965.6, 24, 33, BRICKS); pitch(-968.4, -954.2, 933.8, 965.6, 33, 37.4, 'v', SLATE, BRICKS);
  block(-971.2, -952.4, 953.6, 958, 24, 30.6, BRICKS, SLATE);
  const nave = [['w', null, 31.6, { n: 6, r: 1, ww: 0.34, wh: 0.6, t: 'a', trim: STONE }], ['b', 31.6, 32.3, { c: BRICKS }], ['co', 32.3, 33, { d: 0.35, c: STONE }]];
  east(934, 953.4, -954.5, BRICKS, nave, { g: [26, 26, 26, 26, 26] }); west(934, 953.4, -968.1, BRICKS, nave, { g: [25, 25, 25, 25, 25] });
  for (const [a, b] of [[-968, -964.4], [-958, -954.6]]) south(a, b, 933.7, BRICKS, [['w', null, 31.6, { n: 1, r: 1, ww: 0.3, wh: 0.5, t: 'a', trim: STONE }], ['b', 31.6, 32.3, {}], ['co', 32.3, 33, { d: 0.35, c: STONE }]], { g: [25.4, 25.4, 25.4, 25.4, 25.4] });
  block(u - h, u + h, v - h, v + h, 24, 41.6, BRICKS, STONE);
  four(u, v, h + 0.05, (b) => drawFront(null, null, { board: b, c: BRICKS, g: [25.4, 25.4, 25.4, 25.4, 25.4], k: [['w', null, 33, { n: 1, r: 1, ww: 0.28, wh: 0.6, t: 'a', trim: STONE }], ['co', 33, 33.6, { d: 0.25, c: STONE }], ['b', 33.6, 36.4, {}], ['co', 36.4, 36.9, { d: 0.2, c: STONE }], ['w', 36.9, 41, { n: 2, r: 1, ww: 0.4, wh: 0.76, t: 'a', trim: STONE }], ['co', 41, 41.9, { d: 0.4, c: STONE }]] }, 990));
  round(u, v, [[3.1, 41.6], [3.1, 46.4], [3.35, 46.6], [3.35, 47.2]], BRICKS, 8, Math.PI / 8); round(u, v, dome(3, 47.2, 1.9), '#8f959a', 16);
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, b = K.board(u, v, u + Math.cos(a), v + Math.sin(a)); b.pane(-0.5, 0.5, 43, 45.6, 2.92, '#2f3638', 1, 1); }
  const D = ways(kit({ ...tools, grid: tools.grid + 5.5 * Math.PI / 180 }), tools);
  D.lay({ dudley: { axis: 'u', kerb: [1116, 1134.6], tram: [], cuts: [-1068, -829], lanes: [1119.6, 1123, 1127.6, 1131] } });
}

export function build(tools) {
  const K = kit(tools), S = tools.shapes;
  station(K, S.station); cathedral(K); square(K, S.square); towers(K, tools); library(K, tools); rmit(K); court(K, tools); cross(K, tools); spring(K, tools); roofs(K); street(K, tools); market(K, tools); flagstaff(K, tools);
}
