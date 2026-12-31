// The detailed houses, shops and towers of a suburb, made from what tools/doncaster.py stored with its squares.
// Runs inside suburbs-worker.js, which has height(), walk() and Numbers.
// Positions are x east, y north, z up from the square's corner, and turn to the scene's x, up, south when stored.

// What the surfaces are made of: 0 plain, 1 brick, 2 tiles, 3 metal sheet, 4 boards, 5 concrete panels
class Made {
  constructor() { this.pos = new Numbers(Float32Array, 1 << 17); this.nor = new Numbers(Int8Array, 1 << 17); this.col = new Numbers(Uint8Array, 1 << 17); this.skin = new Numbers(Float32Array, 1 << 17); this.index = new Numbers(Uint32Array, 1 << 16); this.g = { pos: new Numbers(Float32Array), nor: new Numbers(Int8Array), col: new Numbers(Uint8Array), cell: new Numbers(Float32Array), pane: new Numbers(Float32Array), look: new Numbers(Float32Array), index: new Numbers(Uint32Array) }; }

  static normal(a, b, c) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
    return [x / l * 127, z / l * 127, -y / l * 127];
  }

  face(ps, c, kind = 0, uv) {
    const k = this.pos.n / 3, n = Made.normal(ps[0], ps[1], ps[2]);
    ps.forEach((p, i) => { this.pos.push(p[0], p[2], -p[1]); this.nor.push(n[0], n[1], n[2]); this.col.push(c[0], c[1], c[2]); this.skin.push(uv ? uv[i][0] : 0, uv ? uv[i][1] : 0, kind); });
    for (let i = 2; i < ps.length; i++) this.index.push(k, k + i - 1, k + i);
  }

  pane(ps, c, nx, ny, w, h, look) {
    const g = this.g, k = g.pos.n / 3, n = Made.normal(ps[0], ps[1], ps[2]), cell = [[0, 0], [nx, 0], [nx, ny], [0, ny]];
    ps.forEach((p, i) => { g.pos.push(p[0], p[2], -p[1]); g.nor.push(n[0], n[1], n[2]); g.col.push(c[0], c[1], c[2]); g.cell.push(...cell[i]); g.pane.push(w / nx, h / ny); g.look.push(...look); });
    g.index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }

  done() {
    const g = this.g, all = (o) => ({ pos: o.pos.done(), nor: o.nor.done(), col: o.col.done(), index: o.index.done() });
    return { solid: { ...all(this), skin: this.skin.done() }, glass: g.index.n ? { ...all(g), cell: g.cell.done(), pane: g.pane.done(), look: g.look.done() } : null };
  }
}

const DARKGLASS = [52, 62, 70], TRIM = [232, 231, 225], STEEL = [92, 96, 99], TIMBER = [128, 96, 68];
const tone = (c, k) => [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];
const hexed = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));

// One side of a building, seen from outside: u runs left to right, v is height, w comes out towards you.
class Side {
  constructor(made, a, b) { this.m = made; this.a = a; this.L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6; this.t = [(b[0] - a[0]) / this.L, (b[1] - a[1]) / this.L]; this.n = [this.t[1], -this.t[0]]; }

  at(u, v, w) { return [this.a[0] + this.t[0] * u + this.n[0] * w, this.a[1] + this.t[1] * u + this.n[1] * w, v]; }

  quad(u0, u1, v0, v1, w, c, kind = 0) { this.m.face([this.at(u0, v0, w), this.at(u1, v0, w), this.at(u1, v1, w), this.at(u0, v1, w)], c, kind, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]); }

  box(u0, u1, v0, v1, w0, w1, c, kind = 0) {
    if (u1 - u0 < 0.01 || v1 - v0 < 0.01) return;
    const P = (u, v, w) => this.at(u, v, w), m = this.m;
    this.quad(u0, u1, v0, v1, w1, c, kind);
    m.face([P(u0, v1, w1), P(u1, v1, w1), P(u1, v1, w0), P(u0, v1, w0)], c);
    m.face([P(u0, v0, w0), P(u1, v0, w0), P(u1, v0, w1), P(u0, v0, w1)], tone(c, 0.8));
    m.face([P(u0, v0, w0), P(u0, v0, w1), P(u0, v1, w1), P(u0, v1, w0)], c, kind, [[w0, v0], [w1, v0], [w1, v1], [w0, v1]]);
    m.face([P(u1, v0, w1), P(u1, v0, w0), P(u1, v1, w0), P(u1, v1, w1)], c, kind, [[w1, v0], [w0, v0], [w0, v1], [w1, v1]]);
  }

  glass(u0, u1, v0, v1, w, nx, ny, look, c = DARKGLASS) { if (u1 - u0 > 0.05 && v1 - v0 > 0.05) this.m.pane([this.at(u0, v0, w), this.at(u1, v0, w), this.at(u1, v1, w), this.at(u0, v1, w)], c, nx, ny, u1 - u0, v1 - v0, look); }

  // A wall with openings cut in it, each [u0, u1, v0, v1]. Openings must not overlap.
  wall(v0, v1, holes, c, kind, deep = 0.11) {
    const cuts = [...new Set([0, this.L, ...holes.flatMap((h) => [h[0], h[1]])])].sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k++) {
      const a = cuts[k], b = cuts[k + 1], mid = (a + b) / 2;
      if (b - a < 1e-4) continue;
      let from = v0;
      for (const h of holes.filter((q) => q[0] < mid && q[1] > mid).sort((p, q) => p[2] - q[2])) { if (h[2] > from + 1e-3) this.quad(a, b, from, h[2], 0, c, kind); from = Math.max(from, h[3]); }
      if (v1 > from + 1e-3) this.quad(a, b, from, v1, 0, c, kind);
    }
    const P = (u, v, w) => this.at(u, v, w), dim = tone(c, 0.82);
    for (const [a, b, d, e] of holes) {
      this.m.face([P(a, d, 0), P(a, d, -deep), P(a, e, -deep), P(a, e, 0)], dim); this.m.face([P(b, d, -deep), P(b, d, 0), P(b, e, 0), P(b, e, -deep)], dim);
      this.m.face([P(a, e, -deep), P(b, e, -deep), P(b, e, 0), P(a, e, 0)], dim); this.m.face([P(a, d, 0), P(b, d, 0), P(b, d, -deep), P(a, d, -deep)], dim);
    }
  }

  rail(u0, u1, v, w0, w1, c, clear) {                                    // round three sides of a balcony
    const h = 1.02;
    if (clear) { this.quad(u0, u1, v, v + h, w1, c); this.m.face([this.at(u0, v, w0), this.at(u0, v, w1), this.at(u0, v + h, w1), this.at(u0, v + h, w0)], c); this.m.face([this.at(u1, v, w1), this.at(u1, v, w0), this.at(u1, v + h, w0), this.at(u1, v + h, w1)], c); return; }
    this.box(u0, u1, v + h - 0.06, v + h, w1 - 0.05, w1, c); this.box(u0, u0 + 0.05, v + h - 0.06, v + h, w0, w1, c); this.box(u1 - 0.05, u1, v + h - 0.06, v + h, w0, w1, c);
    for (let k = 0, n = Math.max(2, Math.round((u1 - u0) / 0.24)); k <= n; k++) { const u = u0 + (u1 - u0 - 0.03) * k / n; this.quad(u, u + 0.03, v, v + h, w1 - 0.02, c); }
  }
}

function dice(seed) { let s = (seed * 48271 + 11) % 2147483647 || 1; return () => (s = s * 48271 % 2147483647) / 2147483647; }

const DOORS = [[108, 52, 44], [52, 66, 82], [70, 62, 54], [226, 224, 216], [44, 46, 48], [96, 74, 52]];
const GARAGES = [[224, 222, 214], [206, 200, 186], [120, 110, 98], [90, 94, 97], [150, 116, 84]];

function house(m, d, look, x0, y0, rec, q, tris, rects) {
  const [b, front, garage, gu, gw, along, how, blank, own = {}] = rec, door = own.entry ? own.entry[1] : along, small = how & 1, tall = 1 + (how >> 1), r = dice(b * 131 + x0 * 7 + y0), n = q.length / 2;
  const z = d.bz[b] / 20, low = d.bl[b] / 20 - 0.6, h = d.bh[b] / 20, wall = look.walls[d.bw[b]], tile = look.roofs[d.bf[b]], gable = (d.bs[b] & 16) !== 0;
  const most = rects.reduce((s, p) => Math.max(s, p[3]), 0), slope = most ? Math.min(PITCH, 2.8 / most, h * 0.42 / most) : 0, eave = z + h - most * slope;
  const brick = !small && wall[0] > wall[2] * 1.12 ? 1 : r() < 0.3 && !small ? 4 : 0, trim = ((t) => own.trim ? hexed(own.trim) : t)(r() < 0.7 ? TRIM : r() < 0.5 ? [88, 72, 60] : STEEL), light = trim === TRIM ? 0.85 : 0.2;
  const ground = (u, s) => { const p = s.at(u, 0, 0.3); return height(x0 + p[0], y0 + p[1]); };
  const floors = Math.max(1, Math.min(tall, Math.floor((eave - z) / 2.3))), step = (eave - z) / floors, upper = floors > 1 && r() < 0.35 ? (brick ? [226, 220, 206] : tone(wall, 0.85)) : wall;
  for (let k = 0; k < n; k++) {
    const e = (k + 1) % n, s = new Side(m, [q[k * 2], q[k * 2 + 1]], [q[e * 2], q[e * 2 + 1]]), L = s.L, holes = [], things = [];
    if (k === garage) {
      const f = Math.max(Math.min(ground(gu, s), ground(gu + gw, s)), z - 2.5) - 0.02, t = Math.min(f + 2.25, eave - 0.15), c = ((g) => own.gc ? hexed(own.gc) : g)(GARAGES[Math.floor(r() * 5)]);
      if (own.carport) things.push(() => {
        const top = Math.min(f + 2.5, eave - 0.05); s.box(gu, gu + gw, top, top + 0.2, 0, 5.4, trim);
        for (const u of [gu + 0.1, gu + gw - 0.22]) for (const w of [2.6, 5.1]) s.box(u, u + 0.12, f - 0.4, top, w, w + 0.12, trim);
      });
      else holes.push([gu, gu + gw, f, t]);
      if (!own.carport) things.push(() => { s.quad(gu, gu + gw, f, t, -0.11, c); for (let v = f + 0.55; v < t - 0.1; v += 0.55) s.quad(gu, gu + gw, v, v + 0.035, -0.1, tone(c, 0.72)); });
    }
    let doorAt = null;
    if (k === (own.entry ? own.entry[0] : front) && !small && door > 0.6 && door < L - 0.6) {
      const f = Math.min(Math.max(ground(door, s), z - 2.5) + 0.18, eave - 2.3), t = Math.min(f + 2.12, eave - 0.1), c = DOORS[Math.floor(r() * DOORS.length)], side = r() < 0.4 && door + 1.05 < L - 0.3;
      doorAt = f; holes.push([door - 0.48, door + (side ? 0.95 : 0.48), f, t]);
      things.push(() => {
        s.quad(door - 0.48, door + 0.48, f, t, -0.1, c); s.quad(door + 0.3, door + 0.36, f + 0.95, f + 1.1, -0.085, [200, 196, 180]); if (side) s.glass(door + 0.5, door + 0.95, f, t, -0.1, 1, 1, [0, r(), light]);
        s.box(door - 0.8, door + 0.8, f - 0.6, f - 0.02, 0, 1.3, [176, 172, 162]);
        const style = r();
        if (style < 0.7 && !own.entry && f + 2.6 < eave + 0.4) {                                                     // a porch
          const top = Math.min(f + 2.5, eave - 0.05); s.box(door - 1.2, door + 1.2, top, top + 0.16, 0, 1.6, trim);
          for (const u of [door - 1.1, door + 0.98]) s.box(u, u + 0.12, f - 0.5, top, 1.4, 1.52, trim);
        }
      });
    }
    if (!blank.includes(k) && L > 1.5 && !small) for (let j = 0; j < floors; j++) {
      const base = z + step * j, room = step - 0.25, face = k === front, every = face ? 3.6 : 4.8, count = Math.max(1, Math.round((L - 0.6) / every)), bay = L / count;
      const deck = j === 1 && face && L > 6 && (own.deck ?? r() < 0.45);
      if (deck) {
        const u0 = 0.4, u1 = L - 0.4, out = 1.5; s.box(u0, u1, base - 0.18, base, 0, out, tone(trim, 0.95)); s.rail(u0, u1, base, 0, out, r() < 0.4 ? [170, 186, 190] : trim, r() < 0.4);
        for (const u of [u0 + 0.05, u1 - 0.17]) if (doorAt === null || Math.abs(u - door) > 0.8) s.box(u, u + 0.12, z - 1.5, base - 0.18, out - 0.2, out - 0.08, trim);
      }
      for (let i = 0; i < count; i++) {
        const mid = bay * (i + 0.5), roll = r(), tall = deck || (!face && j === 0 && roll > 0.86), wide = Math.min(bay - 0.7, tall ? 2.6 : face ? 1.6 + roll * 1.0 : 0.9 + roll * 0.9);
        if (wide < 0.5 || (!face && roll < 0.28)) continue;
        const v0 = base + (tall ? 0.08 : roll < 0.4 && !face ? 1.25 : 0.85), v1 = Math.min(base + 2.12, base + room), a = mid - wide / 2, e2 = mid + wide / 2;
        if (v1 - v0 < 0.45 || holes.some((o) => a < o[1] + 0.25 && e2 > o[0] - 0.25 && v0 < o[3] + 0.2 && v1 > o[2] - 0.2)) continue;
        if (j === 0 && ground(mid, s) > v0 + 0.3) continue;
        holes.push([a, e2, v0, v1]); const seed = r();
        things.push(() => { s.glass(a, e2, v0, v1, -0.1, Math.max(1, Math.round(wide / 1.1)), 1, [0, seed, light]); if (!tall) s.box(a - 0.06, e2 + 0.06, v0 - 0.09, v0, 0, 0.07, brick ? tone(wall, 0.8) : trim); });
      }
    }
    const flat = rects.length ? eave : z + h;
    if (floors > 1 && upper !== wall) { const cut = z + step - 0.12, lowHoles = [], high = []; for (const o of holes) { if (o[2] >= cut) high.push(o); else if (o[3] <= cut) lowHoles.push(o); else { lowHoles.push([o[0], o[1], o[2], cut]); high.push([o[0], o[1], cut, o[3]]); } } s.wall(low, cut, lowHoles, wall, brick); s.wall(cut, flat, high, upper, 0); }
    else s.wall(low, flat, holes, wall, brick);
    for (const f of things) f();
    if (k === front && L > 5 && !small) s.box(L - 0.16, L - 0.08, z - 0.6, eave - 0.05, 0, 0.08, tone(trim, 0.9));           // downpipe
    if (!rects.length) s.box(-0.12, L + 0.12, z + h - 0.02, z + h + 0.2, -0.1, 0.22, trim);                                     // a flat roof's edge
  }
  if (own.port) {                                                                                                  // a carport beside the house, open to the south
    const [ax, ay, bx, by] = own.port, s = new Side(m, [ax, ay], [bx, ay]), back = ay - by, w = bx - ax, f = [0, w].flatMap((u) => [0, back].map((v) => { const p = s.at(u, 0, v); return height(x0 + p[0], y0 + p[1]); })), top = Math.max(Math.min(Math.max(...f) + 2.4, eave - 0.05), Math.max(...f) + 2.1);
    s.box(0, w, top, top + 0.22, back, 0, trim);
    for (const u of [0.1, w - 0.22]) for (const v of [back + 0.1, ...(own.entry ? [] : [back / 2]), -0.3]) s.box(u, u + 0.12, Math.min(...f) - 0.3, top, v, v + 0.12, trim);
  }
  const cap = rects.length ? eave - 0.01 : z + h + 0.12;
  for (let t = 0; t < tris.length; t += 3) m.face([0, 1, 2].map((c) => [q[tris[t + c] * 2], q[tris[t + c] * 2 + 1], cap]), tile, rects.length ? 0 : 3, [0, 1, 2].map((c) => [q[tris[t + c] * 2], q[tris[t + c] * 2 + 1]]));
  // ---- pitched roofs, with eaves, ridge and hip caps ----
  let best = null;
  const kind = tile[2] > 195 ? 3 : 2, ridge = tone(tile, 0.86), over = small ? 0.25 : 0.5;
  for (const [x, y, w, dd, a] of rects) {
    const c = Math.cos(a), i = Math.sin(a), L = w + (gable ? 0.3 : over), W = dd + over, up = eave + dd * slope, dn = eave - over * slope, R = gable ? L : Math.max(L - W, 0.01), T = Math.hypot(W, up - dn);
    const P = (u, v, h_) => [x + u * c - v * i, y + u * i + v * c, h_], A = P(-L, -W, dn), B = P(L, -W, dn), C = P(L, W, dn), D = P(-L, W, dn), E = P(-R, 0, up), F = P(R, 0, up);
    m.face([A, B, F, E], tile, kind, [[-L, 0], [L, 0], [R, T], [-R, T]]); m.face([C, D, E, F], tile, kind, [[-L, 0], [L, 0], [R, T], [-R, T]]);
    if (gable) for (const s of [-1, 1]) m.face([P(s * w, -dd * s, eave), P(s * w, dd * s, eave), P(s * w, 0, up)], brick ? wall : upper, brick, [[-dd, 0], [dd, 0], [0, up - eave]]);
    else { m.face([B, C, F], tile, kind, [[-W, 0], [W, 0], [0, T]]); m.face([D, A, E], tile, kind, [[-W, 0], [W, 0], [0, T]]); }
    const soffit = tone(trim, 0.9), g0 = dn - 0.17;
    for (const [p, s] of [[A, B], [B, C], [C, D], [D, A]]) {
      if (gable && (p === B || p === D)) continue;
      m.face([[p[0], p[1], g0], [s[0], s[1], g0], [s[0], s[1], dn + 0.03], [p[0], p[1], dn + 0.03]], trim);
      const inx = (v) => [x + (v[0] - x) * (1 - over / L), y + (v[1] - y) * (1 - over / L), g0]; m.face([[p[0], p[1], g0], inx(p), inx(s), [s[0], s[1], g0]], soffit);
    }
    if (kind === 2) for (const [p, s] of [[E, F], ...(gable ? [] : [[A, E], [D, E], [B, F], [C, F]])]) {
      const dx = s[0] - p[0], dy = s[1] - p[1], l = Math.hypot(dx, dy); if (l < 0.6) continue; const nx = -dy / l * 0.13, ny = dx / l * 0.13;
      m.face([[p[0] + nx, p[1] + ny, p[2] + 0.02], [p[0], p[1], p[2] + 0.1], [s[0], s[1], s[2] + 0.1], [s[0] + nx, s[1] + ny, s[2] + 0.02]], ridge); m.face([[p[0], p[1], p[2] + 0.1], [p[0] - nx, p[1] - ny, p[2] + 0.02], [s[0] - nx, s[1] - ny, s[2] + 0.02], [s[0], s[1], s[2] + 0.1]], ridge);
    }
    if (!best || w * dd > best.w * best.dd) best = { x, y, w, dd, c, i, up, dn, L, W, R, P, T };
  }
  if (best && !small) {
    const { w, dd, c, W, R, P, up, dn } = best;
    if ((own.solar ?? r() < 0.24) && dd > 3 && w > 4) {                                                             // solar panels on the side nearer north
      const s = c >= 0 ? 1 : -1, cols = Math.min(6, Math.floor(R * 2 / 1.05)), at = (u, t) => P(u, s * W * (1 - t), dn + (up - dn) * t + 0.11);
      for (let row = 0; row < 2; row++) for (let k = 0; k < cols; k++) { const u = (k - cols / 2) * 1.05, t0 = 0.24 + row * 0.33; m.face([at(u, t0), at(u + 1, t0), at(u + 1, t0 + 0.31), at(u, t0 + 0.31)], [34, 44, 70]); }
    }
    if ((own.chimney ?? r() < 0.4) && w > 3.5) {                                                                      // a chimney
      const u = (r() - 0.5) * w, v = dd * 0.45 * (r() < 0.5 ? -1 : 1), p = P(u, v, 0), s = new Side(m, [p[0] - 0.35, p[1] - 0.3], [p[0] + 0.35, p[1] - 0.3]); s.box(0, 0.7, eave - 0.2, up + 0.7, -0.6, 0, own.chimney ? hexed(own.chimney) : brick ? tone(wall, 0.92) : [150, 84, 62], own.chimney ? brick : 1); s.box(-0.05, 0.75, up + 0.7, up + 0.82, -0.65, 0.05, [120, 112, 104]); s.quad(0, 0.7, eave, up + 0.7, -0.6, wall, 1);
    }
  }
}

// ---- larger buildings: an outline with a kind of wall ----
function block(m, x0, y0, v, tris, B, z, low) {
  const [za, zb] = B.z, foot = za > 0 ? z + za : low, top = z + zb, skin = hexed(B.c), c2 = hexed(B.c2), roof = hexed(B.r), n = v.length / 2, storeys = Math.max(1, B.n), rise = (zb - za - (zb - za > 6 ? 0.6 : 0.3)) / storeys, r = dice(B.b * 17 + Math.round(za * 7) + n), brick = skin[0] > skin[2] * 1.15 ? 1 : 0;
  const base = z + za, s = B.s;
  if (s === 'vault') return vault(m, v, B, z, skin, c2);
  if (s === 'pyramid') { let x = 0, y = 0; for (let k = 0; k < n; k++) { x += v[k * 2] / n; y += v[k * 2 + 1] / n; } for (let k = 0; k < n; k++) { const e = (k + 1) % n; m.face([[v[k * 2], v[k * 2 + 1], base], [v[e * 2], v[e * 2 + 1], base], [x, y, top]], k % 4 === 0 ? c2 : skin, 3, [[0, 0], [20, 0], [10, 12]]); } return; }
  let lobby = B.f.length ? B.f[0] : 0, far = 0;
  for (let k = 0; k < n; k++) { const e = (k + 1) % n, l = Math.hypot(v[e * 2] - v[k * 2], v[e * 2 + 1] - v[k * 2 + 1]); if ((B.f.length ? B.f.includes(k) : true) && l > far) { far = l; lobby = k; } }
  for (let k = 0; k < n; k++) {
    const e = (k + 1) % n, d = new Side(m, [v[k * 2], v[k * 2 + 1]], [v[e * 2], v[e * 2 + 1]]), L = d.L, fronted = B.f.includes(k), edge = B.x.includes(k);
    const p = d.at(L / 2, 0, 0.5), gz = height(x0 + p[0], y0 + p[1]), street = Math.min(Math.max(gz, z - 3), z + 2.5);
    const plainEnd = B.e && B.e.includes(k);
    if (plainEnd && s !== 'bands') { d.quad(0, L, foot, top, 0, hexed(B.ec), 5); continue; }
    const kind = edge || L < 1.4 ? 'blank' : s;
    const c = plainEnd ? hexed(B.ec) : skin;
    if (kind === 'flats') {
      const bays = Math.max(1, Math.round(L / 3.9)), bay = L / bays, holes = [], more = [], swap = r() < 0.5 ? 1 : 0;
      for (let j = 0; j < storeys; j++) for (let i = 0; i < bays; i++) {
        const y = base + rise * j, u = bay * i; if (y + 2.3 < street) continue;
        if (za === 0 && j === 0 && k === lobby && i === bays >> 1) continue;
        if ((i + swap) % 2 === 0 && bays > 1 && L > 7) { holes.push([u + 0.35, u + bay - 0.35, y + 0.05, y + rise - 0.5]); more.push(() => { d.glass(u + 0.35, u + bay - 0.35, y + 0.05, y + rise - 0.5, -0.3, 3, 1, [0, r(), 0.25]); if (j > 0 || za > 0) { d.box(u + 0.1, u + bay - 0.1, y - 0.2, y, 0, 1.4, tone(c, 0.98)); d.rail(u + 0.1, u + bay - 0.1, y, 0, 1.4, j % 3 === 2 ? c2 : [186, 196, 198], true); } }); }
        else { const w = Math.min(1.7, bay * 0.45), a = u + bay / 2 - w / 2; holes.push([a, a + w, y + 0.75, y + 2.25]); more.push(() => { d.glass(a, a + w, y + 0.75, y + 2.25, -0.2, 2, 1, [0, r(), 0.3]); }); }
      }
      if (za === 0 && k === lobby) entrance(d, bay * (bays >> 1) + bay / 2, street, more, holes, r);
      d.wall(foot, top, holes, c, brick, 0.25); for (const f of more) f();
      for (let i = swap; i < bays; i += 4) d.box(bay * i + bay * 0.04, bay * i + 0.3, foot, top, 0, 0.12, c2);
      d.box(0, L, top - 0.45, top + 0.35, -0.15, 0.1, c2);
    } else if (kind === 'bands') {
      for (let j = 0; j < storeys; j++) { const y = base + rise * j, a = y + 0.95; if (y > street - 1) { d.quad(0, L, y - 0.2, y, 0.9, c); d.box(-0.3, L + 0.3, y - 0.25, a, 0.75, 0.95, j % 4 === 3 ? tone(c, 0.93) : c); m.face([d.at(-0.3, y - 0.25, 0), d.at(L + 0.3, y - 0.25, 0), d.at(L + 0.3, y - 0.25, 0.95), d.at(-0.3, y - 0.25, 0.95)], tone(c, 0.7)); } d.glass(0, L, Math.max(y, foot), y + rise, 0, Math.max(1, Math.round(L / 1.6)), 1, [1, r(), 0.15], c2); }
      d.box(-0.3, L + 0.3, top - 0.4, top + 0.3, -0.1, 0.95, c); if (foot < base) d.quad(0, L, foot, base, 0, tone(c, 0.6), 5);
    } else if (kind === 'dark' || kind === 'glass') {
      const cols = Math.max(1, Math.round(L / (kind === 'dark' ? 1.8 : 1.5))); d.glass(0, L, foot, top, 0, cols, storeys, [1, r(), 0.12], c2);
      for (let j = 0; j <= storeys; j++) { const y = Math.min(base + rise * j, top); if (y > foot) d.box(-0.1, L + 0.1, y - 0.14, y + 0.14, 0, kind === 'dark' ? 0.75 : 0.15, c); }
      if (kind === 'dark') for (let i = 0, w = Math.max(1, Math.round(L / 7)); i <= w; i++) { const u = Math.min(L - 0.12, L * i / w); d.box(u, u + 0.12, base, top, 0, 0.75, tone(c, 0.9)); }
    } else if (kind === 'strip') {
      for (let j = 0; j < storeys; j++) { const y = base + rise * j; d.box(0, L, j ? y : foot, y + rise * 0.56, 0, 0.22, c); d.glass(0, L, y + rise * 0.56, y + rise, 0.02, Math.max(1, Math.round(L / 1.4)), 1, [1, r(), 0.1], [38, 44, 50]); }
      for (let i = 1; i < L / 1.2; i++) d.quad(i * 1.2, i * 1.2 + 0.05, foot, top, 0.235, tone(c, 0.86)); d.box(0, L, top - 0.6, top + 0.4, -0.1, 0.25, c);
    } else if (kind === 'panels') {
      const cols = Math.max(1, Math.round(L / 11)); for (let i = 0; i < cols; i++) d.quad(L * i / cols, L * (i + 1) / cols, foot, top, 0, [c, tone(c, 0.92), c2, c, tone(c2, 1.12)][(i * 2 + k) % 5], 5);
      if (za === 0) for (let i = 1; i < cols; i++) d.box(L * i / cols - 0.45, L * i / cols + 0.45, foot, top - 1.5, 0, 0.35, tone(c2, 1.05)); d.box(0, L, top - 0.1, top + 0.8, -0.2, 0.06, tone(c, 0.85));
    } else if (kind === 'deck') {
      d.quad(0, L, foot, top - 0.5, -1.6, [44, 46, 48]);
      for (let j = 0; j <= storeys; j++) { const y = base + (zb - za - 0.9) * j / storeys; if (y > street + 1.2) d.box(0, L, y - 0.25, y + 0.95, -0.25, 0, c, 5); else if (j === 0) d.quad(0, L, foot, base + 0.3, 0, tone(c, 0.8), 5); }
      for (let i = 0, w = Math.max(1, Math.round(L / 8)); i <= w; i++) { const u = Math.min(L - 0.5, L * i / w); d.box(u, u + 0.5, foot, top - 0.4, -0.6, -0.05, tone(c, 0.9), 5); }
    } else if (kind === 'copper') {
      d.quad(0, L, foot, top, 0.3, c, 3); for (let i = 0; i < L * 1.1; i++) { const u = r() * (L - 0.6), y = base + 3 + r() * (zb - za - 9), h = 2 + r() * 2.5; d.glass(u, u + 0.45, y, y + h, 0.33, 1, 1, [1, r(), 0.1], c2); }
    } else if (kind === 'office' || kind === 'school') {
      const bays = Math.max(1, Math.round(L / (kind === 'office' ? 4.2 : 4.6))), bay = L / bays, holes = [], more = [];
      for (let j = 0; j < storeys; j++) for (let i = 0; i < bays; i++) { const y = base + rise * j, u = bay * i, wide = kind === 'office' ? 0.4 : 1; if (y + 2.4 < street || (za === 0 && j === 0 && k === lobby && i === bays >> 1) || (kind === 'school' && r() < 0.25)) continue; if (bay - wide * 2 < 0.4) continue; holes.push([u + wide, u + bay - wide, y + 0.9, Math.min(y + 2.5, top - 0.5)]); more.push(() => d.glass(u + wide, u + bay - wide, y + 0.9, Math.min(y + 2.5, top - 0.5), -0.15, 2, 1, [0, r(), 0.3], kind === 'office' ? c2 : DARKGLASS)); }
      if (za === 0 && k === lobby) entrance(d, bay * (bays >> 1) + bay / 2, street, more, holes, r);
      d.wall(foot, top, holes, c, brick, 0.18); for (const f of more) f(); d.box(0, L, top - 0.3, top + 0.4, -0.15, 0.12, tone(c, 0.9));
    } else if ((kind === 'mall' || kind === 'shop' || kind === 'shed') && fronted && L > 4) {
      // Shopfronts: mostly glass, and one doorway to a shop
      const y = street + 0.12, head = Math.min(y + 3, top - 0.8), units = Math.max(1, Math.round(L / 13)), u0 = L / units, holes = [], more = [];
      for (let i = 0; i < units; i++) {
        const a = u0 * i + 0.35, b = u0 * (i + 1) - 0.35, w = Math.min(1.9, (b - a) * 0.4), at = a + (b - a - w) * (0.3 + 0.4 * r()); holes.push([a, b, y, head]);
        more.push(() => { const seed = r(); d.quad(a, b, y, y + 0.35, -0.08, tone(c, 0.7)); d.glass(a, at, y + 0.35, head, -0.1, Math.max(1, Math.round((at - a) / 1.8)), 1, [2, seed, 0.2], [125, 122, 112]); d.glass(at + w, b, y + 0.35, head, -0.1, Math.max(1, Math.round((b - at - w) / 1.8)), 1, [2, seed, 0.2], [125, 122, 112]); d.glass(at, at + w, y, head, -0.07, 2, 1, [2, seed + 0.1, 0.12], [92, 96, 98]); });
      }
      if (storeys > 1 && top - head > 4.2) for (let j = 1; j < storeys; j++) { const t = base + rise * j; if (t < head + 0.6) continue; holes.push([0.6, L - 0.6, t + 0.8, t + rise - 0.7]); more.push(() => d.glass(0.6, L - 0.6, t + 0.8, t + rise - 0.7, -0.1, Math.max(1, Math.round(L / 1.8)), 1, [1, r(), 0.2])); }
      d.wall(foot, top, holes, c, brick); for (const f of more) f();
      if (kind !== 'shed') { d.box(0.1, L - 0.1, head + 0.1, head + 0.3, 0, 1.9, c2); } else d.box(0, L, top - 1.1, top + 0.3, -0.1, 0.25, c); if (kind === 'mall') d.box(0, L, top - 1.2, top - 0.9, 0, 0.3, c2);
      d.box(0, L, top - 0.1, top + 0.45, -0.15, 0.08, tone(c, 0.9));
    } else if (kind === 'pub') {
      const bays = Math.max(1, Math.round(L / 6)), bay = L / bays, holes = [], more = []; for (let i = 0; i < bays; i++) { if (r() < 0.35 || bay < 2.5) continue; const a = bay * i + 0.9, b = bay * (i + 1) - 0.9; holes.push([a, b, z + 0.7, z + 2.6]); more.push(() => d.glass(a, b, z + 0.7, z + 2.6, -0.1, 3, 1, [0, r(), 0.2])); }
      d.wall(foot, top, holes, c, brick); for (const f of more) f(); d.box(-0.6, L + 0.6, top - 0.1, top + 0.15, -0.1, 0.8, c2);
    } else { d.quad(0, L, foot, top, 0, kind === 'shed' ? tone(c2, 0.98) : c, brick || (kind === 'shed' ? 3 : 5)); d.box(0, L, top - 0.1, top + 0.45, -0.15, 0.08, tone(kind === 'shed' ? c2 : c, 0.9)); }
  }
  // ---- the roof ----
  if (B.hips) {
    for (const [x, y, w, h, a] of B.hips) {
      const co = Math.cos(a), si = Math.sin(a), H = h + 0.8, W = w + 0.8, up = top + h * 0.4, R = Math.max(W - H, 0.01), T = Math.hypot(H, h * 0.4), P = (u, q, t) => [x + u * co - q * si, y + u * si + q * co, t];
      for (const [ps, l] of [[[P(-W, -H, top), P(W, -H, top), P(R, 0, up), P(-R, 0, up)], W], [[P(W, H, top), P(-W, H, top), P(-R, 0, up), P(R, 0, up)], W], [[P(W, -H, top), P(W, H, top), P(R, 0, up)], H], [[P(-W, H, top), P(-W, -H, top), P(-R, 0, up)], H]]) m.face(ps, roof, 2, ps.length === 4 ? [[-l, 0], [l, 0], [R, T], [-R, T]] : [[-l, 0], [l, 0], [0, T]]);
    }
    return;
  }
  let sum = 0; const T = []; for (let t = 0; t < tris.length; t += 3) { const p = [0, 1, 2].map((k) => [v[tris[t + k] * 2], v[tris[t + k] * 2 + 1], top]); m.face(p, roof, 3 * (s === 'shed' || s === 'shop'), p.map((a) => [a[0], a[1]])); const area = Math.abs((p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1])) / 2; sum += area; T.push([sum, p]); }
  const inside = (x, y) => { let on = false; for (let a = 0, b = n - 1; a < n; b = a++) if ((v[a * 2 + 1] > y) !== (v[b * 2 + 1] > y) && x < (v[b * 2] - v[a * 2]) * (y - v[a * 2 + 1]) / (v[b * 2 + 1] - v[a * 2 + 1]) + v[a * 2]) on = !on; return on; };
  if (B.top === 'cars') {
    let l = 1e9, t = 1e9, R = -1e9, u = -1e9; for (let k = 0; k < n; k++) { l = Math.min(l, v[k * 2]); R = Math.max(R, v[k * 2]); t = Math.min(t, v[k * 2 + 1]); u = Math.max(u, v[k * 2 + 1]); }
    const PAINTS = [[226, 227, 226], [226, 227, 226], [150, 153, 156], [48, 50, 54], [92, 96, 100], [130, 38, 34], [44, 66, 112]], clear = (x, y) => B.b >= 0 && (!B.only || (x > B.only[0] && x < B.only[2] && y > B.only[1] && y < B.only[3])) && (B.holes || []).every((h) => x < h[0] - 3 || x > h[2] + 3 || y < h[1] - 3 || y > h[3] + 3);
    for (let y = t + 5, row = 0; y < u - 5; y += row++ % 2 ? 11.5 : 5.2) for (let x = l + 4; x < R - 4; x += 2.6) {
      if (!inside(x - 1.4, y - 2.6) || !inside(x + 1.4, y + 2.6) || !clear(x, y)) continue;
      m.face([[x - 1.3, y - 2.4, top + 0.03], [x - 1.2, y - 2.4, top + 0.03], [x - 1.2, y + 2.4, top + 0.03], [x - 1.3, y + 2.4, top + 0.03]], [226, 226, 220]);
      if (r() < 0.4) continue; const a = new Side(m, [x - 0.88, y - 2.15], [x + 0.88, y - 2.15]), p = PAINTS[Math.floor(r() * 7)]; a.box(0, 1.76, top + 0.25, top + 0.85, -4.3, 0, p); a.box(0.12, 1.64, top + 0.85, top + 1.4, -3.5, -1.1, [40, 46, 52]); a.box(0.16, 1.6, top + 1.4, top + 1.44, -3.2, -1.5, p); a.quad(0, 1.76, top + 0.25, top + 0.85, -4.3, p);
    }
  } else if (sum > 90 && s !== 'copper' && s !== 'pub') for (let k = 0, q = Math.min(26, Math.round(sum / (B.top === 'plant' ? 45 : 170))); k < q; k++) {                // air conditioning
    const at = r() * sum, p = T.find((a) => a[0] >= at)[1]; let a = r(), b = r(); if (a + b > 1) { a = 1 - a; b = 1 - b; } const x = p[0][0] + (p[1][0] - p[0][0]) * a + (p[2][0] - p[0][0]) * b, y = p[0][1] + (p[1][1] - p[0][1]) * a + (p[2][1] - p[0][1]) * b, w = 0.8 + r() * 1.6;
    if (![[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([i, j]) => inside(x + i * (w + 0.6), y + j * (w + 0.6)))) continue; const d = new Side(m, [x - w, y - w * 0.7], [x + w, y - w * 0.7]); d.box(0, w * 2, top, top + 0.9 + r() * 1.1, -w * 1.4, 0, tone([190, 193, 194], 0.88 + r() * 0.2)); const back = new Side(m, [x + w, y + w * 0.7], [x - w, y + w * 0.7]); back.quad(0, w * 2, top, top + 0.9, 0, [170, 172, 172]);
  }
}

function entrance(d, u, street, more, holes, r) {
  const y = street + 0.1; for (let k = holes.length - 1; k >= 0; k--) if (holes[k][0] < u + 1.4 && holes[k][1] > u - 1.4 && holes[k][2] < y + 2.7 && holes[k][3] > y) return;
  holes.push([u - 1.2, u + 1.2, y, y + 2.5]); more.push(() => { d.glass(u - 1.2, u + 1.2, y, y + 2.5, -0.15, 2, 1, [2, r(), 0.15], [120, 116, 104]); d.box(u - 1.9, u + 1.9, y + 2.65, y + 2.85, 0, 1.8, [70, 74, 77]); });
}

// A curved roof along the longer way of its outline's box.
function vault(m, v, B, z, c, c2) {
  let e = 0, len = 0; const n = v.length / 2; for (let k = 0; k < n; k++) { const q = (k + 1) % n, l = Math.hypot(v[q * 2] - v[k * 2], v[q * 2 + 1] - v[k * 2 + 1]); if (l > len) { len = l; e = k; } }
  const q = (e + 1) % n, tx = (v[q * 2] - v[e * 2]) / len, ty = (v[q * 2 + 1] - v[e * 2 + 1]) / len; let a = 1e9, b = -1e9, f = 1e9, g = -1e9; for (let k = 0; k < n; k++) { const s = v[k * 2] * tx + v[k * 2 + 1] * ty, t = -v[k * 2] * ty + v[k * 2 + 1] * tx; a = Math.min(a, s); b = Math.max(b, s); f = Math.min(f, t); g = Math.max(g, t); }
  const lo = z + B.z[0], hi = z + B.z[1], N = 10, P = (s, k) => { const t = f + (g - f) * k / N, y = lo + (hi - lo) * Math.sin(Math.PI * (0.12 + 0.76 * k / N)); return [s * tx - t * ty, s * ty + t * tx, y]; }, cols = Math.max(1, B.n * 2);
  for (let i = 0; i < cols; i++) for (let k = 0; k < N; k++) { const s0 = a + (b - a) * i / cols, s1 = a + (b - a) * (i + 1) / cols; m.face([P(s0, k), P(s1, k), P(s1, k + 1), P(s0, k + 1)], i % 2 && k > 1 && k < N - 2 ? c2 : c); }
  for (const s of [a, b]) { const ps = []; for (let k = 0; k <= N; k++) ps.push(P(s, k)); ps.push([ps[N][0], ps[N][1], lo - 1], [ps[0][0], ps[0][1], lo - 1]); for (let k = 0; k < N; k++) m.face([[ps[k][0], ps[k][1], lo - 1], [ps[k + 1][0], ps[k + 1][1], lo - 1], ps[k + 1], ps[k]], tone(c, 0.9)); }
  for (const k of [0, N]) { const p = P(a, k), s = P(b, k); m.face([[p[0], p[1], lo - 1], [s[0], s[1], lo - 1], s, p], tone(c, 0.92)); }
}

function fences(m, d, x0, y0, on) {
  if (!d.fk) return;
  const HEDGE = [[84, 108, 58], [102, 124, 66], [68, 92, 56]], BRICK = [[150, 92, 66], [122, 84, 64], [176, 150, 118]];
  for (let k = 0; k < d.fk.length; k++) {
    const [ax, ay, bx, by] = [0, 1, 2, 3].map((i) => d.fv[k * 4 + i] / 20); if (!on((ax + bx) / 2, (ay + by) / 2)) continue;
    const kind = d.fk[k], r = dice(k * 77 + 5), L = Math.hypot(bx - ax, by - ay), parts = Math.ceil(L / 2.2), high = kind === 1 ? 0.8 + r() * 0.8 : kind === 0 ? 0.65 : 1, c = kind === 1 ? HEDGE[k % 3] : kind === 0 ? BRICK[k % 3] : kind === 2 ? [222, 218, 206] : [214, 210, 200], w = kind === 1 ? 0.75 : kind === 2 ? 0.06 : 0.22;
    for (let i = 0; i < parts; i++) {
      const A = [ax + (bx - ax) * i / parts, ay + (by - ay) * i / parts], C = [ax + (bx - ax) * (i + 1) / parts, ay + (by - ay) * (i + 1) / parts], g = Math.min(height(x0 + A[0], y0 + A[1]), height(x0 + C[0], y0 + C[1])), up = Math.max(height(x0 + A[0], y0 + A[1]), height(x0 + C[0], y0 + C[1])), s = new Side(m, A, C), hh = up + high + (kind === 1 ? r() * 0.12 : 0);
      if (kind === 2) { for (let u = 0; u < s.L; u += 0.22) { s.quad(u, Math.min(u + 0.1, s.L), g + 0.05, hh, 0.03, c); } s.box(0, s.L, up + 0.7, up + 0.78, -0.03, 0.02, c); }
      else { s.box(0, s.L, g - 0.2, hh, -w / 2, w / 2, c, kind === 0 ? 1 : 0); s.quad(0, s.L, g - 0.2, hh, -w / 2, c, kind === 0 ? 1 : 0); if (kind !== 1) s.box(0, 0.34, g - 0.2, hh + 0.14, -0.2, 0.2, tone(c, 0.95), kind === 0 ? 1 : 0); }
    }
  }
}

// Everything on one plot: 200 m a side.
function fine(d, cell, plot, look) {
  const m = new Made(), x0 = cell[0] * 1000, y0 = cell[1] * 1000, v = d.v ||= walk(d.bv), hp = d.rp ||= d.hp ? walk(d.hp) : [], hn = d.hs ? d.hs.length / 2 : 0;
  if (!d.starts) { let a = 0, t = 0, h = 0; d.starts = Array.from(d.bn, (n, b) => { const s = [a, t, h]; a += n; t += d.bt[b] * 3; h += d.br[b]; return s; }); }
  for (const rec of d.homes) {
    const b = rec[0]; if (d.fd[b] !== plot) continue; const [a, t, h] = d.starts[b], rects = [];
    for (let k = h; k < h + d.br[b]; k++) rects.push([hp[k * 2], hp[k * 2 + 1], d.hs[k] / 20, d.hs[hn + k] / 20, d.ha[k] / 65535 * Math.PI]);
    house(m, d, look, x0, y0, rec, v.subarray(a * 2, (a + d.bn[b]) * 2), d.bi.subarray(t, t + d.bt[b] * 3), rects);
  }
  for (const B of d.blocks) { if (B.plot !== plot) continue; const [a, t] = d.starts[B.b]; block(m, x0, y0, B.v || v.subarray(a * 2, (a + d.bn[B.b]) * 2), B.t || d.bi.subarray(t, t + d.bt[B.b] * 3), B, d.bz[B.b] / 20, d.bl[B.b] / 20 - 1); }
  const at = (x, y) => 1 + Math.floor(y / 200) * 5 + Math.floor(x / 200) === plot;
  fences(m, d, x0, y0, at);
  return { ...m.done(), signs: d.signs.filter((s) => s[10] === plot).map((s) => [s[0], s[1], s[3], -s[2], s[4], -s[5], ...s.slice(6, 10)]) };
}
