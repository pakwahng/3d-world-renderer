// Trees as simple solid shapes: a lumpy crown on a trunk up close, one round crown far off.
import * as THREE from 'three';
import { unzip } from './street.js';

const TINT = [['#6f8f3f', '#7d9a46', '#638339'], ['#8a9a66', '#7b8e5a', '#96a272'], ['#4c6f3a', '#557842', '#446535'], ['#7f9a4a', '#8aa250', '#74903f']];
const BARK = ['#8a7f6c', '#a89c8c', '#6b5a4a', '#85725c'];
const LIFT = [0.3, 0.42, 0.16, 0.7];
function random(seed) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }

function join(parts) {
  const pos = [], nor = [];
  for (const g of parts) { const n = g.index ? g.toNonIndexed() : g; pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

function crown(kind) {
  const rnd = random(77 + kind * 31), parts = [];
  if (kind === 3) {
    for (let n = 0; n < 13; n++) {
      const a = n * 2.4, droop = n / 13 * 0.9, g = new THREE.BufferGeometry(), c = Math.cos(a), s = Math.sin(a), P = (r, y, w) => [c * r - s * w, y, s * r + c * w];
      const A = P(0, 0, 0), B = P(0.55, 0.32 - droop * 0.5, 0.15), C = P(0.55, 0.32 - droop * 0.5, -0.15), D = P(1.05, -0.15 - droop, 0), E = P(0.55, 0.40 - droop * 0.5, 0);
      g.setAttribute('position', new THREE.Float32BufferAttribute([A, E, B, B, E, D, A, C, E, C, D, E].flat(), 3)); g.computeVertexNormals(); parts.push(g);
    }
    return join(parts);
  }
  const lump = (x, y, z, r, squash) => {
    const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, a = rnd() * 6, b = rnd() * 6;
    for (let k = 0; k < p.count; k++) { const h = 1 + 0.12 * Math.sin(p.getX(k) * 4.1 + a) * Math.sin(p.getY(k) * 5.3 + b) + 0.07 * Math.sin(p.getZ(k) * 6.7 + a); p.setXYZ(k, x + p.getX(k) * r * h, y + p.getY(k) * r * squash * h, z + p.getZ(k) * r * h); }
    parts.push(g);
  };
  // clumps spread over an egg shape, smaller towards the edge
  const thin = kind === 1, n = thin ? 11 : 15;
  lump(0, 0, 0, thin ? 0.5 : 0.66, thin ? 0.8 : 1);
  for (let k = 0; k < n; k++) {
    const y = 1 - 1.75 * (k + 0.5) / n, a = k * 2.39996, d = Math.sqrt(Math.max(0, 1 - y * y)), out = (thin ? 0.7 : 0.62) + rnd() * 0.08;
    lump(Math.cos(a) * d * out, y * 0.66, Math.sin(a) * d * out, (thin ? 0.27 : 0.33) + rnd() * 0.1, 0.85);
  }
  return join(parts);
}

export class DrawnTrees {
  static async load(base) { return new DrawnTrees(new Float32Array(await unzip(`${base}trees.bin`))); }

  constructor(rows) {
    this.group = new THREE.Group();
    this.list = [];
    const w = new THREE.Vector3();
    for (let n = 0; n + 6 < rows.length; n += 7) {
      const [x, y, z, top, rad, trunk, kind] = rows.subarray(n, n + 7), rnd = random(n * 13 + 5), lift = LIFT[kind], high = top * (1 - lift) / 2, wide = kind === 3 ? Math.min(rad, 3.2) : rad * 1.02, turn = rnd() * 6.283;
      const leaves = new THREE.Matrix4().makeRotationY(turn).scale(w.set(wide, kind === 3 ? wide : high, wide)).setPosition(x, kind === 3 ? z + top - 1 : z + top - high, -y);
      const stem = new THREE.Matrix4().makeRotationY(turn).scale(w.set(Math.min(trunk, wide / 5) * 1.15, kind === 3 ? top - 1 : top * lift + high * 0.5, Math.min(trunk, wide / 5) * 1.15)).setPosition(x, z - 0.1, -y);
      const tint = new THREE.Color(TINT[kind][Math.floor(rnd() * 3)]).multiplyScalar(0.9 + rnd() * 0.2);
      this.list.push({ x, z: -y, kind, leaves, stem, tint, bark: new THREE.Color(BARK[kind]) });
    }
    const leaf = new THREE.MeshLambertMaterial({ flatShading: true, side: THREE.DoubleSide }), bark = new THREE.MeshLambertMaterial();
    const make = (g, m, n) => { const mesh = new THREE.InstancedMesh(g, m, n); mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.setColorAt(0, new THREE.Color()); this.group.add(mesh); return mesh; };
    const per = [0, 1, 2, 3].map((k) => this.list.filter((t) => t.kind === k).length);
    this.near = per.map((n, k) => make(crown(k), leaf, n));
    this.stems = make(new THREE.CylinderGeometry(0.7, 1.15, 1, 7, 1, true).translate(0, 0.5, 0), bark, this.list.length);
    this.mid = make(new THREE.IcosahedronGeometry(0.96, 1), leaf, this.list.length);
    this.far = make(new THREE.IcosahedronGeometry(1.02, 0), leaf, this.list.length);
    this.far.castShadow = false;
  }

  show(p, near, reach) {
    let far = 0, mid = 0, stems = 0;
    const n = [0, 0, 0, 0];
    for (const t of this.list) {
      const d = Math.hypot(t.x - p.x, t.z - p.z, p.y * 0.6);
      if (d > reach) continue;
      if (d < near) { const m = this.near[t.kind]; m.setMatrixAt(n[t.kind], t.leaves); m.setColorAt(n[t.kind]++, t.tint); }
      else if (t.kind === 3) continue;
      else if (d < near * 3.5) { this.mid.setMatrixAt(mid, t.leaves); this.mid.setColorAt(mid++, t.tint); }
      else { this.far.setMatrixAt(far, t.leaves); this.far.setColorAt(far++, t.tint); }
      if (d < near * 2.5) { this.stems.setMatrixAt(stems, t.stem); this.stems.setColorAt(stems++, t.bark); }
    }
    this.near.forEach((m, k) => { m.count = n[k]; }); this.far.count = far; this.mid.count = mid; this.stems.count = stems;
    for (const m of [...this.near, this.mid, this.far, this.stems]) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
  }
}
