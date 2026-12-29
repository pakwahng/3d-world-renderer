// Builds street fronts out of plain solids: piers, floors, arches, cornices and panes of glass.
import * as THREE from 'three';

const linear = new Map();
export function rgb(hex) {
  if (!linear.has(hex)) { const c = new THREE.Color(hex); linear.set(hex, [c.r, c.g, c.b]); }
  return linear.get(hex);
}
export const shade = (hex, k) => { const s = new THREE.Color(hex).multiplyScalar(k); return `#${s.getHexString()}`; };

// Collects triangles for one material.
export class Solid {
  constructor(extra = {}) { this.pos = []; this.nor = []; this.col = []; this.index = []; this.extra = extra; this.data = Object.fromEntries(Object.keys(extra).map((k) => [k, []])); }

  // Corners go round anticlockwise as seen from outside.
  face(points, colour, normal, more) {
    const k = this.pos.length / 3;
    if (!normal) {
      const [a, b, c] = points, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      normal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const l = Math.hypot(...normal) || 1;
      normal = normal.map((n) => n / l);
    }
    points.forEach((p, n) => {
      this.pos.push(p[0], p[1], p[2]);
      const m = Array.isArray(normal[0]) ? normal[n] : normal;
      this.nor.push(m[0], m[1], m[2]);
      this.col.push(colour[0], colour[1], colour[2]);
      for (const name in this.extra) this.data[name].push(...more[name][n]);
    });
    for (let n = 2; n < points.length; n++) this.index.push(k, k + n - 1, k + n);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    for (const name in this.extra) g.setAttribute(name, new THREE.Float32BufferAttribute(this.data[name], this.extra[name]));
    g.setIndex(this.index);
    return g;
  }

  get empty() { return !this.index.length; }
}
export const GLASS = { cell: 2, pane: 2, look: 3 };

// A drawing board standing up along a wall: x runs left to right, y is height, z comes out to the street.
export class Board {
  constructor(solid, glass, origin, along, out) { Object.assign(this, { solid, glass, o: origin, t: along, n: out }); }

  at(x, y, z) { return [this.o[0] + this.t[0] * x + this.n[0] * z, y, this.o[1] + this.t[1] * x + this.n[1] * z]; }
  dir(x, y, z) { return [this.t[0] * x + this.n[0] * z, y, this.t[1] * x + this.n[1] * z]; }

  box(x0, x1, y0, y1, z0, z1, colour) {
    if (x1 - x0 < 0.01 || y1 - y0 < 0.01) return;
    const c = typeof colour === 'string' ? rgb(colour) : colour, P = (x, y, z) => this.at(x, y, z), s = this.solid;
    s.face([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], c, this.dir(0, 0, 1));
    s.face([P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0)], c, [0, 1, 0]);
    s.face([P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], c, [0, -1, 0]);
    s.face([P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)], c, this.dir(-1, 0, 0));
    s.face([P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1)], c, this.dir(1, 0, 0));
  }

  // look: kind (0 window, 1 glass wall, 2 shopfront, 3 clock), seed, how light the frame is
  pane(x0, x1, y0, y1, z, colour, nx = 1, ny = 1, look = [0, 0, 0.8]) {
    const c = typeof colour === 'string' ? rgb(colour) : colour, size = [(x1 - x0) / nx, (y1 - y0) / ny];
    this.glass.face([this.at(x0, y0, z), this.at(x1, y0, z), this.at(x1, y1, z), this.at(x0, y1, z)], c, this.dir(0, 0, 1),
      { cell: [[0, 0], [nx, 0], [nx, ny], [0, ny]], pane: [size, size, size, size], look: [look, look, look, look] });
  }

  // A flat shape given as [x, y] points, with a front at z1 and sides back to z0.
  slab(points, z0, z1, colour, sides = true) {
    const c = typeof colour === 'string' ? rgb(colour) : colour;
    const shape = points.map(([x, y]) => new THREE.Vector2(x, y));
    if (THREE.ShapeUtils.area(shape) < 0) { shape.reverse(); points = [...points].reverse(); }
    for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(shape, [])) this.solid.face([a, b, d].map((k) => this.at(points[k][0], points[k][1], z1)), c, this.dir(0, 0, 1));
    if (sides) points.forEach((p, k) => {
      const q = points[(k + 1) % points.length];
      this.solid.face([this.at(p[0], p[1], z1), this.at(p[0], p[1], z0), this.at(q[0], q[1], z0), this.at(q[0], q[1], z1)], c);
    });
  }

  // Fills the corners over an arched window, so the square pane behind reads as an arch.
  archTop(x0, x1, ys, y1, z0, z1, colour, kind) {
    const c = typeof colour === 'string' ? rgb(colour) : colour, w = x1 - x0, xm = (x0 + x1) / 2, curve = [], N = kind === 'p' ? 5 : 8;
    for (let n = 0; n <= N; n++) {
      const t = n / N;
      if (kind === 'p') { const a = t < 0.5 ? t * 2 : 2 - t * 2; curve.push([x0 + w * t, ys + (y1 - ys) * Math.sin(a * 1.5708) ** 0.85]); }
      else { const a = Math.PI * (1 - t); curve.push([xm + Math.cos(a) * w / 2, ys + Math.sin(a) * (y1 - ys)]); }
    }
    for (let n = 0; n < N; n++) {
      const [ax, ay] = curve[n], [bx, by] = curve[n + 1];
      this.solid.face([this.at(ax, ay, z1), this.at(bx, by, z1), this.at(bx, y1, z1), this.at(ax, y1, z1)], c, this.dir(0, 0, 1));
      this.solid.face([this.at(ax, ay, z0), this.at(bx, by, z0), this.at(bx, by, z1), this.at(ax, ay, z1)], c);
    }
    return curve;
  }

  ring(curve, width, z0, z1, colour) {
    const c = rgb(colour), outer = curve.map((p, n) => {
      const a = curve[Math.max(0, n - 1)], b = curve[Math.min(curve.length - 1, n + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      return [p[0] - dy / l * width, p[1] + dx / l * width];
    });
    for (let n = 0; n < curve.length - 1; n++) {
      const a = curve[n], b = curve[n + 1], p = outer[n], q = outer[n + 1];
      this.solid.face([this.at(...a, z1), this.at(...b, z1), this.at(...q, z1), this.at(...p, z1)], c, this.dir(0, 0, 1));
      this.solid.face([this.at(...p, z1), this.at(...q, z1), this.at(...q, z0), this.at(...p, z0)], c);
    }
  }

  // Something round: a list of [radius, height] going up, centred at x, z.
  turned(x, z, profile, colour, sides = 12, round = Math.PI * 2, from = 0) {
    const c = typeof colour === 'string' ? rgb(colour) : colour;
    for (let k = 0; k < profile.length - 1; k++) {
      const [r0, y0] = profile[k], [r1, y1] = profile[k + 1], slope = Math.atan2(r0 - r1, y1 - y0), cs = Math.cos(slope), sn = Math.sin(slope);
      if (Math.abs(r0 - r1) + Math.abs(y1 - y0) < 1e-4) continue;
      for (let n = 0; n < sides; n++) {
        const a = from + round * n / sides, b = from + round * (n + 1) / sides;
        const p = (r, y, t) => this.at(x + Math.sin(t) * r, y, z + Math.cos(t) * r);
        const flat = sides <= 8, m = (a + b) / 2, nn = (t) => this.dir(Math.sin(t) * cs, sn, Math.cos(t) * cs);
        const normals = flat ? nn(m) : [nn(a), nn(b), nn(b), nn(a)];
        if (r1 < 1e-3) this.solid.face([p(r0, y0, a), p(r0, y0, b), p(0, y1, m)], c, flat ? normals : [nn(a), nn(b), nn(m)]);
        else this.solid.face([p(r0, y0, a), p(r0, y0, b), p(r1, y1, b), p(r1, y1, a)], c, normals);
      }
    }
  }
}

const D = 0.32; // how far masonry stands proud of the glass
let seed = 1;
const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// Windows between piers and floors, all of one storey pattern.
function windows(b, W, y0, y1, o, wall) {
  const { n, r = 1, ww = 0.5, wh = 0.6, t = 'r', g = 1, pil = 0, sub = 1 } = o, c = o.c || wall, bay = W / n, h = (y1 - y0) / r;
  const tint = o.tint || '#39444c', w = bay * ww, tall = h * wh, foot = (h - tall) * 0.45, skip = new Set(o.skip || []);
  for (let k = 0; k <= n; k++) {
    const a = k === 0 ? 0 : bay * k - (bay - w) / 2, e = k === n ? W : bay * k + (bay - w) / 2;
    b.box(a, e, y0, y1, 0, D, o.pc && k > 0 && k < n ? o.pc : c);
    if (pil) { const m = k === 0 ? (bay - w) / 4 : k === n ? W - (bay - w) / 4 : bay * k, half = Math.min((bay - w) * 0.36, 0.7) * (k === 0 || k === n ? 0.6 : 1); b.box(m - half, m + half, y0, y1, D, D + pil * 0.6, o.ac || o.pc || c); }
  }
  for (let j = 0; j <= r; j++) {
    const a = j === 0 ? y0 : y0 + h * j - (h - tall - foot), e = j === r ? y1 : y0 + h * j + foot;
    b.box(0, W, a, e, 0, D - (o.sp ? 0.1 : 0.02), o.sp || c);
  }
  const lights = Math.max(1, g), rows = sub > 1 ? sub * 2 : tall > 1.9 ? 2 : 1;
  for (let j = 0; j < r; j++) for (let k = 0; k < n; k++) {
    if (skip.has(k)) { b.box(bay * k, bay * (k + 1), y0 + h * j, y0 + h * (j + 1), 0, D, c); continue; }
    const x0 = bay * k + (bay - w) / 2, x1 = x0 + w, yb = y0 + h * j + foot, yt = yb + tall;
    b.pane(x0, x1, yb, yt, 0.05, tint, lights, rows, [0, next(), o.frame ?? 0.75]);
    if (sub > 1) for (let s = 1; s < sub; s++) { const y = yb + tall * 0.9 * s / sub; b.box(x0, x1, y - 0.35, y + 0.35, 0, D * 0.55, o.sp || shade(c, 0.8)); }
    if (t !== 'r') {
      const rise = t === 'a' ? Math.min(w / 2, tall * 0.45) : t === 'p' ? Math.min(w * 0.9, tall * 0.45) : Math.min(w * 0.18, tall * 0.2);
      const curve = b.archTop(x0, x1, yt - rise, yt, 0, D - 0.02, o.sp && t !== 'p' ? o.sp : c, t);
      if (o.trim) b.ring(curve, Math.min(0.24, bay * 0.07), D - 0.05, D + 0.1, o.trim);
    } else if (o.trim) b.box(x0 - 0.12, x1 + 0.12, yt, yt + 0.24, D - 0.05, D + 0.12, o.trim);
    if (o.trim || t !== 'r' || o.sills || (n * r < 90 && wh < 0.8 && ww < 0.8)) b.box(x0 - 0.1, x1 + 0.1, yb - 0.16, yb, D - 0.05, D + 0.12, o.trim || shade(c, 1.12));
  }
}

function cornice(b, W, y0, y1, o, wall) {
  const c = o.c || wall, h = y1 - y0, d = o.d, N = h > 1.2 ? 4 : 3;
  for (let k = 0; k < N; k++) b.box(-d * k / N * 0.25, W + d * k / N * 0.25, y0 + h * k / N, y0 + h * (k + 1) / N, 0, D + d * (k + 1) / N, shade(c, k === N - 1 ? 1.1 : 1));
  if (o.dent) {
    const n = Math.max(3, Math.round(W / 1.1)), y = y0 + h * 0.5;
    for (let k = 0; k < n; k++) { const x = W * (k + 0.5) / n; b.box(x - 0.16, x + 0.16, y - 0.32, y, D, D + d * 0.72, shade(c, 1.05)); }
  }
}

function gable(b, W, y0, y1, o, wall) {
  const xm = W * o.at, w = Math.min(o.w, W) / 2, c = o.c || wall, pts = [];
  if (o.round) for (let n = 0; n <= 14; n++) { const a = Math.PI * n / 14; pts.push([xm + Math.cos(a) * w, y0 + Math.sin(a) * (y1 - y0)]); }
  else pts.push([xm + w, y0], [xm, y1], [xm - w, y0]);
  b.slab(pts, -0.35, D, c);
  if (!o.round) for (const s of [-1, 1]) {
    const len = Math.hypot(w, y1 - y0), ux = w / len, uy = (y1 - y0) / len, k = 0.32;
    b.slab([[xm, y1 + 0.18], [xm, y1 + 0.18 - k / ux * 0.9], [xm + s * (w + 0.2), y0 - 0.02], [xm + s * (w + 0.2), y0 + 0.3]], -0.4, D + 0.3, shade(c, 1.1));
  }
  if (w > 1.6 && y1 - y0 > 2.2) b.turned(xm, D - 0.02, [], c);
}

// Which bays belong to which shop. A shop takes about 11 metres of a front and has one way in; a lobby or a
// hall takes the whole front, with another way in every 40 metres or so.
export function tenants(W, n, hall) {
  const count = Math.min(n, Math.max(1, Math.round(hall ? W / 40 : W / 11))), list = [];
  for (let k = 0; k < count; k++) list.push([Math.round(n * k / count), Math.round(n * (k + 1) / count)]);
  return list;
}

function shops(b, W, y1, o, wall, ground) {
  const n = o.n || Math.max(1, Math.round(W / 5)), c = o.c || wall, bay = W / n, low = Math.min(...ground) - 0.6, half = Math.min(0.45, bay * 0.09);
  const g = (x) => { const t = Math.min(3.999, Math.max(0, x / W * 4)), k = Math.floor(t); return ground[k] + (ground[k + 1] - ground[k]) * (t - k); };
  const SIGNS = ['#20262b', '#e9e4d6', '#22344c', '#2b4a3c', '#6d2526', '#b48a3c', '#51555a', '#cfc8b6'], FRAME = '#2b3034';
  for (let k = 0; k <= n; k++) { const x = bay * k; b.box(Math.max(0, x - half), Math.min(W, x + half), low, y1, 0, D + 0.05, c); }
  for (const [from, to] of tenants(W, n, o.hall)) {
    // everything one shop shares: its lighting, its sign and the bay with the way in
    const r = next(), light = r < 0.5 ? '#8d7a5e' : '#7d8488', sign = o.sign || SIGNS[Math.floor(next() * SIGNS.length)], many = to - from;
    const way = o.hall || many > 2 ? from + (many >> 1) : from + Math.floor(next() * many), side = next();
    for (let k = from; k < to; k++) {
      const x0 = bay * k, x1 = x0 + bay, f = Math.min(g(x0), g(x1)), top = o.hall ? Math.max(f + 3, y1 - 0.9) : Math.min(f + 3.1, y1 - 0.8);
      const a = x0 + half, e = x1 - half, glass = (p, q, y) => { if (q - p > 0.15) b.pane(p, q, y, top, 0.06, light, Math.max(1, Math.round((q - p) / 2.6)), 1, [2, next(), 0.25]); };
      const plinth = (p, q) => b.box(p, q, f - 0.6, f + 0.5, 0, D * 0.8, shade(c, 0.75));
      if (k === way) {
        // glass doors in a dark frame, with a light over them
        const wide = Math.min(o.hall || bay > 4 ? 1.9 : 1.05, e - a - 0.1), mid = o.hall ? (a + e) / 2 : a + wide / 2 + (e - a - wide) * (side < 0.5 ? 0.12 : 0.88);
        const p = mid - wide / 2, q = mid + wide / 2, sill = g(mid) - 0.05, head = Math.min(sill + 2.3, top - 0.1);
        glass(a, p, f - 0.3); glass(q, e, f - 0.3); plinth(x0, p); plinth(q, x1);
        b.pane(p, q, sill, head, 0.05, light, wide > 1.5 ? 2 : 1, 1, [2, next(), 0.05]); b.pane(p, q, head, top, 0.05, light, 1, 1, [2, next(), 0.05]);
        b.box(p, q, f - 0.6, sill, 0, D * 0.8, '#8b8e90');
        for (const x of [p, q]) b.box(x - 0.05, x + 0.05, sill, top, 0, 0.16, FRAME);
        b.box(p, q, head - 0.05, head + 0.05, 0, 0.16, FRAME);
        for (const x of wide > 1.5 ? [mid - 0.12, mid + 0.12] : [q - 0.16]) b.box(x - 0.02, x + 0.02, sill + 0.8, sill + 1.4, 0.06, 0.12, '#c9ccce');
      } else { glass(a, e, f - 0.3); plinth(x0, x1); }
      if (!o.hall && y1 - top > 0.9) {
        b.box(x0, x1, top, Math.min(top + 0.85, y1), 0, D - 0.04, sign);
        if (y1 - top > 3.2) { b.box(x0, x1, top + 0.85, top + 1.3, 0, D - 0.02, c); b.pane(x0, x1, top + 1.3, y1 - 0.5, 0.05, '#4b565c', Math.max(2, Math.round(bay / 1.3)), 1, [0, next(), 0.5]); b.box(x0, x1, y1 - 0.5, y1, 0, D, c); }
        else b.box(x0, x1, top + 0.85, y1, 0, D - 0.02, c);
      } else b.box(x0, x1, top, y1, 0, D, c);
    }
  }
  b.box(0, W, y1 - 0.28, y1, 0, D + 0.22, shade(c, 1.1));
}

const DRAW = {
  w: windows,
  b(b, W, y0, y1, o, wall) { b.box(0, W, y0, y1, 0, o.d ?? D, o.c || wall); },
  co: cornice,
  strip(b, W, y0, y1, o, wall) {
    const h = (y1 - y0) / o.r, tall = h * o.wh, c = o.c || wall, n = o.n || Math.max(2, Math.round(W / 1.6));
    for (let k = 0; k < o.r; k++) {
      const y = y0 + h * k;
      b.box(0, W, y, y + h - tall, 0, o.d || D + 0.1, o.alt && k % 2 ? o.alt : c);
      b.pane(0, W, y + h - tall, y + h, 0.05, '#36424a', n, 1, [1, next(), 0.4]);
    }
    for (const x of [0, W - 0.3]) b.box(x, x + 0.3, y0, y1, 0, o.d || D + 0.1, c);
  },
  cw(b, W, y0, y1, o, wall) {
    const { n, r } = o, mc = o.mc || wall, h = (y1 - y0) / r;
    b.pane(0, W, y0, y1, 0.05, o.sp || '#34424c', n, r, [1, next(), 0.35]);
    for (let k = 0; k <= r; k++) b.box(0, W, Math.max(y0, y0 + h * k - 0.09), Math.min(y1, y0 + h * k + 0.09), 0, 0.16, mc);
    for (let k = 0; k <= n; k++) { const x = Math.min(W - 0.07, Math.max(0.07, W * k / n)), f = o.fin || 0.12; b.box(x - 0.07 - f * 0.25, x + 0.07 + f * 0.25, y0, y1, 0, 0.12 + f, o.accent && k % 5 === 2 ? o.accent : mc); }
  },
  // a harlequin skin of coloured panels
  dia(b, W, y0, y1, o) {
    const { n, r, cs } = o, w = W / n, h = (y1 - y0) / r;
    b.box(0, W, y0, y1, 0, 0.1, cs[1]);
    for (let i = 0; i <= n; i++) for (let j = 0; j <= r * 2; j++) {
      const x = i * w + (j % 2 ? w / 2 : 0), y = y0 + j * h / 2, c = cs[(i * 3 + j * 2 + (next() < 0.25 ? 1 : 0)) % cs.length];
      const X = (v) => Math.min(W, Math.max(0, v)), Y = (v) => Math.min(y1, Math.max(y0, v));
      if (x - w / 2 >= W) continue;
      const pts = [[X(x - w / 2), Y(y)], [X(x), Y(y - h / 2)], [X(x + w / 2), Y(y)], [X(x), Y(y + h / 2)]].filter((p, k, a) => { const q = a[(k + 3) % 4]; return Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > 0.01; });
      if (pts.length > 2) b.slab(pts, 0, 0.16 + (i + j) % 2 * 0.05, c, false);
    }
  },
  bal(b, W, y0, y1, o, wall) {
    const c = o.c || wall, n = Math.max(6, Math.round(W / 0.55)), h = y1 - y0;
    b.box(0, W, y0, y0 + h * 0.2, 0, D, c); b.box(0, W, y1 - h * 0.22, y1, 0, D + 0.08, c);
    for (let k = 0; k <= n; k++) { const x = W * k / n, wide = k % 8 === 0 ? 0.32 : 0.1; b.box(Math.max(0, x - wide), Math.min(W, x + wide), y0, y1, 0.02, D - 0.04, c); }
  },
  gable,
  arch(b, W, y0, y1, o, wall, ground) {
    const w = Math.min(o.w, W * 0.9), x0 = (W - w) / 2, x1 = x0 + w, rise = Math.min(w / 2, (y1 - y0) * 0.7), foot = y0;
    b.box(0, x0, y0, y1, 0, D, wall); b.box(x1, W, y0, y1, 0, D, wall); b.box(x0, x1, y1 - 0.6, y1, 0, D, wall);
    b.pane(x0, x1, foot, y1 - 0.6, 0.05, '#3c464c', 4, 2, [0, next(), 0.7]);
    b.ring(b.archTop(x0, x1, y1 - 0.6 - rise, y1 - 0.6, 0, D, wall, 'a'), 0.42, D - 0.05, D + 0.18, o.c || shade(wall, 1.15));
  },
  cols(b, W, y0, y1, o, wall) {
    const c = o.c || wall, r = Math.min(0.75, W / o.n * 0.16), pads = 0.9;
    b.pane(0, W, y0, y1, 0.05, '#2f383d', o.n * 2, 5, [1, next(), 0.3]);
    for (let k = 0; k < o.n; k++) {
      const x = W * (k + 0.5) / o.n;
      b.box(x - r * 1.35, x + r * 1.35, y0, y0 + pads, 0, D + r * 2.2, c);
      b.turned(x, D + r, [[r * 1.2, y0 + pads], [r, y0 + pads + 0.4], [r * 0.86, y1 - 0.9], [r * 1.25, y1 - 0.35]], c, 12);
      b.box(x - r * 1.35, x + r * 1.35, y1 - 0.4, y1, 0, D + r * 2.3, c);
    }
  },
  merlons(b, W, y0, y1, o, wall) { for (let k = 0; k < o.n; k++) { const x = W * (k + 0.5) / o.n, w = W / o.n * 0.28; b.box(x - w, x + w, y0, y1, 0, D, wall); b.slab([[x - w, y1], [x + w, y1], [x, y1 + 0.9]], 0, D, wall); } },
};

function mansard(b, W, y0, o, wall) {
  const back = o.steep ? 2.2 : 5.5, c = rgb(o.c), P = (x, y, z) => b.at(x, y, z);
  // walls under the roof, in case the plain building behind stops short of it
  b.box(0.05, W - 0.05, y0 - 5, y0, -back * 2, -0.02, wall);
  b.solid.face([P(W, y0, -back * 2), P(0, y0, -back * 2), P(0.8, o.z, -back * 2), P(W - 0.8, o.z, -back * 2)], c);
  b.solid.face([P(0, y0, 0.1), P(W, y0, 0.1), P(W - 0.8, o.z, -back), P(0.8, o.z, -back)], c);
  b.solid.face([P(0, y0, -back * 2), P(0, y0, 0.1), P(0.8, o.z, -back), P(0.8, o.z, -back * 2)], c);
  b.solid.face([P(W, y0, 0.1), P(W, y0, -back * 2), P(W - 0.8, o.z, -back * 2), P(W - 0.8, o.z, -back)], c);
  b.solid.face([P(0.8, o.z, -back), P(W - 0.8, o.z, -back), P(W - 0.8, o.z, -back * 2), P(0.8, o.z, -back * 2)], c);
  for (let k = 0; k < (o.dormers || 0); k++) {
    const x = W * (k + 0.5) / o.dormers, y = y0 + (o.z - y0) * 0.2, h = Math.min(2.6, (o.z - y0) * 0.55);
    b.box(x - 0.8, x + 0.8, y, y + h, -back, -0.15, '#d6cdb6'); b.pane(x - 0.5, x + 0.5, y + 0.4, y + h - 0.3, -0.12, '#39444c', 1, 2, [0, next(), 0.8]);
    b.slab([[x - 1, y + h], [x + 1, y + h], [x, y + h + 0.9]], -back, -0.05, o.c);
  }
}

export function board(solid, glass, p, q) {
  // Published positions are x east, y north; the scene has z pointing south.
  const dx = q[0] - p[0], dz = -(q[1] - p[1]), W = Math.hypot(dx, dz), t = [dx / W, dz / W];
  const b = new Board(solid, glass, [p[0], -p[1]], t, [-t[1], t[0]]);
  b.W = W;
  return b;
}

export function drawFront(solid, glass, f, n) {
  seed = 7919 * (n + 3) % 2147483647;
  const b = f.board || board(solid, glass, f.p, f.q), W = b.W, floor = Math.min(...f.g) - 0.6;
  let top = -1e9;
  for (const [kind, z0, z1, o] of f.k) {
    if (kind === 'shop') shops(b, W, z1, o, f.c, f.g);
    else DRAW[kind](b, W, z0 ?? floor, z1, o, f.c, f.g);
    if (kind !== 'gable') top = Math.max(top, z1);
  }
  if (f.roof) mansard(b, W, top, f.roof, f.c);
  if (f.banner) for (const [a, e] of f.banner.slice(1)) b.box(a, e, 23, 34, D, D + 0.35, f.banner[0]);
  if (f.blade) { const [c, y0, y1, at] = f.blade; b.box(W * at - 0.3, W * at + 0.3, y0, y1, D, D + 1.3, c); }
}
