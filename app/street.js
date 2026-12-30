// Street paving from the council's survey, tram rails, and the ground the car and the walker feel.
import * as THREE from 'three';

export async function unzip(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes.buffer;
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

// These shaders write screen colours directly, so the haze has to be converted before it is mixed in.
const FOG = /* glsl */`gl_FragColor.rgb = mix(gl_FragColor.rgb, sRGBTransferOETF(vec4(fogColor, 1.0)).rgb, smoothstep(fogNear, fogFar, vFogDepth));`;

const fogUniforms = () => THREE.UniformsUtils.clone(THREE.UniformsLib.fog);

export class Streets {
  constructor(base, cells, material) {
    this.base = base;
    this.cells = new Set(cells);
    this.material = material;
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

export async function loadRails(base) {
  const mat = new THREE.ShaderMaterial({
    uniforms: fogUniforms(), fog: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: /* glsl */`
      varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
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

// Heights, walls and street names: what the car and the walker feel.
export class Ground {
  static async load(base, info) {
    const [heights, walls, roads, decks] = await Promise.all([
      unzip(`${base}ground.bin`), unzip(`${base}walls.bin`), fetch(`${base}roads.json`).then((r) => r.json()),
      info.bridges ? unzip(`${base}bridges.bin`) : null,
    ]);
    return new Ground(info, new Int16Array(heights), new Uint8Array(walls), roads.roads, decks);
  }

  constructor({ west, south, width, height, step, streets }, h, walls, roads, decks) {
    Object.assign(this, { west, south, width, height, step, streets, h, walls, roads });
    this.cols = width / step;
    this.rows = height / step;
    for (let r = 0; r < this.rows; r++) for (let c = 1; c < this.cols; c++) h[r * this.cols + c] += h[r * this.cols + c - 1];
    if (decks) this.span(decks);
    this.gaps = [];                                                      // corners of the centre that the council's survey leaves to the suburbs
    this.grid = new Map();
    this.learn(0);
  }

  // Streets and railways on bridges: a second height over some spots, and the shapes to draw.
  span(buf) {
    const size = new DataView(buf).getUint32(0, true), { a } = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size))), get = (k, Type) => new Type(buf, 4 + size + a[k][1], a[k][2]);
    this.high = new Int16Array(this.cols * this.rows).fill(-32768);
    const runs = get('runs', Uint32Array), high = get('high', Int16Array);
    for (let k = 0, at = 0; k < runs.length; at += runs[k + 1], k += 2) this.high.set(high.subarray(at, at + runs[k + 1]), runs[k]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(get('pos', Float32Array), 3));
    g.setAttribute('color', new THREE.BufferAttribute(get('col', Uint8Array).map((c) => (c / 255) ** 2 * 255), 3, true));
    g.setIndex(new THREE.BufferAttribute(get('index', Uint32Array), 1));
    this.bridges = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));
    this.bridges.castShadow = this.bridges.receiveShadow = true;
  }

  // The bridge at a spot, unless it is over the head of someone at y.
  deck(x, z, y) {
    if (!this.high) return null;
    const fx = (x - this.west) / this.step, fy = (-z - this.south) / this.step, c = Math.floor(fx), r = Math.floor(fy), H = this.high;
    if (c < 1 || r < 1 || c > this.cols - 2 || r > this.rows - 2 || H[r * this.cols + c] === -32768) return null;
    // between the squares around it that are on the bridge too
    const i = Math.floor(fx - 0.5), j = Math.floor(fy - 0.5), u = fx - 0.5 - i, v = fy - 0.5 - j;
    let h = 0, w = 0;
    for (const [a, b, k] of [[i, j, (1 - u) * (1 - v)], [i + 1, j, u * (1 - v)], [i, j + 1, (1 - u) * v], [i + 1, j + 1, u * v]]) { const q = H[b * this.cols + a]; if (q !== -32768) { h += q * k; w += k; } }
    h /= 20 * w;
    return y !== undefined && h > y + 1.5 ? null : h;
  }

  learn(from) {
    this.roads.slice(from).forEach(([, , pts], k) => {
      const id = from + k;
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

  // The streets that were drawn one by one. Everything else is the suburbs' business, once they have loaded.
  paved(x, z) { const [w, s, e, n] = this.streets; return x > w && x < e && -z > s && -z < n && !this.gaps.some((g) => x > g[0] && x < g[2] && -z > g[1] && -z < g[3]); }

  // Someone standing at y may be on a bridge, with more ground below.
  heightAt(x, z, y) {
    return this.suburbs && !this.paved(x, z) ? this.suburbs.heightAt(x, z, y) : this.deck(x, z, y) ?? this.own(x, z);
  }

  // World coordinates throughout: x east, z south.
  own(x, z) {
    const fx = Math.min(Math.max((x - this.west) / this.step - 0.5, 0), this.cols - 1.001);
    const fy = Math.min(Math.max((-z - this.south) / this.step - 0.5, 0), this.rows - 1.001);
    const c = Math.floor(fx), r = Math.floor(fy), u = fx - c, v = fy - r, i = r * this.cols + c;
    const h = this.h;
    return ((h[i] * (1 - u) + h[i + 1] * u) * (1 - v) + (h[i + this.cols] * (1 - u) + h[i + this.cols + 1] * u) * v) / 20;
  }

  // Street level is only worth visiting where the paving is.
  walkable(x, z, margin = 0) {
    if (this.suburbs) return this.suburbs.within(x, z, margin) || this.paved(x, z);
    const [w, s, e, n] = this.streets;
    return x > w + margin && x < e - margin && -z > s + margin && -z < n - margin;
  }

  blocked(x, z, y) {
    if (this.suburbs && !this.paved(x, z)) return this.suburbs.blocked(x, z, y);
    if (!this.paved(x, z)) return true;
    if (this.high && y !== undefined) {
      if (this.deck(x, z, y) !== null) { if (y > this.own(x, z) + 1.5) return false; } else if (y - this.own(x, z) > 2.5) return true;      // the edge of a bridge
    }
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
    if (this.suburbs && this.suburbs.within(x, z, margin)) return true;
    return x > this.west + margin && x < this.west + this.width - margin && -z > this.south + margin && -z < this.south + this.height - margin;
  }

  nearRoads(x, z, reach) {
    const y = -z, best = new Map(), R = Math.ceil(reach / 50), cx = Math.floor(x / 50), cy = Math.floor(y / 50);
    for (let gx = cx - R; gx <= cx + R; gx++) for (let gy = cy - R; gy <= cy + R; gy++) {
      for (const [id, n] of this.grid.get(gx * 4096 + gy) || []) {
        const [name, kind, pts, , up] = this.roads[id];
        const [ax, ay] = pts[n], [bx, by] = pts[n + 1], dx = bx - ax, dy = by - ay;
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        const px = ax + t * dx, py = ay + t * dy, d = Math.hypot(px - x, py - y);
        if (d <= reach && (!best.has(name) || best.get(name).d > d)) best.set(name, { name, kind, d, x: px, z: -py, heading: Math.atan2(dx, dy), floor: up && up[n] + (up[n + 1] - up[n]) * t });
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

  // Whether a road passes a spot at the height someone is at, not over or under them.
  level(road, floor) { return floor === undefined || Math.abs((road.floor ?? this.heightAt(road.x, road.z)) - floor) < 3; }

  nearestDrive(x, z, floor) {
    for (const reach of [120, 400, 1500]) {
      const cost = (r) => r.d + ({ service: 90, residential: 30, living_street: 60 }[r.kind] || 0);
      const hits = this.nearRoads(x, z, reach).filter((r) => !['pedestrian', 'motorway', 'trunk'].includes(r.kind) && !this.blocked(r.x, r.z, r.floor) && this.walkable(r.x, r.z, 30) && this.level(r, floor));
      if (hits.length) return hits.sort((a, b) => cost(a) - cost(b))[0];
    }
    return null;
  }
}
