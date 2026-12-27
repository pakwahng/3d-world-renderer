// Streets rebuilt from the council's surveyed paving, plus everything else drawn from vector data.
import * as THREE from 'three';

export async function unzip(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes.buffer;
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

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
    #include <fog_fragment>
  }`;

const fogUniforms = () => THREE.UniformsUtils.clone(THREE.UniformsLib.fog);

export class Streets {
  constructor(base, cells) {
    this.base = base;
    this.cells = new Set(cells);
    this.material = new THREE.ShaderMaterial({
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

function simpleMesh(buf) {
  const head = new DataView(buf);
  const count = head.getUint32(0, true), indices = head.getUint32(4, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, 8, count * 3), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, 8 + count * 12, indices), 1));
  return g;
}

// Wall quads carry their distance along the wall, worked out here in double precision, so window
// lines stay steady up close. Everything else is marked as roof with -1e6.
function wallMesh(buf) {
  const g = simpleMesh(buf), p = g.attributes.position.array, ix = g.index.array;
  const along = new Float32Array(p.length / 3).fill(-1e6), rise = new Float32Array(p.length / 3);
  for (let i = 0; i + 5 < ix.length; i += 3) {
    const b = ix[i];
    if (ix[i + 1] !== b + 1 || ix[i + 2] !== b + 2 || ix[i + 3] !== b + 2 || ix[i + 4] !== b + 1 || ix[i + 5] !== b + 3) continue;
    const ax = p[b * 3], az = p[b * 3 + 2], dx = p[b * 3 + 3] - ax, dz = p[b * 3 + 5] - az, len = Math.hypot(dx, dz) || 1;
    const start = (ax * dx + az * dz) / len;
    along[b] = along[b + 2] = start;
    along[b + 1] = along[b + 3] = start + len;
    rise[b + 2] = rise[b + 3] = 1;
    i += 3;
  }
  g.setAttribute('kind', new THREE.BufferAttribute(along, 1));
  g.setAttribute('rise', new THREE.BufferAttribute(rise, 1));
  g.computeVertexNormals();
  return g;
}

const WALL_VERT = PAVING_VERT.replace('varying float vKind;', 'varying float vKind; varying vec3 vN; attribute float rise; varying float vRise;').replace('vKind = kind;', 'vKind = kind; vN = normal; vRise = rise;');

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
        #include <fog_fragment>
      }`,
  });
  return new THREE.Mesh(simpleMesh(await unzip(`${base}rails.bin`)), mat);
}

export async function loadNewer(base) {
  const mat = new THREE.ShaderMaterial({
    uniforms: fogUniforms(), fog: true, side: THREE.DoubleSide,
    vertexShader: WALL_VERT,
    fragmentShader: /* glsl */`
      varying vec3 vWorld; varying float vKind; varying vec3 vN;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        vec3 n = normalize(vN);
        if (dot(n, cameraPosition - vWorld) < 0.0) n = -n;
        float sun = 0.5 + 0.5 * dot(n, normalize(vec3(0.55, 0.45, -0.7)));
        vec3 c = vec3(0.50, 0.52, 0.53);
        if (vKind > -9e5) {
          float u = vKind, v = vWorld.y;
          float fu = fwidth(u) + 1e-4, fv = fwidth(v) + 1e-4;
          float slab = smoothstep(1.3, 1.3 + fv, abs(fract(v / 3.3) - 0.5) * 3.3);
          float mullion = 1.0 - smoothstep(0.08, 0.08 + fu, abs(fract(u / 1.6) - 0.5) * 1.6);
          float far = clamp(1.6 - max(fu, fv), 0.0, 1.0);
          vec3 glass = mix(vec3(0.27, 0.34, 0.40), vec3(0.50, 0.58, 0.64), clamp(v / 260.0, 0.0, 1.0) * 0.6 + sun * 0.3);
          vec3 frame = vec3(0.60, 0.61, 0.60);
          c = mix(mix(glass, frame, 0.25), mix(glass, frame, clamp(slab + mullion * 0.45, 0.0, 1.0)), far);
        }
        gl_FragColor = vec4(c * mix(0.62, 1.12, sun), 1.0);
        #include <fog_fragment>
      }`,
  });
  return new THREE.Mesh(wallMesh(await unzip(`${base}newer.bin`)), mat);
}

// Fills the gaps under awnings, where the aerial scan has nothing: dark shopfronts set just behind
// the scanned walls, and a plain floor just below the scanned ground.
export async function loadBacking(base) {
  const [fronts, floor] = await Promise.all([unzip(`${base}fronts.bin`), unzip(`${base}floor.bin`)]);
  const shade = (vertexShader, body) => new THREE.ShaderMaterial({
    uniforms: fogUniforms(), fog: true, side: THREE.DoubleSide, vertexShader,
    fragmentShader: /* glsl */`
      varying vec3 vWorld; varying float vKind; ${body.includes('vRise') ? 'varying float vRise;' : ''}
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        vec3 c;
        ${body}
        gl_FragColor = vec4(c, 1.0);
        #include <fog_fragment>
      }`,
  });
  return [
    new THREE.Mesh(wallMesh(fronts), shade(WALL_VERT, /* glsl */`
      float u = vKind, v = vRise * 4.7 - 0.4;
      float wu = fwidth(u) + 1e-3, wv = fwidth(v) + 1e-3;
      float bay = abs(fract(u / 4.8) - 0.5) * 4.8, pane = abs(fract(u / 1.6) - 0.5) * 1.6;
      float tone = fract(sin(floor(u / 4.8 + 0.5) * 91.7) * 437.5);
      vec3 stone = mix(vec3(0.43, 0.44, 0.45), vec3(0.55, 0.51, 0.45), tone);
      // Glass picks up the pale street low down and goes dark under the awning.
      c = mix(vec3(0.42, 0.45, 0.47), vec3(0.22, 0.24, 0.26), smoothstep(0.4, 3.0, v)) * (0.85 + 0.3 * tone);
      c = mix(c, vec3(0.24, 0.25, 0.26), 1.0 - smoothstep(0.03, 0.03 + wu, pane));
      c = mix(c, stone, 1.0 - smoothstep(0.30, 0.30 + wu, bay));
      c = mix(c, stone * 0.8, 1.0 - smoothstep(0.45, 0.45 + wv, v));
      c = mix(c, stone, smoothstep(3.1, 3.1 + wv, v));`)),
    new THREE.Mesh(simpleMesh(floor), shade(PAVING_VERT.replace('attribute float kind;', '').replace('vKind = kind;', 'vKind = 0.0;'), 'c = vec3(0.36, 0.365, 0.36);')),
  ];
}

export async function loadTrunks(base) {
  const list = await (await fetch(`${base}trunks.json`)).json();
  const geo = new THREE.CylinderGeometry(0.72, 1, 1, 7, 1, true).translate(0, 0.5, 0);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0x5b5246 }), list.length);
  const m = new THREE.Matrix4(), tint = new THREE.Color();
  list.forEach(([x, y, z, r], n) => {
    m.makeScale(r, 4.4, r).setPosition(x, z - 0.2, -y);
    mesh.setMatrixAt(n, m);
    mesh.setColorAt(n, tint.setScalar(0.75 + ((n * 37) % 50) / 100));
  });
  return mesh;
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
