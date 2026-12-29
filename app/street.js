// Streets rebuilt from the council's surveyed paving, plus everything else drawn from vector data.
import * as THREE from 'three';

export async function unzip(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes.buffer;
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

// These shaders write screen colours directly, so the haze has to be converted before it is mixed in.
export const FOG = /* glsl */`gl_FragColor.rgb = mix(gl_FragColor.rgb, sRGBTransferOETF(vec4(fogColor, 1.0)).rgb, smoothstep(fogNear, fogFar, vFogDepth));`;

const PAVING_VERT = /* glsl */`
  attribute float kind;
  varying vec3 vWorld; varying float vKind;
  #include <fog_pars_vertex>
  void main() {
    vKind = kind;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vec4 mvPosition = viewMatrix * w;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

// 0 asphalt, 1 tram concrete, 2 bluestone kerb, 3 bluestone pitchers, 4 sawn bluestone, 5 concrete path, 6 gravel, 7 turf
const PAVING_FRAG = /* glsl */`
  varying vec3 vWorld; varying float vKind;
  #include <common>
  #include <fog_pars_fragment>
  float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
  }
  // Brick-bond slabs aligned to the Hoddle Grid. Returns joint in x, per-slab shade in y.
  vec2 slabs(vec2 p, vec2 size, float joint) {
    vec2 q = p / size; q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 e = min(fract(q), 1.0 - fract(q)) * size;
    float w = max(fwidth(p.x) + fwidth(p.y), 0.004);
    float line = 1.0 - smoothstep(joint, joint + w, min(e.x, e.y));
    return vec2(line * clamp(joint * 6.0 / w, 0.0, 1.0), hash(floor(q)));
  }
  void main() {
    vec2 p = mat2(0.9396, 0.3420, -0.3420, 0.9396) * vWorld.xz;
    float broad = noise(p * 0.12) * 0.6 + noise(p * 0.55) * 0.4;
    float grain = noise(p * 14.0) * smoothstep(60.0, 5.0, distance(cameraPosition, vWorld));
    int k = int(vKind + 0.5);
    vec3 c;
    if (k == 0) c = vec3(0.345, 0.35, 0.36) + (broad - 0.5) * 0.07 + (grain - 0.5) * 0.05;
    else if (k == 1) { vec2 s = slabs(p, vec2(6.0, 6.0), 0.02); c = vec3(0.50, 0.495, 0.48) + (broad - 0.5) * 0.08 + (grain - 0.5) * 0.04 - s.x * 0.10; }
    else if (k == 2) c = vec3(0.43, 0.445, 0.46) + (grain - 0.5) * 0.06;
    else if (k == 3) { vec2 s = slabs(p, vec2(0.34, 0.19), 0.012); c = vec3(0.30, 0.315, 0.335) + (s.y - 0.5) * 0.10 + (grain - 0.5) * 0.06 - s.x * 0.13; }
    else if (k == 4) { vec2 s = slabs(p, vec2(1.0, 0.5), 0.006); c = vec3(0.415, 0.43, 0.445) + (s.y - 0.5) * 0.045 + (broad - 0.5) * 0.05 + (grain - 0.5) * 0.03 - s.x * 0.12; }
    else if (k == 5) { vec2 s = slabs(p, vec2(1.8, 1.8), 0.01); c = vec3(0.52, 0.515, 0.50) + (broad - 0.5) * 0.07 + (grain - 0.5) * 0.04 - s.x * 0.08; }
    else if (k == 6) c = vec3(0.60, 0.53, 0.42) + (broad - 0.5) * 0.08 + (grain - 0.5) * 0.09;
    else c = vec3(0.27, 0.36, 0.18) + (broad - 0.5) * 0.10 + (grain - 0.5) * 0.08;
    gl_FragColor = vec4(c, 1.0);
    ${FOG}
  }`;

export const fogUniforms = () => THREE.UniformsUtils.clone(THREE.UniformsLib.fog);

export class Streets {
  constructor(base, cells, material) {
    this.base = base;
    this.cells = new Set(cells);
    this.material = material || new THREE.ShaderMaterial({
      vertexShader: PAVING_VERT, fragmentShader: PAVING_FRAG, uniforms: fogUniforms(), fog: true, side: THREE.DoubleSide,
    });
  }

  async load(key) {
    if (!this.cells.has(key)) return null;
    const buf = await unzip(`${this.base}street/${key}.bin`);
    const head = new DataView(buf);
    const count = head.getUint32(0, true), indices = head.getUint32(4, true), z0 = head.getFloat32(8, true);
    const packed = new Uint16Array(buf, 12, count * 3);
    const [x0, y0] = this.corner(key);
    const pos = new Float32Array(count * 3);
    for (let n = 0; n < count; n++) {
      pos[n * 3] = x0 + packed[n * 3] / 500;
      pos[n * 3 + 1] = z0 + packed[n * 3 + 2] / 100;
      pos[n * 3 + 2] = -(y0 + packed[n * 3 + 1] / 500);
    }
    const kindAt = 12 + count * 6;
    const indexAt = Math.ceil((kindAt + count) / 4) * 4;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('kind', new THREE.BufferAttribute(new Uint8Array(buf, kindAt, count), 1));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, indexAt, indices), 1));
    return new THREE.Mesh(g, this.material);
  }

  corner(key) {
    const [i, j, a, d] = key.split('_').map(Number);
    return [(i - 12) * 500 + a * 125 - 2000, (j - 12) * 500 + d * 125 + 250];
  }
}

// Positions, triangles, then any extra bytes per corner under the names given.
export function simpleMesh(buf, extra = {}) {
  const head = new DataView(buf);
  const count = head.getUint32(0, true), indices = head.getUint32(4, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, 8, count * 3), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, 8 + count * 12, indices), 1));
  const names = Object.entries(extra), stride = names.reduce((n, [, size]) => n + size, 0);
  const bytes = new Uint8Array(buf, 8 + count * 12 + indices * 4, count * stride);
  let at = 0;
  for (const [name, size] of names) {
    const out = new Uint8Array(count * Math.max(size, 1));
    for (let n = 0; n < count; n++) for (let k = 0; k < size; k++) out[n * size + k] = bytes[n * stride + at + k];
    g.setAttribute(name, new THREE.BufferAttribute(out, size, size > 1));
    at += size;
  }
  return g;
}

// Wall quads carry their distance along the wall, worked out here in double precision, so window
// lines stay steady up close, and how far each corner is below the top. Anything else is roof, -1e6.
export function wallMesh(buf, extra) {
  const g = simpleMesh(buf, extra), p = g.attributes.position.array, ix = g.index.array;
  const along = new Float32Array(p.length / 3).fill(-1e6), drop = new Float32Array(p.length / 3);
  for (let i = 0; i + 5 < ix.length; i += 3) {
    const b = ix[i];
    if (ix[i + 1] !== b + 1 || ix[i + 2] !== b + 2 || ix[i + 3] !== b + 2 || ix[i + 4] !== b + 1 || ix[i + 5] !== b + 3) continue;
    const ax = p[b * 3], az = p[b * 3 + 2], dx = p[b * 3 + 3] - ax, dz = p[b * 3 + 5] - az, len = Math.hypot(dx, dz) || 1;
    const start = (ax * dx + az * dz) / len;
    along[b] = along[b + 2] = start;
    along[b + 1] = along[b + 3] = start + len;
    drop[b] = p[b * 3 + 7] - p[b * 3 + 1];
    drop[b + 1] = p[b * 3 + 10] - p[b * 3 + 4];
    i += 3;
  }
  g.setAttribute('kind', new THREE.BufferAttribute(along, 1));
  g.setAttribute('drop', new THREE.BufferAttribute(drop, 1));
  g.computeVertexNormals();
  return g;
}

const WALL_VERT = (names) => PAVING_VERT
  .replace('varying float vKind;', `varying float vKind; varying vec3 vN; varying float vDrop; attribute float drop; ${names}`)
  .replace('vKind = kind;', 'vKind = kind; vN = normal; vDrop = drop; carry();')
  .replace('void main', 'CARRY\n  void main');
const HASH = /* glsl */`float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }`;

export async function loadRails(base) {
  const mat = new THREE.ShaderMaterial({
    uniforms: fogUniforms(), fog: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: PAVING_VERT.replace('attribute float kind;', '').replace('vKind = kind;', 'vKind = 0.0;'),
    fragmentShader: /* glsl */`
      varying vec3 vWorld;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        if (distance(cameraPosition, vWorld) > 230.0) discard;
        gl_FragColor = vec4(0.20, 0.205, 0.215, 1.0);
        ${FOG}
      }`,
  });
  return new THREE.Mesh(simpleMesh(await unzip(`${base}rails.bin`)), mat);
}

// Towers finished after the scan. No photographs of them are open data, so each gets one of six
// plain Melbourne facades, picked by its council id, on its surveyed outline and height.
export async function loadNewer(base) {
  const mat = new THREE.ShaderMaterial({
    uniforms: fogUniforms(), fog: true, side: THREE.DoubleSide,
    vertexShader: WALL_VERT('attribute float style; attribute float tall; varying float vStyle; varying float vTall;').replace('CARRY', 'void carry() { vStyle = style; vTall = tall; }'),
    fragmentShader: /* glsl */`
      varying vec3 vWorld; varying float vKind; varying vec3 vN; varying float vDrop; varying float vStyle; varying float vTall;
      #include <common>
      #include <fog_pars_fragment>
      ${HASH}
      // How much of a pixel falls on a stripe of half-width w around each multiple of p. Fades to its average far away.
      float stripe(float x, float p, float w, float f) {
        float d = abs(fract(x / p + 0.5) - 0.5) * p;
        return mix(1.0 - smoothstep(w - f * 0.5, w + f * 0.5, d), 2.0 * w / p, clamp(f / p * 2.0 - 0.4, 0.0, 1.0));
      }
      void main() {
        vec3 n = normalize(vN), eye = normalize(vWorld - cameraPosition);
        if (dot(n, eye) > 0.0) n = -n;
        float sun = clamp(0.5 + 0.55 * dot(n, normalize(vec3(0.55, 0.6, -0.7))), 0.0, 1.0);
        float id = floor(vStyle + 0.5), pick = mod(id, vTall < 45.0 ? 6.0 : 5.0), vary = fract(id * 0.137);
        vec3 c;
        if (vKind < -9e5) {
          float g = hash(floor(vWorld.xz / 3.0));
          c = mix(vec3(0.52, 0.52, 0.51), vec3(0.62, 0.61, 0.58), vary) * (0.95 + 0.08 * g);
        } else {
          float u = vKind, v = vWorld.y, fu = fwidth(u) + 1e-4, fv = fwidth(v) + 1e-4;
          vec3 clad, tint; float bay = 1.5, floors = 3.2, solid, fin;
          if (pick < 0.5) { clad = vec3(0.62, 0.66, 0.69); tint = vec3(0.20, 0.33, 0.42); solid = stripe(v, floors, 0.22, fv); fin = stripe(u, bay, 0.035, fu); }
          else if (pick < 1.5) { clad = mix(vec3(0.80, 0.79, 0.76), vec3(0.72, 0.69, 0.63), vary); tint = vec3(0.17, 0.21, 0.24); bay = 3.6; solid = stripe(v, floors, 0.72, fv); fin = stripe(u, bay, 0.85, fu); }
          else if (pick < 2.5) { clad = mix(vec3(0.60, 0.46, 0.27), vec3(0.45, 0.34, 0.25), vary); tint = vec3(0.20, 0.20, 0.19); bay = 0.9; solid = stripe(v, floors, 0.20, fv); fin = stripe(u, bay, 0.09, fu); }
          else if (pick < 3.5) { clad = vec3(0.23, 0.245, 0.26); tint = vec3(0.15, 0.20, 0.24); bay = 1.8; solid = stripe(v, floors * 2.0, 0.35, fv) + 0.5 * stripe(v, floors, 0.18, fv); fin = stripe(u, bay, 0.10, fu); }
          else if (pick < 4.5) { clad = vec3(0.76, 0.77, 0.77); tint = vec3(0.18, 0.24, 0.28); bay = 7.2; solid = stripe(v, floors, 0.30, fv); fin = stripe(u, bay, 0.22, fu) + 0.4 * stripe(u, bay / 3.0, 0.05, fu); }
          else { clad = mix(vec3(0.52, 0.31, 0.23), vec3(0.42, 0.40, 0.38), step(0.5, vary)); tint = vec3(0.16, 0.19, 0.21); bay = 2.7; solid = stripe(v, floors, 0.65, fv); fin = stripe(u, bay, 0.62, fu); }
          // Glass shows the sky above and the street below, a little differently in every pane.
          vec2 pane = floor(vec2(u / bay + 0.5, v / floors + 0.5));
          float near = clamp(1.5 - max(fu, fv), 0.0, 1.0), r = hash(pane + id);
          vec3 back = reflect(eye, normalize(n + (vec3(r, hash(pane.yx + id), r) - 0.5) * 0.03 * near));
          vec3 sky = mix(vec3(0.66, 0.74, 0.79), vec3(0.36, 0.55, 0.76), smoothstep(0.0, 0.6, back.y));
          sky = mix(vec3(0.30, 0.31, 0.31), sky, smoothstep(-0.12, 0.10, back.y));
          float shine = 0.34 + 0.5 * pow(1.0 - abs(dot(n, eye)), 3.0);
          vec3 glass = mix(tint * (0.85 + 0.35 * r * near), sky, shine);
          glass = mix(glass, vec3(0.70, 0.68, 0.62), step(0.86, r) * 0.45 * near);
          c = mix(glass, clad * mix(0.62, 1.10, sun), clamp(solid + fin, 0.0, 1.0));
          c = mix(clad * mix(0.62, 1.10, sun), c, smoothstep(0.9, 0.9 + fv, vDrop));
          gl_FragColor = vec4(c, 1.0);
          ${FOG}
          return;
        }
        gl_FragColor = vec4(c * mix(0.62, 1.08, sun), 1.0);
        ${FOG}
      }`,
  });
  return new THREE.Mesh(wallMesh(await unzip(`${base}newer.bin`), { style: 1, tall: 1 }), mat);
}

// What the aerial scan never saw: shopfronts under awnings, the awnings themselves, and a plain floor
// just below the scanned ground. Shopfront surrounds take their colour from the wall above.
export async function loadBacking(base) {
  const [fronts, awnings, floor] = await Promise.all(['fronts', 'awnings', 'floor'].map((n) => unzip(`${base}${n}.bin`)));
  const shade = (vertexShader, vars, body) => new THREE.ShaderMaterial({
    uniforms: fogUniforms(), fog: true, side: THREE.DoubleSide, vertexShader,
    fragmentShader: /* glsl */`
      varying vec3 vWorld; varying float vKind; ${vars}
      #include <common>
      #include <fog_pars_fragment>
      ${HASH}
      void main() {
        vec3 c;
        ${body}
        gl_FragColor = vec4(c, 1.0);
        ${FOG}
      }`,
  });
  const front = shade(
    WALL_VERT('attribute vec3 tone; attribute float up; varying vec3 vTone; varying float vUp;').replace('CARRY', 'void carry() { vTone = tone; vUp = up / 25.0 - 0.4; }'),
    'varying vec3 vN; varying float vDrop; varying vec3 vTone; varying float vUp;', /* glsl */`
      float u = vKind, v = vUp, wu = fwidth(u) + 1e-3, wv = fwidth(v) + 1e-3;
      float shop = floor(u / 5.4 + 0.5), x = (fract(u / 5.4 + 0.5) - 0.5) * 5.4, r = hash(vec2(shop, 3.0)), s = hash(vec2(shop, 9.0));
      vec3 stone = vTone * 0.92;
      float dx = distance(cameraPosition, vWorld), near = smoothstep(70.0, 15.0, dx);
      // A lit room behind the glass: pale ceiling, warm middle, blocks of stock on shelves.
      vec3 eye = normalize(vWorld - cameraPosition), n = normalize(vN);
      float slant = dot(eye, normalize(vec3(-n.z, 0.0, n.x))) / max(abs(dot(eye, n)), 0.25);
      vec2 inside = vec2(x + slant * 1.2, v);
      vec2 cell = vec2(floor(inside.x / 0.55), floor(v / 0.42));
      vec3 room = mix(vec3(0.20, 0.19, 0.18), vec3(0.62, 0.55, 0.44), smoothstep(0.2, 3.0, v)) * (0.55 + 0.6 * r);
      vec3 stock = vec3(0.20 + 0.5 * hash(cell + shop + 7.0)) + 0.22 * (vec3(hash(cell + shop), hash(cell + shop + 5.0), hash(cell + shop + 11.0)) - 0.5);
      room = mix(room, stock * (0.7 + 0.4 * r), step(0.45, hash(cell + shop + 2.0)) * step(v, 1.9) * 0.55 * near);
      room = mix(room, vec3(0.93, 0.88, 0.76), smoothstep(0.12, 0.05, abs(v - 2.72)) * step(0.5, fract(inside.x / 1.8)) * 0.7 * near);
      c = mix(room, vec3(0.50, 0.55, 0.58), 0.16 + 0.35 * pow(1.0 - abs(dot(eye, n)), 3.0));
      vec3 metal = mix(vec3(0.12, 0.125, 0.13), vec3(0.62, 0.62, 0.60), step(0.6, s));
      float door = (s < 0.5 ? -1.0 : 1.0) * 1.3;
      float bars = min(min(abs(x - door - 0.55), abs(x - door + 0.55)), min(abs(abs(x) - 2.2), abs(x + door * 0.6)));
      c = mix(c, metal, 1.0 - smoothstep(0.035, 0.035 + wu, bars));
      c = mix(c, metal, 1.0 - smoothstep(0.04, 0.04 + wv, abs(v - 2.35)));
      float isDoor = 1.0 - smoothstep(0.55, 0.55 + wu, abs(x - door));
      c = mix(c, stone * 0.62, (1.0 - smoothstep(0.42, 0.42 + wv, v)) * (1.0 - isDoor));
      // Sign band over the window, one colour for each shop.
      vec3 sign_ = s < 0.3 ? vec3(0.13, 0.135, 0.14) : s < 0.5 ? vec3(0.80, 0.78, 0.72) : s < 0.62 ? vec3(0.12, 0.19, 0.31) : s < 0.74 ? vec3(0.13, 0.27, 0.21) : s < 0.84 ? vec3(0.44, 0.13, 0.13) : s < 0.92 ? vec3(0.63, 0.45, 0.17) : stone * 0.7;
      sign_ *= 0.8 + 0.35 * r;
      c = mix(c, sign_, smoothstep(2.9, 2.9 + wv, v));
      c = mix(c, stone, smoothstep(2.45, 2.45 + wu, abs(x)));
      c = mix(c, stone, smoothstep(3.75, 3.75 + wv, v));
      // Shade under the awning, open to the light at the kerb.
      c *= 0.86;`);
  const awning = shade(
    WALL_VERT('attribute vec3 tone; attribute float part; varying vec3 vTone; varying float vPart;').replace('CARRY', 'void carry() { vTone = tone; vPart = part; }'),
    'varying vec3 vTone; varying float vPart;', /* glsl */`
      c = vTone;
      if (vPart > 0.5 && vPart < 1.5) {
        vec2 q = abs(fract(vWorld.xz / 1.9) - 0.5) * 1.9;
        c = c * 0.62 + vec3(0.40, 0.37, 0.28) * smoothstep(0.16, 0.10, length(q));
      } else if (vPart > 1.5) c *= 0.92;`);
  return [
    new THREE.Mesh(wallMesh(fronts, { tone: 3, up: 1 }), front),
    new THREE.Mesh(wallMesh(awnings, { tone: 3, part: 1 }), awning),
    new THREE.Mesh(simpleMesh(floor), shade(PAVING_VERT.replace('attribute float kind;', '').replace('vKind = kind;', 'vKind = 0.0;'), '', 'c = vec3(0.36, 0.365, 0.36);')),
  ];
}

// Heights, walls and street names: what the car and the walker feel.
export class Ground {
  static async load(base, info) {
    const [heights, walls, roads] = await Promise.all([
      unzip(`${base}ground.bin`), unzip(`${base}walls.bin`), fetch(`${base}roads.json`).then((r) => r.json()),
    ]);
    return new Ground(info, new Int16Array(heights), new Uint8Array(walls), roads.roads);
  }

  constructor({ west, south, width, height, step, streets }, h, walls, roads) {
    Object.assign(this, { west, south, width, height, step, streets, h, walls, roads });
    this.cols = width / step;
    this.rows = height / step;
    for (let r = 0; r < this.rows; r++) for (let c = 1; c < this.cols; c++) h[r * this.cols + c] += h[r * this.cols + c - 1];
    this.grid = new Map();
    roads.forEach(([, , pts], id) => {
      for (let n = 0; n < pts.length - 1; n++) {
        const [ax, ay] = pts[n], [bx, by] = pts[n + 1];
        const x1 = Math.floor(Math.min(ax, bx) / 50), x2 = Math.floor(Math.max(ax, bx) / 50);
        const y1 = Math.floor(Math.min(ay, by) / 50), y2 = Math.floor(Math.max(ay, by) / 50);
        for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) {
          const key = x * 4096 + y;
          if (!this.grid.has(key)) this.grid.set(key, []);
          this.grid.get(key).push([id, n]);
        }
      }
    });
  }

  // World coordinates throughout: x east, z south.
  heightAt(x, z) {
    const fx = Math.min(Math.max((x - this.west) / this.step - 0.5, 0), this.cols - 1.001);
    const fy = Math.min(Math.max((-z - this.south) / this.step - 0.5, 0), this.rows - 1.001);
    const c = Math.floor(fx), r = Math.floor(fy), u = fx - c, v = fy - r, i = r * this.cols + c;
    const h = this.h;
    return ((h[i] * (1 - u) + h[i + 1] * u) * (1 - v) + (h[i + this.cols] * (1 - u) + h[i + this.cols + 1] * u) * v) / 20;
  }

  // Street level is only worth visiting where the finest scan and the paving are.
  walkable(x, z, margin = 0) {
    const [w, s, e, n] = this.streets;
    return x > w + margin && x < e - margin && -z > s + margin && -z < n - margin;
  }

  blocked(x, z) {
    if (!this.walkable(x, z)) return true;
    const c = Math.floor(x - this.west), r = Math.floor(-z - this.south);
    if (c < 0 || r < 0 || c >= this.width || r >= this.height) return true;
    return (this.walls[r * (this.width >> 3) + (c >> 3)] >> (c & 7) & 1) === 1;
  }

  // Marks a spot as solid, for things that were not there when the walls were surveyed.
  fill(x, z) {
    const c = Math.floor(x - this.west), r = Math.floor(-z - this.south);
    if (c >= 0 && r >= 0 && c < this.width && r < this.height) this.walls[r * (this.width >> 3) + (c >> 3)] |= 1 << (c & 7);
  }

  inside(x, z, margin = 0) {
    return x > this.west + margin && x < this.west + this.width - margin && -z > this.south + margin && -z < this.south + this.height - margin;
  }

  nearRoads(x, z, reach) {
    const y = -z, best = new Map(), R = Math.ceil(reach / 50), cx = Math.floor(x / 50), cy = Math.floor(y / 50);
    for (let gx = cx - R; gx <= cx + R; gx++) for (let gy = cy - R; gy <= cy + R; gy++) {
      for (const [id, n] of this.grid.get(gx * 4096 + gy) || []) {
        const [name, kind, pts] = this.roads[id];
        const [ax, ay] = pts[n], [bx, by] = pts[n + 1], dx = bx - ax, dy = by - ay;
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        const px = ax + t * dx, py = ay + t * dy, d = Math.hypot(px - x, py - y);
        if (d <= reach && (!best.has(name) || best.get(name).d > d)) best.set(name, { name, kind, d, x: px, z: -py, heading: Math.atan2(dx, dy) });
      }
    }
    return [...best.values()].sort((a, b) => a.d - b.d);
  }

  where(x, z) {
    const near = this.nearRoads(x, z, 90);
    if (!near.length || near[0].d > 40) return null;
    const cross = near.find((r) => r.name !== near[0].name && r.kind !== 'service');
    return { street: near[0].name, cross: cross ? cross.name : null, at: cross && cross.d < 14 };
  }

  nearestDrive(x, z) {
    for (const reach of [120, 400, 1500]) {
      const cost = (r) => r.d + ({ service: 90, residential: 30, living_street: 60 }[r.kind] || 0);
      const hits = this.nearRoads(x, z, reach).filter((r) => !['pedestrian', 'motorway', 'trunk'].includes(r.kind) && !this.blocked(r.x, r.z) && this.walkable(r.x, r.z, 30));
      if (hits.length) return hits.sort((a, b) => cost(a) - cost(b))[0];
    }
    return null;
  }
}
