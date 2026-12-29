// The drawn city: every building, street and tree as clean shapes with flat colour, sun and shadow.
import * as THREE from 'three';
import { Streets, simpleMesh, wallMesh, unzip } from './street.js';
import { GLASS, Solid, drawFront } from './facade.js';
import { DrawnTrees } from './crowns.js';

const HELP = /* glsl */`
  float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  // What a pane sees in a mirror direction: street, skyline, then sky.
  vec3 skyline(vec3 d) {
    vec3 c = mix(vec3(0.50, 0.61, 0.70), vec3(0.13, 0.29, 0.56), smoothstep(0.05, 0.75, d.y));
    float roofs = 0.10 + 0.16 * hash(vec2(floor(atan(d.x, d.z) * 9.0), 4.0));
    return mix(vec3(0.115, 0.12, 0.125), c, smoothstep(roofs - 0.03, roofs + 0.03, d.y));
  }
  // How much of a pixel lies between a and b in a pattern repeating every p. Far away it settles to the average.
  float bar(float x, float p, float a, float b, float w) {
    float f = fract(x / p) * p, s = smoothstep(a - w, a + w, f) - smoothstep(b - w, b + w, f);
    return mix(s, (b - a) / p, smoothstep(0.35, 0.8, w / p));
  }`;

// Lambert shading with our own colour and mirror worked out per pixel.
export function lit({ vertex = '', vars = '', carry = '', place, turn, body, settings = {} }) {
  const m = new THREE.MeshLambertMaterial(settings);
  const patch = (shader, full) => {
    shader.vertexShader = shader.vertexShader.replace('void main() {', `${vertex}\n${full ? `varying vec3 vWorld; varying vec3 vFace; ${vars}` : ''}\nvoid main() {`);
    if (turn) shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', turn);
    if (place) shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', place);
    if (!full) return;
    shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz; vFace = objectNormal; ${carry}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `varying vec3 vWorld; varying vec3 vFace; ${vars}\n${HELP}\nvoid main() {\nvec3 mirror = vec3(0.0); float shine = 0.0;`)
      .replace('#include <color_fragment>', body)
      .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, mirror, shine);\n#include <opaque_fragment>');
  };
  m.onBeforeCompile = (s) => patch(s, true);
  m.customProgramCacheKey = () => body + vertex;
  let depth = null;
  if (place) {
    depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = (s) => patch(s, false);
    depth.customProgramCacheKey = () => `depth${vertex}`;
  }
  return { material: m, depth };
}

// ---- the city's plain walls: one instance per wall ----
export const WALLS = () => lit({
  vertex: 'attribute vec4 ends; attribute vec3 span; attribute vec4 paint; attribute vec4 tint; attribute vec2 about;',
  vars: 'varying vec2 vPlan; flat varying vec2 vSize; flat varying vec4 vPaint; flat varying vec4 vTint; flat varying vec2 vAbout;',
  turn: 'vec2 run = normalize(ends.zw - ends.xy); vec3 objectNormal = vec3(run.y, 0.0, run.x);',
  place: 'vec3 transformed = vec3(mix(ends.x, ends.z, position.x), mix(span.x, span.y, position.y), -mix(ends.y, ends.w, position.x));',
  carry: `float len = distance(ends.xy, ends.zw); vPlan = vec2(position.x * len, transformed.y - span.z); vSize = vec2(len, span.y - span.z); vPaint = paint; vTint = tint; vAbout = about;`,
  body: /* glsl */`
    float u = vPlan.x, v = vPlan.y, len = vSize.x, top = vSize.y, style = floor(vPaint.a * 255.0 + 0.5), id = vAbout.x;
    float wu = fwidth(u) * 0.6 + 1e-4, wv = fwidth(v) * 0.6 + 1e-4;
    vec3 wall = vPaint.rgb * vPaint.rgb, glass = vTint.rgb * vTint.rgb;
    float bay = 3.2, wide = 0.45, tall = 0.55, storey = 3.4, r0 = hash(vec2(id, 1.0));
    if (style < 0.5) { bay = 3.8; wide = 0.34; tall = 0.45; storey = 3.1; }
    else if (style < 1.5) { bay = 2.6 + r0; wide = 0.46; tall = 0.55; storey = 3.7; }
    else if (style < 2.5) { bay = 1.5; wide = 0.93; tall = 0.80; storey = 3.7; }
    else if (style < 3.5) { bay = 2.8 + r0 * 0.8; wide = 0.62; tall = 0.62; storey = 3.5; }
    else { bay = 4.2; wide = 0.80; tall = 0.66; storey = 3.1; }
    float n = max(1.0, floor(len / bay + 0.5)), b = len / n, foot = style < 0.5 ? 0.0 : 4.2;
    float floors = max(1.0, floor((top - foot - 0.6) / storey + 0.3)), h = max(2.4, (top - foot - 0.6) / floors), up = v - foot;
    float open = bar(u, b, b * (0.5 - wide * 0.5), b * (0.5 + wide * 0.5), wu) * bar(up, h, h * (0.5 - tall * 0.5), h * (0.5 + tall * 0.5), wv);
    open *= step(0.0, up) * step(up, floors * h);
    float shop = 0.0;
    // Ground floor: wide windows over a sill, split in two, so they do not read as a row of garage doors.
    if (foot > 0.0 && top > 6.0) {
      float s = len / max(1.0, floor(len / 4.8 + 0.5));
      shop = bar(u, s, 0.45, s * 0.5 - 0.05, wu) + bar(u, s, s * 0.5 + 0.05, s - 0.45, wu);
      shop *= smoothstep(1.0, 1.0 + wv, v) * (1.0 - smoothstep(3.1, 3.1 + wv, v)); open = max(open, shop);
    }
    if (len < 1.6) open = 0.0;
    if (vTint.a > 0.5 && style > 0.5) open *= step(0.75, hash(vec2(id, floor(u / 9.0)))) * step(4.0, up);
    vec2 cell = vec2(floor(u / b), floor(up / h));
    float r = hash(cell + id * 1.7), near = 1.0 - smoothstep(0.5, 2.5, max(wu, wv) * 2.0);
    // frame, sill and floor lines
    float edge = bar(up, h, 0.0, 0.16, wv) * step(0.0, up) * step(1.5, style);
    vec3 c = wall * (0.94 + 0.06 * hash(vec2(floor(up / h), id)));
    c *= 1.0 - 0.10 * edge;
    c = mix(c, wall * 1.18, smoothstep(top - 0.7, top - 0.7 + wv, v));
    if (style > 3.5) c = mix(c, vec3(0.72), bar(up, h, h - 0.35, h, wv) * 0.6);
    vec3 pane = glass * (0.7 + 0.6 * r * near);
    float blind = step(0.72, r) * near * step(0.5 - 0.5 * hash(cell.yx + id), fract(up / h));
    pane = mix(pane, vec3(0.42, 0.40, 0.35), blind * 0.6);
    float mull = 1.0 - bar(u, b * wide * 0.5 + 1e-3, 0.0, 0.0, wu);
    vec3 eye = normalize(vWorld - cameraPosition), nn = normalize(vFace);
    vec3 back = reflect(eye, normalize(nn + (vec3(r, hash(cell.yx + id), 1.0 - r) - 0.5) * 0.035 * near));
    diffuseColor.rgb = mix(c, pane, open);
    mirror = skyline(back) * (style > 1.5 && style < 2.5 ? mix(vec3(1.0), glass * 5.0 + 0.45, 0.5) : vec3(1.0));
    shine = open * (1.0 - blind * 0.6) * ((style > 1.5 && style < 2.5 ? 0.42 : 0.24) + 0.5 * pow(1.0 - abs(dot(eye, nn)), 3.0));`,
});

// ---- panes in the detailed street fronts ----
export const PANES = () => lit({
  vertex: 'attribute vec2 cell; attribute vec2 pane; attribute vec3 look;',
  vars: 'varying vec2 vCell; flat varying vec2 vPane; flat varying vec3 vLook;',
  carry: 'vCell = cell; vPane = pane; vLook = look;',
  settings: { vertexColors: true },
  body: /* glsl */`
    vec2 q = fract(vCell) * vPane, id = floor(vCell), w = fwidth(vCell) * vPane * 0.7 + 1e-4;
    float r = hash(id + vLook.y * 91.0), s = hash(id.yx + vLook.y * 37.0), far = distance(cameraPosition, vWorld);
    float frame = vLook.x < 0.5 ? 0.055 : vLook.x < 1.5 ? 0.03 : 0.05;
    vec2 e = min(q, vPane - q);
    float bars = 1.0 - smoothstep(frame - w.x, frame + w.x, e.x) * smoothstep(frame - w.y, frame + w.y, e.y);
    bars = mix(bars, min(1.0, 2.0 * frame / vPane.x + 2.0 * frame / vPane.y), smoothstep(0.35, 0.9, max(w.x / vPane.x, w.y / vPane.y)));
    vec3 eye = normalize(vWorld - cameraPosition), nn = normalize(vFace), c = vColor.rgb;
    float grazing = pow(1.0 - abs(dot(eye, nn)), 3.0);
    vec3 back = reflect(eye, normalize(nn + (vec3(r, s, 1.0 - r) - 0.5) * 0.03));
    mirror = skyline(back);
    if (vLook.x > 1.5) {
      // A lit room with shelves and people-sized shapes, shifted by the angle you look in at.
      float slant = dot(eye, normalize(vec3(-nn.z, 0.0, nn.x))) / max(abs(dot(eye, nn)), 0.25);
      vec2 in_ = vec2(q.x + id.x * vPane.x + slant * 1.4, q.y);
      vec2 box = floor(in_ / vec2(0.62, 0.5)); float k = hash(box + vLook.y * 50.0), near = smoothstep(70.0, 20.0, far);
      vec3 room = mix(c * 0.55, c * 1.5, smoothstep(0.3, vPane.y, q.y));
      vec3 goods = mix(vec3(0.10, 0.13, 0.17), vec3(0.62, 0.42, 0.24), hash(box + 3.0)); goods = mix(goods, vec3(0.55, 0.53, 0.48), step(0.55, hash(box + 8.0)));
      c = mix(room, goods, step(0.42, k) * step(in_.y, 1.7) * 0.7 * near);
      shine = 0.16 + 0.45 * grazing;
    } else {
      float drop = s * 0.8 + 0.1, blind = step(0.66, r) * step(1.0 - drop, q.y / vPane.y) * (vLook.x < 0.5 ? 1.0 : 0.5);
      c = mix(c * (0.75 + 0.5 * r), vec3(0.50, 0.48, 0.42), blind * 0.75);
      shine = (vLook.x < 0.5 ? 0.20 : 0.34) * (1.0 - 0.6 * blind) + 0.5 * grazing;
    }
    if (vLook.x > 2.5) {
      vec2 d = (vCell - 0.5) * 2.0; float a = atan(d.x, d.y), l = length(d);
      if (l > 1.0) discard;
      float tick = step(0.74, l) * step(l, 0.92) * step(cos(a * 12.0), 1.0) * step(0.9, cos(a * 12.0));
      float hands = max(step(abs(d.x * 0.5 - d.y * 0.87), 0.05) * step(0.0, d.x) * step(l, 0.5), step(abs(d.x), 0.035) * step(0.0, d.y) * step(l, 0.72));
      c = mix(vec3(0.86, 0.85, 0.78), vec3(0.03), max(max(tick, hands), step(0.94, l))); shine = 0.0; bars = 0.0;
    }
    diffuseColor.rgb = mix(c, mix(vec3(0.05), vec3(0.72), vLook.z), bars);
    shine *= 1.0 - bars;`,
});

export const NOISE = /* glsl */`
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
  vec2 slabs(vec2 p, vec2 size, float joint) {
    vec2 q = p / size; q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 e = min(fract(q), 1.0 - fract(q)) * size; float w = max(fwidth(p.x) + fwidth(p.y), 0.004);
    return vec2((1.0 - smoothstep(joint, joint + w, min(e.x, e.y))) * clamp(joint * 6.0 / w, 0.0, 1.0), hash(floor(q)));
  }`;

// 0 asphalt, 1 tram concrete, 2 kerb, 3 bluestone pitchers, 4 sawn bluestone, 5 concrete path, 6 gravel, 7 turf
const PAVING = () => lit({
  vertex: 'attribute float kind;', vars: `varying float vKind;`, carry: 'vKind = kind;',
  turn: 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);',
  settings: { side: THREE.DoubleSide },
  body: /* glsl */`
    vec2 p = mat2(0.9311, 0.3649, -0.3649, 0.9311) * vWorld.xz;
    float broad = noise(p * 0.12) - 0.5; int k = int(vKind + 0.5); vec3 c; vec2 s;
    if (k == 0) c = vec3(0.330, 0.340, 0.355) + broad * 0.02;
    else if (k == 1) { s = slabs(p, vec2(6.0, 6.0), 0.02); c = vec3(0.56, 0.555, 0.54) + broad * 0.02 - s.x * 0.08; }
    else if (k == 2) c = vec3(0.50, 0.515, 0.53);
    else if (k == 3) { s = slabs(p, vec2(0.34, 0.19), 0.012); c = vec3(0.36, 0.375, 0.395) + (s.y - 0.5) * 0.06 - s.x * 0.10; }
    else if (k == 4) { s = slabs(p, vec2(1.0, 0.5), 0.006); c = vec3(0.52, 0.535, 0.55) + (s.y - 0.5) * 0.035 - s.x * 0.10; }
    else if (k == 5) { s = slabs(p, vec2(1.8, 1.8), 0.01); c = vec3(0.67, 0.665, 0.645) + broad * 0.02 - s.x * 0.07; }
    else if (k == 6) c = vec3(0.74, 0.66, 0.53) + broad * 0.03;
    else c = vec3(0.44, 0.56, 0.32) + broad * 0.05;
    diffuseColor.rgb = c * c;`,
});
export const inject = (made, extra) => { const old = made.material.onBeforeCompile; made.material.onBeforeCompile = (s) => { old(s); s.fragmentShader = s.fragmentShader.replace('void main() {', `${extra}\nvoid main() {`); }; return made; };

const CELL = 500;
const CHUNK = 120;

export class DrawnCity {
  constructor(renderer, scene, base, info, low, land, suburbs) {
    this.paved = suburbs && suburbs.hole;
    this.gaps = (suburbs && suburbs.gaps) || [];
    this.keep = new Set(suburbs && suburbs.bridges);
    this.land = land;
    Object.assign(this, { renderer, scene, base, low: true, quality: 1, ease: 1, radius: 4500, changed: false, busy: true, loadedRoots: 0 });
    this.group = new THREE.Group();
    scene.add(this.group);
    this.paving = inject(PAVING(), NOISE).material;
    this.streets = new Streets(base, info.street, this.paving);
    this.cells = new Map();
    this.small = low;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    this.ready = this.load();
  }

  step(n = 1) { this.loadedRoots += n; this.changed = true; }

  add(mesh, casts = true, takes = true) { mesh.castShadow = casts; mesh.receiveShadow = takes; mesh.matrixAutoUpdate = false; this.group.add(mesh); return mesh; }

  async load() {
    const at = `${this.base}drawn/`;
    const jobs = [
      unzip(`${at}buildings.bin`).then((b) => { this.buildings(b); this.step(5); }),
      Promise.all([unzip(`${at}ground.bin`), new THREE.TextureLoader().loadAsync(`${at}ground.webp`), unzip(`${at}water.bin`)]).then((p) => { this.terrain(...p); this.step(4); }),
      this.fronts(at).then(() => this.step(4)),
      DrawnTrees.load(at).then((t) => { this.trees = t; this.group.add(t.group); this.step(1); }),
      unzip(`${this.base}awnings.bin`).then((b) => this.awnings(b)).catch(() => {}),
    ];
    await Promise.all(jobs);
    this.done = true;
    this.shadowAt = null;
  }

  buildings(buf) {
    const [Q, V, I, B] = new Uint32Array(buf, 0, 4);
    let at = 16;
    const ints = (n) => { const a = new Int32Array(buf, at, n); at += n * 4; return a; };
    const q = ints(Q * 7), who = ints(Q), party = ints(Q), rv = ints(V * 3), ri = ints(I);
    const b = new Uint8Array(buf, at, B * 8); at += B * 8;
    const rc = new Uint8Array(buf, at, V * 3);
    const { material, depth } = WALLS();
    const quad = new THREE.BufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    const cell = (k) => Math.floor(q[k] / 20 / CELL) * 1000 + Math.floor(q[Q + k] / 20 / CELL);
    for (let a = 0; a < Q;) {
      let e = a;
      const key = cell(a);
      while (e < Q && cell(e) === key) e++;
      const n = e - a, ends = new Float32Array(n * 4), span = new Float32Array(n * 3), paint = new Uint8Array(n * 4), tint = new Uint8Array(n * 4), about = new Float32Array(n * 2), box = new THREE.Box3();
      for (let k = 0; k < n; k++) {
        const s = a + k, w = who[s] * 8;
        for (let c = 0; c < 4; c++) ends[k * 4 + c] = q[Q * c + s] / 20;
        for (let c = 0; c < 3; c++) { span[k * 3 + c] = q[Q * (4 + c) + s] / 20; paint[k * 4 + c] = b[w + c]; tint[k * 4 + c] = b[w + 3 + c]; }
        paint[k * 4 + 3] = b[w + 6]; tint[k * 4 + 3] = party[s] * 255; about[k * 2] = who[s] % 977; about[k * 2 + 1] = b[w + 7];
        for (const [x, y, z] of [[ends[k * 4], span[k * 3], -ends[k * 4 + 1]], [ends[k * 4 + 2], span[k * 3 + 1], -ends[k * 4 + 3]]]) box.expandByPoint(new THREE.Vector3(x, y, z));
      }
      const g = new THREE.InstancedBufferGeometry();
      g.index = quad.index; g.setAttribute('position', quad.attributes.position);
      g.setAttribute('ends', new THREE.InstancedBufferAttribute(ends, 4)); g.setAttribute('span', new THREE.InstancedBufferAttribute(span, 3));
      g.setAttribute('paint', new THREE.InstancedBufferAttribute(paint, 4, true)); g.setAttribute('tint', new THREE.InstancedBufferAttribute(tint, 4, true)); g.setAttribute('about', new THREE.InstancedBufferAttribute(about, 2));
      g.instanceCount = n;
      g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const m = this.add(new THREE.Mesh(g, material));
      m.customDepthMaterial = depth;
      a = e;
    }
    const byCell = new Map();
    for (let n = 0; n < I; n += 3) {
      const k = Math.floor(rv[ri[n]] / 20 / CELL) * 1000 + Math.floor(rv[V + ri[n]] / 20 / CELL);
      if (!byCell.has(k)) byCell.set(k, []);
      byCell.get(k).push(ri[n], ri[n + 1], ri[n + 2]);
    }
    const roof = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    for (const tris of byCell.values()) {
      const map = new Map(), pos = [], col = [], index = tris.map((v) => {
        if (!map.has(v)) { map.set(v, map.size); pos.push(rv[v] / 20, rv[V * 2 + v] / 20, -rv[V + v] / 20); col.push(...[0, 1, 2].map((c) => (rc[v * 3 + c] / 255) ** 2 * 255)); }
        return map.get(v);
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(col), 3, true)); g.setIndex(index);
      this.add(new THREE.Mesh(g, roof));
    }
  }

  terrain(buf, map, water) {
    const head = new DataView(buf), nx = head.getUint32(0, true), ny = head.getUint32(4, true), x0 = head.getFloat32(8, true), y0 = head.getFloat32(12, true), z = new Int16Array(buf, 16, nx * ny);
    const pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2), index = [];
    for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) {
      const k = r * nx + c;
      pos.set([x0 + c * 10, z[k] / 20, -(y0 + r * 10)], k * 3); uv.set([c / (nx - 1), r / (ny - 1)], k * 2);
      if (r && c && this.shown(x0 + c * 10 - 5, y0 + r * 10 - 5)) index.push(k - nx - 1, k - nx, k, k - nx - 1, k, k - 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals();
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    this.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map })), false);
    const wet = inject(lit({
      turn: 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);', body: /* glsl */`
        vec2 p = vWorld.xz * 0.35; vec3 eye = normalize(vWorld - cameraPosition);
        float calm = smoothstep(300.0, 30.0, distance(cameraPosition, vWorld));
        vec3 n = normalize(vec3((noise(p) - 0.5) * 0.10 * calm, 1.0, (noise(p + 17.0) - 0.5) * 0.10 * calm));
        diffuseColor.rgb = vec3(0.115, 0.135, 0.10); mirror = skyline(reflect(eye, n)); shine = 0.15 + 0.7 * pow(1.0 - abs(eye.y), 3.0);`,
      settings: { side: THREE.DoubleSide },
    }), NOISE).material;
    this.add(new THREE.Mesh(simpleMesh(water), wet), false);
  }

  // The ground is drawn here only where the suburbs leave a gap for it.
  shown(x, y) { const p = this.paved; return !p || (x > p[0] && x < p[2] && y > p[1] && y < p[3] && !this.gaps.some((g) => x > g[0] && x < g[2] && y > g[1] && y < g[3])); }

  async fronts(at) {
    const [{ fronts, marks: shapes, grid }, marks] = await Promise.all([fetch(`${at}fronts.json`).then((r) => r.json()), import(new URL(`${this.base}landmarks.js`, document.baseURI)).catch((e) => { console.warn('Landmarks did not load', e); return null; })]);
    const chunks = new Map();
    const pair = (x, y) => {
      const k = `${Math.floor(x / CHUNK)}_${Math.floor(y / CHUNK)}`;
      if (!chunks.has(k)) chunks.set(k, [new Solid(), new Solid(GLASS)]);
      return chunks.get(k);
    };
    const paint = new Solid();
    // Street fronts are built by the block as someone comes near, and let go again. Behind each one is a plain wall.
    this.plots = new Map();
    fronts.forEach((f, n) => {
      const x = Math.floor((f.p[0] + f.q[0]) / 2 / CHUNK), y = Math.floor((f.p[1] + f.q[1]) / 2 / CHUNK), k = `${x}_${y}`;
      if (!this.plots.has(k)) this.plots.set(k, { x: (x + 0.5) * CHUNK, z: -(y + 0.5) * CHUNK, list: [], meshes: null });
      this.plots.get(k).list.push([f, n]);
    });
    if (marks) marks.build({ pair, shapes, paint, land: this.land, grid: grid * Math.PI / 180 });
    const stone = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), panes = PANES().material;
    panes.side = THREE.DoubleSide;
    this.stone = stone; this.panes = panes;
    if (!paint.empty) this.marks = this.add(new THREE.Mesh(paint.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })), false);
    this.detail = [];
    for (const [solid, glass] of chunks.values()) for (const [s, m] of [[solid, stone], [glass, panes]]) {
      if (s.empty) continue;
      const mesh = this.add(new THREE.Mesh(s.geometry(), m), m === stone);
      mesh.geometry.computeBoundingSphere();
      this.detail.push(mesh);
    }
    this.nearAt = null;
  }

  plot(p) {
    const solid = new Solid(), glass = new Solid(GLASS);
    for (const [f, n] of p.list) drawFront(solid, glass, f, n);
    p.meshes = [];
    for (const [s, m] of [[solid, this.stone], [glass, this.panes]]) {
      if (s.empty) continue;
      const mesh = this.add(new THREE.Mesh(s.geometry(), m), m === this.stone);
      mesh.geometry.computeBoundingSphere();
      p.meshes.push(mesh);
    }
    this.changed = true;
  }

  // Which blocks deserve their real fronts from here. Work is spread over frames.
  plots_(p) {
    const reach = (this.low ? 900 : 1300) * this.ease * Math.min(this.quality, 1.4), todo = [];
    for (const q of this.plots.values()) {
      const d = Math.hypot(q.x - p.x, q.z - p.z, Math.max(p.y - 60, 0));
      if (d < reach && !q.meshes) todo.push([d, q]);
      else if (d > reach * 1.35 && q.meshes) { for (const m of q.meshes) { m.geometry.dispose(); this.group.remove(m); } q.meshes = null; this.changed = true; }
    }
    this.todo = todo.sort((a, b) => a[0] - b[0]).map((t) => t[1]);
  }

  awnings(buf) {
    const g = wallMesh(buf, { tone: 3, part: 1 });
    const { material } = lit({
      vertex: 'attribute vec3 tone; attribute float part;', vars: 'varying vec3 vTone; varying float vPart;', carry: 'vTone = tone; vPart = part;', settings: { side: THREE.DoubleSide },
      body: /* glsl */`
        float m = dot(vTone, vec3(0.333)); vec3 c = mix(vec3(m), vTone, 1.3) * 0.9 + 0.08; c *= c;
        if (vPart > 0.5 && vPart < 1.5) { vec2 q = abs(fract(vWorld.xz / 1.9) - 0.5) * 1.9; c = c * 0.7 + 0.08; float l = smoothstep(0.16, 0.10, length(q)); mirror = vec3(1.0, 0.93, 0.75); shine = l * 0.8; }
        diffuseColor.rgb = c;`,
    });
    this.shades = this.add(new THREE.Mesh(g, material));
  }

  // Paving close by, and one shadow map that follows the camera.
  update(camera) {
    const p = camera.position, near = (this.low ? 520 : 900) * this.ease * Math.min(this.quality, 1);
    if (!this.nearAt || this.nearAt.distanceTo(p) > 40 || this.nearLow !== this.low || this.nearHow !== this.quality * this.ease) {
      this.nearAt = p.clone(); this.nearLow = this.low; this.nearHow = this.quality * this.ease;
      const order = [];
      for (const key of this.streets.cells) {
        // bridges are part of the view from anywhere
        const [x, y] = this.streets.corner(key), d = this.keep.has(key) ? 0 : Math.hypot(Math.max(x - p.x, 0, p.x - x - 125), Math.max(y + p.z, 0, -p.z - y - 125));
        const mesh = this.cells.get(key);
        if (mesh && mesh !== 1) mesh.visible = d < near;
        if (!mesh && d < near) order.push([d, key]);
        if (mesh && mesh !== 1 && d > near * 2.5) { mesh.geometry.dispose(); this.group.remove(mesh); this.cells.delete(key); }
      }
      this.queue = order.sort((a, b) => a[0] - b[0]).map((o) => o[1]);
      if (this.trees) { this.trees.show(p, (this.low ? 240 : 300) * this.ease * Math.min(this.quality, 1.4), 2800 * this.ease); this.changed = true; }
      this.treesAt = this.trees;
      if (this.plots) this.plots_(p);
      // small things that no one can make out from the suburbs
      const far = Math.hypot(Math.max(Math.abs(p.x + 250) - 1250, 0), Math.max(Math.abs(p.z) - 1250, 0), p.y * 0.5) > 1100;
      for (const m of [this.marks, this.shades, this.rails]) if (m && m.visible === far) { m.visible = !far; this.changed = true; }
    }
    if (this.todo && this.todo.length) {
      const until = performance.now() + (this.fresh ? 9 : 40);
      while (this.todo.length && performance.now() < until) this.plot(this.todo.shift());
      if (!this.todo.length) { this.fresh = true; this.shadowAt = null; }
    }
    if (this.trees && !this.treesAt) this.nearAt = null;
    this.running ||= 0;
    while (this.queue && this.queue.length && this.running < 6) {
      const key = this.queue.shift();
      if (this.cells.has(key)) continue;
      this.cells.set(key, 1); this.running++;
      this.streets.load(key).then((m) => { if (m) { this.add(m, false); this.cells.set(key, m); this.changed = true; } }).catch(() => this.cells.delete(key)).finally(() => { this.running--; });
    }
    this.busy = !this.done || this.running > 0 || this.queue.length > 0 || !!(this.todo && this.todo.length);
    this.shade(camera);
  }

  shade(camera) {
    if (!this.sun || !this.done) return;
    const d = camera.getWorldDirection(new THREE.Vector3()), p = camera.position;
    const reach = this.low ? 190 : THREE.MathUtils.clamp(p.y * 1.5, 260, 1500);
    const ahead = this.low ? 120 : Math.min(reach * 1.1, d.y < -0.05 ? p.y / -d.y : reach);
    const c = new THREE.Vector3(p.x + d.x * ahead, 10, p.z + d.z * ahead), s = this.shadowAt;
    if (s && Math.abs(s.reach / reach - 1) < 0.2 && s.c.distanceTo(c) < reach * (this.low ? 0.10 : 0.14)) return;
    const size = this.small || this.quality < 1 ? 1536 : this.low ? 3072 : 4096, texel = reach * 2 / size, sun = this.sun, cam = sun.shadow.camera;
    this.shadowAt = { c: c.clone(), reach };
    const dir = sun.position.clone().sub(sun.target.position).normalize(), right = new THREE.Vector3(0, 1, 0).cross(dir).normalize(), up = dir.clone().cross(right);
    const a = Math.round(c.dot(right) / texel) * texel, b = Math.round(c.dot(up) / texel) * texel;
    c.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(dir, this.shadowAt.c.dot(dir));
    sun.target.position.copy(c); sun.position.copy(c).addScaledVector(dir, 900); sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
    if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
    Object.assign(cam, { left: -reach, right: reach, top: reach, bottom: -reach, near: 100, far: 900 + reach * 1.6 }); cam.updateProjectionMatrix();
    sun.shadow.normalBias = texel * 1.4; sun.shadow.bias = -0.0004; sun.shadow.radius = 2;
    this.renderer.shadowMap.needsUpdate = true;
    this.changed = true;
  }

  light(sun) { this.sun = sun; sun.castShadow = true; this.scene.add(sun.target); }
}
