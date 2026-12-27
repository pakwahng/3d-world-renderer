// Street trees at their surveyed spots, sized from the scan. One draw call per kind for leaves and one for wood.
import * as THREE from 'three';
import { FOG, fogUniforms, unzip } from './street.js';

function random(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Four leaf sprays on one sheet: broadleaf (planes, elms), gum, dense evergreen, palm frond.
function leafSheet() {
  const c = document.createElement('canvas'), S = 512;
  c.width = c.height = S * 2;
  const g = c.getContext('2d'), rnd = random(7);
  const leaf = (x, y, len, wide, turn, light) => {
    g.save(); g.translate(x, y); g.rotate(turn);
    const v = Math.round(255 * light);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath(); g.moveTo(-len, 0); g.quadraticCurveTo(0, -wide, len, 0); g.quadraticCurveTo(0, wide, -len, 0); g.fill();
    g.restore();
  };
  const spray = (ox, oy, count, len, wide, hang) => {
    g.save(); g.beginPath(); g.rect(ox, oy, S, S); g.clip();
    for (let n = 0; n < count; n++) {
      const a = rnd() * 6.283, r = Math.pow(rnd(), 0.62) * S * (0.36 + 0.1 * Math.sin(a * 5 + ox)), k = n / count;
      leaf(ox + S / 2 + Math.cos(a) * r, oy + S / 2 + Math.sin(a) * r, len * (0.7 + rnd() * 0.6), wide * (0.7 + rnd() * 0.6),
        hang ? Math.PI / 2 + (rnd() - 0.5) * 1.1 : rnd() * 6.283, 0.42 + 0.36 * k + rnd() * 0.22);
    }
    g.restore();
  };
  spray(0, 0, 620, 19, 21, false);
  spray(S, 0, 560, 25, 8, true);
  spray(0, S, 1000, 14, 13, false);
  g.lineCap = 'round';
  for (let n = 0; n < 110; n++) {
    const t = n / 110, x = S + 12 + t * (S - 30), w = Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.12)) * S * 0.42;
    for (const s of [-1, 1]) {
      const v = Math.round(255 * (0.55 + rnd() * 0.4));
      g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 5;
      g.beginPath(); g.moveTo(x, S * 1.5); g.lineTo(x + w * 0.5, S * 1.5 + s * w); g.stroke();
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.anisotropy = 4;
  return map;
}

const SHAPES = [
  // cards, card size, how hollow, squash at the base
  { cards: 60, size: 0.86, seed: 3, sheet: [0, 0.5], lift: 0.3 },
  { cards: 40, size: 0.80, seed: 5, sheet: [0.5, 0.5], lift: 0.42 },
  { cards: 60, size: 0.78, seed: 11, sheet: [0, 0], lift: 0.18 },
  { palm: true, seed: 13, sheet: [0.5, 0], lift: 0.72 },
];

function crown(shape) {
  const rnd = random(shape.seed), pos = [], nor = [], uv = [], index = [];
  const quad = (o, a, b, n) => {
    const k = pos.length / 3, [u, v] = shape.sheet;
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(o.x + a.x * s + b.x * t, o.y + a.y * s + b.y * t, o.z + a.z * s + b.z * t);
      nor.push(n.x, n.y, n.z);
      uv.push(u + (s + 1) / 4, v + (t + 1) / 4);
    }
    index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  if (shape.palm) {
    for (let n = 0; n < 22; n++) {
      const a = n * 2.4, droop = (n / 22) * 1.5 - 0.75, out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), side = new THREE.Vector3(-out.z, 0, out.x);
      const dir = out.clone().multiplyScalar(Math.cos(droop)).setY(-Math.sin(droop));
      quad(dir.clone().multiplyScalar(0.5), dir.clone().multiplyScalar(0.5), side.multiplyScalar(0.24), new THREE.Vector3(out.x * 0.4, 0.8 - n / 30, out.z * 0.4));
    }
  } else {
    // Sprays sit on a lumpy shell, each facing roughly outwards, with a few inside to close it up.
    for (let n = 0; n < shape.cards; n++) {
      const y = 1 - 2 * (n + 0.5) / shape.cards, a = n * 2.39996, r = Math.sqrt(1 - y * y);
      const d = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), deep = n % 5 === 0 ? 0.25 : 0.62 + rnd() * 0.16;
      const face = d.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(1.1)).normalize();
      const s = new THREE.Vector3().crossVectors(face, Math.abs(face.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
      const t = new THREE.Vector3().crossVectors(s, face), half = shape.size * (0.42 + rnd() * 0.18);
      const o = d.clone().multiplyScalar(deep);
      if (o.y < -0.35) o.y = -0.35 + (o.y + 0.35) * 0.5;
      quad(o, s.multiplyScalar(half), t.multiplyScalar(-half), d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

// A trunk and a few limbs. Local x and z are in trunk widths up to y = 1, where the crown starts.
function wood(limbs) {
  const pos = [], nor = [], index = [];
  const tube = (from, to, r1, r2, sides) => {
    const k = pos.length / 3, d = to.clone().sub(from).normalize();
    const s = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0.3, 0.1, 1)).normalize(), t = new THREE.Vector3().crossVectors(d, s);
    for (const [c, r] of [[from, r1], [to, r2]]) for (let n = 0; n < sides; n++) {
      const a = n / sides * 6.283, o = s.clone().multiplyScalar(Math.cos(a)).addScaledVector(t, Math.sin(a));
      pos.push(c.x + o.x * r, c.y + o.y * r * 0.1, c.z + o.z * r); nor.push(o.x, o.y, o.z);
    }
    for (let n = 0; n < sides; n++) { const m = (n + 1) % sides; index.push(k + n, k + m, k + sides + n, k + m, k + sides + m, k + sides + n); }
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  tube(V(0, -0.1, 0), V(0, 0.12, 0), 1.35, 1, 7);
  tube(V(0, 0.12, 0), V(0, 1.05, 0), 1, 0.72, 7);
  for (let n = 0; n < limbs; n++) { const a = n * 1.57 + 0.4; tube(V(0, 0.92, 0), V(Math.cos(a) * 5.5, 1.62 + 0.12 * (n % 2), Math.sin(a) * 5.5), 0.55, 0.2, 5); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(index);
  return g;
}

const VERT = /* glsl */`
  attribute vec3 tint;
  varying vec2 vUv; varying vec3 vN; varying vec3 vTint; varying float vUp;
  #include <fog_pars_vertex>
  void main() {
    vec4 w = instanceMatrix * vec4(position, 1.0);
    vN = normalize(mat3(instanceMatrix) * normal);
    vTint = tint; vUp = position.y;
    #ifdef LEAF
      vUv = uv;
    #endif
    vec4 mvPosition = viewMatrix * w;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const TINTS = [
  [[0.29, 0.37, 0.15], [0.25, 0.34, 0.14], [0.34, 0.38, 0.16]],
  [[0.36, 0.42, 0.26], [0.31, 0.38, 0.22], [0.41, 0.44, 0.28]],
  [[0.22, 0.34, 0.15], [0.19, 0.30, 0.15], [0.26, 0.37, 0.15]],
  [[0.34, 0.43, 0.18], [0.38, 0.44, 0.20], [0.30, 0.40, 0.17]],
];
const BARK = [[0.50, 0.47, 0.39], [0.60, 0.56, 0.50], [0.36, 0.31, 0.26], [0.44, 0.37, 0.29]];

export class Trees {
  static async load(base) { return new Trees(new Float32Array(await unzip(`${base}trees.bin`))); }

  constructor(rows) {
    this.group = new THREE.Group();
    const cells = new Map(), per = [0, 0, 0, 0];
    for (let n = 0; n + 6 < rows.length; n += 7) {
      const [x, y, z, top, rad, trunk, kind] = rows.subarray(n, n + 7);
      const a = Math.floor((x + 2000) / 125), d = Math.floor((y - 250) / 125);
      const key = `${12 + Math.floor(a / 4)}_${12 + Math.floor(d / 4)}_${((a % 4) + 4) % 4}_${((d % 4) + 4) % 4}`;
      if (!cells.has(key)) cells.set(key, []);
      const rnd = random(n * 13 + 5), shade = 0.88 + rnd() * 0.24, jitter = (c) => c * shade * (0.97 + rnd() * 0.06), tint = TINTS[kind][Math.floor(rnd() * 3)].map(jitter), spin = rnd() * 6.283;
      const lift = SHAPES[kind].lift, high = top * (1 - lift) / 2, m = new THREE.Matrix4(), w = new THREE.Matrix4();
      const wide = kind === 3 ? Math.min(rad, 3.4) : rad;
      // The shell of leaves reaches about 1.05 out from its centre.
      m.makeRotationY(spin).scale(new THREE.Vector3(wide / 1.0, kind === 3 ? wide : high / 1.0, wide / 1.0)).setPosition(x, kind === 3 ? z + top - wide * 0.4 : z + top - high, -y);
      const stem = kind === 3 ? top - wide * 0.4 : top * lift + high * 0.35, r = Math.min(trunk, wide / 5);
      w.makeRotationY(spin * 3).scale(new THREE.Vector3(r, stem, r)).setPosition(x, z - 0.1, -y);
      cells.get(key).push({ kind, m, w, tint, bark: BARK[kind].map(jitter) });
      per[kind]++;
    }
    this.cells = cells;
    const material = (leaf, map) => new THREE.ShaderMaterial({
      defines: leaf ? { LEAF: '' } : {}, uniforms: { ...fogUniforms(), map: { value: map } }, fog: true,
      side: leaf ? THREE.DoubleSide : THREE.FrontSide, alphaToCoverage: leaf, vertexShader: VERT,
      fragmentShader: /* glsl */`
        uniform sampler2D map;
        varying vec2 vUv; varying vec3 vN; varying vec3 vTint; varying float vUp;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          vec3 n = normalize(vN);
          float sun = clamp(0.5 + 0.62 * dot(n, normalize(vec3(0.55, 1.0, -0.7))), 0.0, 1.0);
          float a = 1.0; vec3 c;
          #ifdef LEAF
            vec4 t = texture2D(map, vUv);
            // Sharpen the edge to about a pixel, so far-off crowns stay full and near leaves stay crisp.
            a = clamp((t.a - 0.35) / max(fwidth(t.a), 0.02) + 0.5, 0.0, 1.0);
            if (a < 0.1) discard;
            float l = t.r / max(t.a, 0.35);
            c = vTint * (0.45 + l * 0.95) * mix(0.5, 1.25, sun);
            c += vec3(0.035, 0.035, 0.0) * sun * l;
          #else
            c = vTint * mix(0.55, 1.05, sun) * mix(1.0, 0.6, smoothstep(0.7, 1.1, vUp));
          #endif
          gl_FragColor = vec4(c, a);
          ${FOG}
        }`,
    });
    const leaf = material(true, leafSheet()), bark = material(false, null);
    this.sets = [];
    per.forEach((count, kind) => {
      if (!count) return;
      const make = (geometry, mat) => {
        const mesh = new THREE.InstancedMesh(geometry, mat, count);
        geometry.setAttribute('tint', new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3));
        mesh.count = 0;
        mesh.frustumCulled = false;
        this.group.add(mesh);
        return mesh;
      };
      this.sets.push({ kind, leaves: make(crown(SHAPES[kind]), leaf), stems: make(wood(kind === 3 ? 0 : 4), bark) });
    });
  }

  // Only cells showing the finest scan have had their blurred trees taken out, so only those get new ones.
  show(names) {
    for (const { kind, leaves, stems } of this.sets) {
      let n = 0;
      for (const name of names) for (const t of this.cells.get(name) || []) {
        if (t.kind !== kind) continue;
        leaves.setMatrixAt(n, t.m); stems.setMatrixAt(n, t.w);
        leaves.geometry.attributes.tint.setXYZ(n, ...t.tint); stems.geometry.attributes.tint.setXYZ(n, ...t.bark);
        n++;
      }
      for (const mesh of [leaves, stems]) { mesh.count = n; mesh.instanceMatrix.needsUpdate = true; mesh.geometry.attributes.tint.needsUpdate = true; }
    }
  }
}
