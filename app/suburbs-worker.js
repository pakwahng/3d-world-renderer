// Turns one square of map data into triangles, away from the main thread so movement stays smooth.
// Inside a square everything is measured from its south-west corner: x east, y up, z south (so z runs 0 to -1000).
importScripts('./houses.js');
let land = null, look = null;
const kept = new Map();                                                // squares with detailed houses, while they are near

async function unzip(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes.buffer;
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
const TYPES = { u1: Uint8Array, i1: Int8Array, u2: Uint16Array, i2: Int16Array, u4: Uint32Array, i4: Int32Array, f4: Float32Array };
function open(buf) {
  const size = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size))), out = { names: head.names, homes: head.homes, blocks: head.blocks, signs: head.signs, always: head.always };
  for (const [k, [type, at, n]] of Object.entries(head.a)) out[k] = new TYPES[type](buf, 4 + size + at, n);
  return out;
}
// Pairs stored as steps from the one before, 5 cm apart.
function walk(q) {
  const n = q.length / 2, out = new Float32Array(q.length);
  let x = 0, y = 0;
  for (let k = 0; k < n; k++) { x = (x + q[k]) << 16 >> 16; y = (y + q[n + k]) << 16 >> 16; out[k * 2] = x / 20; out[k * 2 + 1] = y / 20; }
  return out;
}

class Numbers {
  constructor(Type, size = 4096) { this.a = new Type(size); this.n = 0; }
  room(k) { if (this.n + k > this.a.length) { const b = new this.a.constructor(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } }
  push(...v) { this.room(v.length); for (const x of v) this.a[this.n++] = x; }
  done() { return this.a.slice(0, this.n); }
}

const S = 25;
function height(X, Y) {
  const { n, half, z } = land, fx = Math.min(Math.max((X + half) / S, 0), n - 1.001), fy = Math.min(Math.max((Y + half) / S, 0), n - 1.001), c = Math.floor(fx), r = Math.floor(fy), u = fx - c, v = fy - r, i = r * n + c;
  // the same two triangles per square that the ground is drawn with
  return u + v < 1 ? z[i] + (z[i + 1] - z[i]) * u + (z[i + n] - z[i]) * v : z[i + n + 1] + (z[i + n] - z[i + n + 1]) * (1 - u) + (z[i + 1] - z[i + n + 1]) * (1 - v);
}

// Everything stands on the height map as it is now, not as it was when the squares were made, so the ground can be
// reshaped without making 1,300 squares again. Buildings sit level: at the ground in the middle, or up to 1.5 m
// higher where the slope would bury the uphill side.
function stand(X, Y, corners) {
  const z = height(X, Y); let most = z, least = z;
  for (let k = 0; k < corners.length; k += 2) { const h = height(corners[k], corners[k + 1]); most = Math.max(most, h); least = Math.min(least, h); }
  return [Math.min(Math.max(z, most - 0.5), z + 1.5), least];
}
function settle(d, [ci, cj], level) {
  const x0 = ci * 1000, y0 = cj * 1000, cm = (v) => Math.round(v * 20);
  if (d.tk) { const n = d.tk.length; d.tz = Int16Array.from(d.tk, (_, k) => cm(height(x0 + d.tv[k] / 50, y0 + d.tv[n + k] / 50))); }
  if (d.dk) { const z = look.decks[`${ci}_${cj}`]; if (z && z.length * 2 === d.dv.length) d.dz = z; }
  if (d.ma) {
    const n = d.ma.length; d.mz = new Int16Array(n); d.ml = new Int16Array(n);
    for (let k = 0; k < n; k++) {
      const x = x0 + d.mv[k] / 20, y = y0 + d.mv[n + k] / 20, a = d.ma[k] / 255 * Math.PI, c = Math.cos(a), s = Math.sin(a), w = d.ms[k] / 20, h = d.ms[n + k] / 20;
      const [z, low] = stand(x, y, [[w, h], [w, -h], [-w, h], [-w, -h]].flatMap(([u, v]) => [x + u * c - v * s, y + u * s + v * c])); d.mz[k] = cm(z); d.ml[k] = cm(low);
    }
  }
  if (!d.bn) return d;
  const v = d.v = walk(d.bv), N = d.bn.length, was = d.bz || new Int16Array(N), z = new Int16Array(N), low = new Int16Array(N);
  for (let b = 0, at = 0; b < N;) {
    // a building with a courtyard is stored in pieces, one after another, that share one floor
    let e = b, to = at; const same = (q) => was[q] === was[b] && d.bh[q] === d.bh[b] && (level === 'far' || (d.bw[q] === d.bw[b] && d.bf[q] === d.bf[b] && d.bs[q] === d.bs[b] && (!d.fd || d.fd[q] === d.fd[b])));
    const from = at; to += d.bn[e++]; while (e < N && same(e) && beside(v, to, at, d.bn[b])) to += d.bn[e++];
    const spots = []; let x = 0, y = 0;
    for (let k = from; k < to; k++) { const X = x0 + v[k * 2], Y = y0 + v[k * 2 + 1]; spots.push(X, Y); x += X; y += Y; }
    const [up, down] = stand(x / (to - from), y / (to - from), spots);
    for (let q = b; q < e; q++) { z[q] = cm(up); low[q] = cm(down); }
    b = e; at = to;
  }
  if (d.signs) for (const s of d.signs) {                              // signs hang on the wall they are nearest to
    let best = 1e9, move = 0;
    for (let b = 0, at = 0; b < N; at += d.bn[b++]) { if (d.fd && d.fd[b] !== s[10]) continue; for (let k = 0; k < d.bn[b]; k++) { const p = at + k, q = at + (k + 1) % d.bn[b], gap = apart(s[1], s[2], v[p * 2], v[p * 2 + 1], v[q * 2], v[q * 2 + 1]); if (gap < best) { best = gap; move = (z[b] - was[b]) / 20; } } }
    s[3] += move;
  }
  d.bz = z; d.bl = low;
  return d;
}
const apart = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(ax + dx * t - x, ay + dy * t - y); };
// Whether a piece starting at one corner shares a corner with the piece before it.
const beside = (v, at, from, n) => { for (let k = from; k < from + n; k++) if (Math.hypot(v[k * 2] - v[at * 2], v[k * 2 + 1] - v[at * 2 + 1]) < 60) return true; return false; };

const post = (X, Y) => land.z[Math.round((Y + land.half) / S) * land.n + Math.round((X + land.half) / S)];

const inHole = (X, Y) => { const [a, b, c, d] = look.hole; return X > a && X < c && Y > b && Y < d && !look.gaps.some((g) => X > g[0] && X < g[2] && Y > g[1] && Y < g[3]); };

function terrain([ci, cj], coarse) {
  const x0 = ci * 1000, y0 = cj * 1000, [hx0, hy0, hx1, hy1] = look.hole, beside = x0 <= hx1 && x0 + 1000 >= hx0 && y0 <= hy1 && y0 + 1000 >= hy0;
  const step = coarse && !beside ? 50 : S, n = 1000 / step, m = n + 1, pos = new Numbers(Float32Array), nor = new Numbers(Float32Array), uv = new Numbers(Float32Array), index = new Numbers(Uint32Array);
  const put = (x, y, drop) => {
    const X = x0 + x, Y = y0 + y, dx = (height(X + step, Y) - height(X - step, Y)) / (2 * step), dy = (height(X, Y + step) - height(X, Y - step)) / (2 * step), l = Math.hypot(dx, dy, 1);
    pos.push(x, post(X, Y) - drop, -y); nor.push(-dx / l, 1 / l, dy / l); uv.push(x / 1000, y / 1000);
    return pos.n / 3 - 1;
  };
  for (let r = 0; r < m; r++) for (let c = 0; c < m; c++) put(c * step, r * step, 0);
  const open = (r, c) => r >= 0 && c >= 0 && r < n && c < n && !inHole(x0 + (c + 0.5) * step, y0 + (r + 0.5) * step);
  const skirt = (x1, y1, x2, y2, a, b) => { const p = put(x1, y1, 6), q = put(x2, y2, 6); index.push(a, p, q, a, q, b); };
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (!open(r, c)) continue;
    const k = r * m + c, x = c * step, y = r * step;
    index.push(k, k + 1, k + m, k + 1, k + m + 1, k + m);
    // edges hang down a little, so neighbours at another level of detail leave no gap
    if (!open(r - 1, c)) skirt(x, y, x + step, y, k, k + 1);
    if (!open(r + 1, c)) skirt(x + step, y + step, x, y + step, k + m + 1, k + m);
    if (!open(r, c - 1)) skirt(x, y + step, x, y, k + m, k);
    if (!open(r, c + 1)) skirt(x + step, y, x + step, y + step, k + 1, k + m + 1);
  }
  return { pos: pos.done(), nor: nor.done(), uv: uv.done(), index: index.done() };
}

const LAP = 0.3;                                                       // squares overlap this much, so no line shows between them

// Lays flat shapes over the ground: each triangle is cut along the ground's own triangles, so it never sinks in.
class Drape {
  constructor([ci, cj]) { this.x0 = ci * 1000; this.y0 = cj * 1000; this.pos = new Numbers(Float32Array, 1 << 16); this.kind = new Numbers(Uint8Array, 1 << 14); this.index = new Numbers(Uint32Array, 1 << 16); }

  static cut(p, a, b, c) { // keep where a x + b y >= c
    const out = [];
    for (let k = 0, n = p.length; k < n; k += 2) {
      const x = p[k], y = p[k + 1], j = (k + 2) % n, u = p[j], v = p[j + 1], d = a * x + b * y - c, e = a * u + b * v - c;
      if (d >= 0) out.push(x, y);
      if ((d > 0 && e < 0) || (d < 0 && e > 0)) { const t = d / (d - e); out.push(x + (u - x) * t, y + (v - y) * t); }
    }
    return out;
  }

  add(p, kind) {
    let l = 1e9, r = -1e9, b = 1e9, t = -1e9, area = 0;
    for (let k = 0; k < p.length; k += 2) { l = Math.min(l, p[k]); r = Math.max(r, p[k]); b = Math.min(b, p[k + 1]); t = Math.max(t, p[k + 1]); const j = (k + 2) % p.length; area += p[k] * p[j + 1] - p[j] * p[k + 1]; }
    if (area < 0) { const q = []; for (let k = p.length - 2; k >= 0; k -= 2) q.push(p[k], p[k + 1]); p = q; }
    const { cut } = Drape;
    for (let j = Math.max(0, Math.floor(b / S)); j <= Math.min(39, Math.floor((t - 1e-6) / S)); j++) {
      const row = cut(cut(p, 0, 1, j * S - (j ? 0 : LAP)), 0, -1, -(j + 1) * S - (j < 39 ? 0 : LAP));
      if (row.length < 6) continue;
      for (let i = Math.max(0, Math.floor(l / S)); i <= Math.min(39, Math.floor((r - 1e-6) / S)); i++) {
        if (inHole(this.x0 + (i + 0.5) * S, this.y0 + (j + 0.5) * S)) continue;
        const q = cut(cut(row, 1, 0, i * S - (i ? 0 : LAP)), -1, 0, -(i + 1) * S - (i < 39 ? 0 : LAP));
        if (q.length < 6) continue;
        const d = (i + j + 1) * S;
        this.fan(cut(q, -1, -1, -d), kind); this.fan(cut(q, 1, 1, d), kind);
      }
    }
  }

  fan(q, kind) {
    if (q.length < 6) return;
    const k = this.pos.n / 3, n = q.length / 2;
    for (let a = 0; a < q.length; a += 2) { this.pos.push(q[a], height(this.x0 + q[a], this.y0 + q[a + 1]) + 0.02, -q[a + 1]); this.kind.push(kind); }
    for (let a = 2; a < n; a++) this.index.push(k, k + a - 1, k + a);
  }

  // A ribbon between two offsets from a line, with mitred corners.
  ribbon(line, from, to, kind, round) {
    const n = line.length / 2, side = [];
    for (let k = 0; k < n; k++) {
      const a = Math.max(k - 1, 0), b = Math.min(k + 1, n - 1), u = [line[k * 2] - line[a * 2], line[k * 2 + 1] - line[a * 2 + 1]], v = [line[b * 2] - line[k * 2], line[b * 2 + 1] - line[k * 2 + 1]];
      const lu = Math.hypot(...u) || 1, lv = Math.hypot(...v) || 1, p = k ? [-u[1] / lu, u[0] / lu] : [-v[1] / lv, v[0] / lv], q = k < n - 1 ? [-v[1] / lv, v[0] / lv] : p;
      const mx = p[0] + q[0], my = p[1] + q[1], s = 2 / Math.max(mx * mx + my * my, 0.8);
      side.push([mx * s, my * s]);
    }
    for (let k = 0; k + 1 < n; k++) {
      const [ax, ay, bx, by] = line.slice(k * 2, k * 2 + 4), [p, q] = [side[k], side[k + 1]];
      this.add([ax + p[0] * from, ay + p[1] * from, bx + q[0] * from, by + q[1] * from, bx + q[0] * to, by + q[1] * to, ax + p[0] * to, ay + p[1] * to], kind);
    }
    if (round) for (const k of [0, n - 1]) { const c = []; for (let a = 0; a < 10; a++) c.push(line[k * 2] + Math.cos(a * Math.PI / 5) * to, line[k * 2 + 1] + Math.sin(a * Math.PI / 5) * to); this.add(c, kind); }
  }

  done() { return { pos: this.pos.done(), kind: this.kind.done(), index: this.index.done() }; }
}

// kinds of line: 0 motorway to 8 service, 9 pedestrian, 10 track to 15 other paths, 16 rail, 17 tram
function streets(d, cell) {
  const g = new Drape(cell);
  if (d.gyi) for (let k = 0; k < d.gyi.length; k += 3) g.add([0, 1, 2].flatMap((c) => [d.gyv[d.gyi[k + c] * 2] / 20, d.gyv[d.gyi[k + c] * 2 + 1] / 20]), 1);
  if (d.gk) { const v = walk(d.gv); for (let k = 0; k < d.gk.length; k++) { const p = []; for (let c = 0; c < 3; c++) p.push(v[d.gi[k * 3 + c] * 2], v[d.gi[k * 3 + c] * 2 + 1]); g.add(p, d.gk[k]); } }
  const roads = [];
  if (d.rk) { const v = walk(d.rv); let at = 0; for (let k = 0; k < d.rk.length; k++) { roads.push({ k: d.rk[k] & 31, w: d.rw[k] / 20, name: d.names[d.rn[k]], line: v.slice(at, at + d.rc[k] * 2) }); at += d.rc[k] * 2; } }
  const each = (pick, fn) => { for (const r of roads) if (pick(r.k)) fn(r); };
  each((k) => k === 16, (r) => g.ribbon(r.line, -r.w, r.w, 6));
  each((k) => k > 9 && k < 16, (r) => g.ribbon(r.line, -r.w, r.w, 8, true));
  each((k) => k > 1 && k < 8, (r) => g.ribbon(r.line, -r.w - 3.2, r.w + 3.2, 8, true));
  each((k) => k > 1 && k < 7, (r) => g.ribbon(r.line, -r.w - 1.7, r.w + 1.7, 7, true));
  if (d.yv) for (let k = 0; k < d.yv.length; k += 8) g.add(Array.from(d.yv.subarray(k, k + 8), (c) => c / 20), 5);   // driveways cross the footpath and the nature strip
  each((k) => k === 9, (r) => g.ribbon(r.line, -r.w, r.w, 5, true));
  each((k) => k > 1 && k < 7, (r) => g.ribbon(r.line, -r.w - 0.3, r.w + 0.3, 5, true));
  each((k) => k < 9, (r) => g.ribbon(r.line, -r.w, r.w, 9, true));
  if (d.lc) {
    const v = walk(d.lv); let at = 0;
    for (const n of d.lc) {
      for (let k = at; k < at + n - 1; k++) {
        const [ax, ay, bx, by] = v.slice(k * 2, k * 2 + 4), L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
        for (let s = 1; s + 3 < L; s += 9) g.ribbon([ax + ux * s, ay + uy * s, ax + ux * (s + 3), ay + uy * (s + 3)], -0.07, 0.07, 10);
      }
      at += n;
    }
  }
  each((k) => k > 15, (r) => { for (const s of [-0.75, 0.75]) g.ribbon(r.line, s - 0.05, s + 0.05, 11); });
  return { ground: g.done(), roads: roads.filter((r) => r.name && r.k < 10).map((r) => [r.name, r.k, Array.from(r.line), r.w]) };
}

function bridges(d, [ci, cj]) {
  if (!d.dk) return null;
  const pos = new Numbers(Float32Array), col = new Numbers(Uint8Array), list = [], n = d.dv.length / 2;
  const quad = (a, b, c, e, shade) => { for (const p of [a, b, c, a, c, e]) { pos.push(p[0], p[1], -p[2]); col.push(...shade); } };
  let at = 0;
  for (let k = 0; k < d.dk.length; k++) {
    const w = d.dw[k] / 20 + (d.dk[k] < 9 ? 0.6 : 0), top = d.dk[k] < 9 ? look.paint[9] : d.dk[k] === 16 ? look.paint[6] : look.paint[8], line = [], m = d.dc[k];
    for (let i = 0; i < m; i++) line.push([d.dv[at + i] / 20, d.dz[at + i] / 20, d.dv[n + at + i] / 20]);
    at += m;
    const side = line.map((p, i) => { const a = line[Math.max(i - 1, 0)], b = line[Math.min(i + 1, m - 1)], x = b[0] - a[0], y = b[2] - a[2], l = Math.hypot(x, y) || 1; return [-y / l, x / l]; });
    const P = (i, s, up) => [line[i][0] + side[i][0] * s, line[i][1] + up, line[i][2] + side[i][1] * s], pale = [186, 184, 176], dim = [150, 148, 142], rail = d.dk[k] < 8 ? 0.9 : 1.1, thick = Math.min(1.3, 0.5 + w * 0.12);
    let since = 20;
    for (let i = 0; i + 1 < m; i++) {
      quad(P(i, -w, 0), P(i + 1, -w, 0), P(i + 1, w, 0), P(i, w, 0), top);
      const gap = line[i][1] - height(ci * 1000 + line[i][0], cj * 1000 + line[i][2]);
      quad(P(i, -w, -thick), P(i, w, -thick), P(i + 1, w, -thick), P(i + 1, -w, -thick), dim);
      for (const s of [-w, w]) { quad(P(i, s, -thick), P(i + 1, s, -thick), P(i + 1, s, rail), P(i, s, rail), pale); quad(P(i, s * 0.965, 0), P(i, s * 0.965, rail), P(i + 1, s * 0.965, rail), P(i + 1, s * 0.965, 0), pale); quad(P(i, s, rail), P(i + 1, s, rail), P(i + 1, s * 0.965, rail), P(i, s * 0.965, rail), pale); }
      since += Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][2] - line[i][2]);
      if (gap > 4.5 && since > 34) {
        since = 0;
        const [x, y, z] = line[i], b = Math.min(w * 0.55, 3), foot = y - gap - 2, c = [[-b, -0.7], [b, -0.7], [b, 0.7], [-b, 0.7]].map(([s, t]) => [x + side[i][0] * s + side[i][1] * t, z + side[i][1] * s - side[i][0] * t]);
        c.forEach((p, q) => { const e = c[(q + 1) % 4]; quad([p[0], foot, p[1]], [e[0], foot, e[1]], [e[0], y - thick, e[1]], [p[0], y - thick, p[1]], dim); });
      }
    }
    list.push({ k: d.dk[k], w, name: d.names[d.dn[k]], line });
  }
  return { pos: pos.done(), col: col.done(), list };
}

const PITCH = 0.42;
function houses(d, plot = 0) {
  if (!d.bn) return null;
  const only = (b) => !d.fd || d.fd[b] === plot;
  let sides = 0;
  for (let b = 0; b < d.bn.length; b++) if (only(b)) sides += d.bn[b];
  if (!sides) return null;
  const N = d.bn.length, v = d.v ||= walk(d.bv), Q = sides, ends = new Float32Array(Q * 4), span = new Float32Array(Q * 3), paint = new Uint8Array(Q * 4), tint = new Uint8Array(Q * 4), about = new Float32Array(Q * 2);
  const pos = new Numbers(Float32Array, 1 << 16), col = new Numbers(Uint8Array, 1 << 16), hp = d.hp ? walk(d.hp) : [], hn = d.hs ? d.hs.length / 2 : 0;
  let at = 0, tri = 0, hip = 0, to = 0;
  for (let b = 0; b < N; b++) {
    if (!only(b)) { at += d.bn[b]; tri += d.bt[b] * 3; hip += d.br[b]; continue; }
    const n = d.bn[b], z = d.bz[b] / 20, low = d.bl[b] / 20 - 1, h = d.bh[b] / 20, s = d.bs[b], wall = look.walls[d.bw[b]], tile = look.roofs[d.bf[b]], rects = d.br[b];
    let most = 0;
    for (let r = hip; r < hip + rects; r++) most = Math.max(most, d.hs[hn + r] / 20);
    const slope = most ? Math.min(PITCH, 2.8 / most, h * 0.42 / most) : 0, eave = z + h - most * slope;
    for (let k = 0; k < n; k++) {
      const p = at + k, e = at + (k + 1) % n, q = to + k;
      ends.set([v[p * 2], v[p * 2 + 1], v[e * 2], v[e * 2 + 1]], q * 4); span.set([low, eave, z], q * 3);
      paint.set([...wall, s & 7], q * 4); tint.set([70, 80, 88, s & 8 ? 255 : 0], q * 4); about.set([(b * 37) % 977, h], q * 2);
    }
    for (let t = 0; t < d.bt[b] * 3; t++) { const q = at + d.bi[tri + t]; pos.push(v[q * 2], eave, -v[q * 2 + 1]); col.push(...tile); }
    const gable = (s & 16) !== 0;
    for (let r = hip; r < hip + rects; r++) {
      const a = d.ha[r] / 65535 * Math.PI, c = Math.cos(a), i = Math.sin(a), over = gable ? 0.05 : 0.3, L = d.hs[r] / 20 + over, W = d.hs[hn + r] / 20 + over, up = eave + (W - over) * slope, dn = eave - over * slope + 0.03, R = gable ? L : Math.max(L - W, 0.01), x = hp[r * 2], y = hp[r * 2 + 1];
      const P = (u, w, h) => [x + u * c - w * i, h, -(y + u * i + w * c)], A = P(-L, -W, dn), B = P(L, -W, dn), C = P(L, W, dn), D = P(-L, W, dn), E = P(-R, 0, up), F = P(R, 0, up), end = gable ? wall : tile;
      for (const [tone, ...ps] of [[tile, A, B, F, A, F, E], [tile, C, D, E, C, E, F], [end, B, C, F], [end, D, A, E]]) for (const p of ps) { pos.push(...p); col.push(...tone); }
    }
    at += n; to += n; tri += d.bt[b] * 3; hip += rects;
  }
  return { ends, span, paint, tint, about, roof: pos.done(), tiles: col.done() };
}

const LEAF = [[111, 143, 63], [138, 154, 102], [76, 111, 58]];
function trees(d) {
  if (!d.tk) return null;
  const n = d.tk.length, crown = new Float32Array(n * 16), stem = new Float32Array(n * 16), tone = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const x = d.tv[k] / 50, y = d.tv[n + k] / 50, z = d.tz[k] / 20, h = d.th[k] / 8, r = d.tr[k] / 20, a = (k * 2.39996) % 6.283, c = Math.cos(a), s = Math.sin(a), up = h * 0.38, t = Math.min(0.16 + h * 0.012, 0.4);
    crown.set([c * r, 0, -s * r, 0, 0, up, 0, 0, s * r, 0, c * r, 0, x, z + h - up, -y, 1], k * 16);
    stem.set([t, 0, 0, 0, 0, h * 0.4, 0, 0, 0, 0, t, 0, x, z - 0.1, -y, 1], k * 16);
    const f = 0.88 + ((k * 7919) % 97) / 97 * 0.24, q = LEAF[d.tk[k] % 3];
    for (let i = 0; i < 3; i++) tone[k * 3 + i] = (q[i] / 255) ** 2.2 * f;
  }
  return { crown, stem, tone };
}

function boxes(d) {
  if (!d.ma) return null;
  const n = d.ma.length, spot = new Float32Array(n * 4), size = new Float32Array(n * 3), foot = new Float32Array(n), wall = new Uint8Array(n * 3), roof = new Uint8Array(n * 3);
  for (let k = 0; k < n; k++) {
    spot.set([d.mv[k] / 20, d.mv[n + k] / 20, d.mz[k] / 20, d.mh[k] / 10], k * 4); foot[k] = d.ml[k] / 20 - 1; size.set([d.ms[k] / 20, d.ms[n + k] / 20, d.ma[k] / 255 * Math.PI], k * 3);
    wall.set(look.walls[d.mw[k]], k * 3); roof.set(look.roofs[d.mf[k]], k * 3);
  }
  return { spot, size, foot, wall, roof };
}

// Whole street blocks as single shapes.
function blocks(d, [ci, cj]) {
  if (!d.bn) return null;
  const v = d.v, pos = new Numbers(Float32Array, 1 << 15), col = new Numbers(Uint8Array, 1 << 15);
  let at = 0, tri = 0;
  for (let b = 0; b < d.bn.length; b++) {
    const n = d.bn[b], low = d.bl[b] / 20 - 3, h = d.bh[b] / 20, flat = d.bz[b] / 20 + h, houses = h < 10.5, N = d.bn.length, wall = [0, 1, 2].map((i) => d.cw[i * N + b] * 0.88), tile = [0, 1, 2].map((i) => d.cf[i * N + b] * 0.75 + look.lot[i] * 0.22);
    // roofs of low houses step down a hill together; anything taller is level
    const up = (p) => houses ? height(ci * 1000 + v[p * 2], cj * 1000 + v[p * 2 + 1]) + h : flat;
    for (let k = 0; k < n; k++) {
      const p = at + k, q = at + (k + 1) % n, A = [v[p * 2], -v[p * 2 + 1]], B = [v[q * 2], -v[q * 2 + 1]];
      const a = up(p), c = up(q);
      pos.push(A[0], low, A[1], B[0], low, B[1], B[0], c, B[1], A[0], low, A[1], B[0], c, B[1], A[0], a, A[1]);
      for (let c = 0; c < 6; c++) col.push(...wall);
    }
    for (let t = 0; t < d.bt[b] * 3; t++) { const q = at + d.bi[tri + t]; pos.push(v[q * 2], up(q), -v[q * 2 + 1]); col.push(...tile); }
    at += n; tri += d.bt[b] * 3;
  }
  return { pos: pos.done(), col: col.done() };
}

const JOBS = {
  near(d, cell) {
    settle(d, cell);
    const s = streets(d, cell); let plots = null;
    if (d.fd) { kept.set(cell.join(), d); plots = [...new Set(d.fd)].filter((k) => k).map((k) => ({ k, always: d.always.includes(k), houses: houses(d, k) })); }
    return { plots, terrain: terrain(cell), ground: s.ground, roads: s.roads, bridges: bridges(d, cell), houses: houses(d), trees: trees(d), solid: d.no.slice() };
  },
  mid(d, cell) { settle(d, cell); return { terrain: terrain(cell), boxes: boxes(d), trees: trees(d) }; },
  // One set of numbers for 4 km of country, with a note of which part belongs to which square.
  far(d, cells) {
    const grow = (list, Type) => { const out = new Type(list.reduce((n, a) => n + a.length, 0)); let at = 0; for (const a of list) { out.set(a, at); at += a.length; } return out; };
    const land = { pos: [], nor: [], uv: [], index: [] }, built = { pos: [], col: [] }, parts = [];
    let points = 0, corners = 0, tris = 0;
    for (const cell of cells) {
      const own = {}, tag = `${cell[0]}_${cell[1]}_`, [a, b] = [((cell[0] % 4) + 4) % 4, ((cell[1] % 4) + 4) % 4];
      for (const k in d) if (k.startsWith(tag)) own[k.slice(tag.length)] = d[k];
      const t = terrain(cell, true), s = blocks(settle(own, cell, 'far'), cell), move = (p) => { for (let k = 0; k < p.length; k += 3) { p[k] += a * 1000; p[k + 2] -= b * 1000; } return p; };
      for (let k = 0; k < t.uv.length; k += 2) { t.uv[k] = (t.uv[k] + a) / 4; t.uv[k + 1] = (t.uv[k + 1] + b) / 4; }
      parts.push({ land: [corners, t.index.length], built: s ? [tris, s.pos.length / 3] : null });
      land.pos.push(move(t.pos)); land.nor.push(t.nor); land.uv.push(t.uv); land.index.push(t.index.map((k) => k + points)); points += t.pos.length / 3; corners += t.index.length;
      if (s) { built.pos.push(move(s.pos)); built.col.push(s.col); tris += s.pos.length / 3; }
    }
    return { parts, land: { pos: grow(land.pos, Float32Array), nor: grow(land.nor, Float32Array), uv: grow(land.uv, Float32Array), index: grow(land.index, Uint32Array) }, built: tris ? { pos: grow(built.pos, Float32Array), col: grow(built.col, Uint8Array) } : null };
  },
};

onmessage = async ({ data }) => {
  if (data.drop) { kept.delete(data.drop.join()); return; }
  if (data.land) { ({ land, look } = data); return; }
  const { id, level, url, cell, plot } = data;
  try {
    const out = level === 'fine' ? fine(kept.get(cell.join()), cell, plot, look) : JOBS[level](open(await unzip(url)), cell), move = new Set();
    (function find(o) { if (ArrayBuffer.isView(o)) move.add(o.buffer); else if (o && typeof o === 'object') Object.values(o).forEach(find); })(out);
    postMessage({ id, out }, [...move]);
  } catch (e) { postMessage({ id, error: String(e) }); }
};
