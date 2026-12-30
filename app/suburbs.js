// Everything outside the drawn city, in 1 km squares. Each square shows street blocks from afar, plain boxes closer,
// and houses, roads and trees up close, and lets go of each level again as you move away.
import * as THREE from 'three';
import { unzip } from './street.js';
import { lit, inject, WALLS, NOISE, PANES } from './drawn.js';

const hex = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
const S = 25;

const LAND = (paint, lot) => {
  const pick = [...paint, lot].map((c, k) => `${k ? 'else ' : ''}if (k == ${k}) c = vec3(${c.map((v) => (v / 255).toFixed(3))});`).join(' ');
  return inject(lit({
    vertex: 'attribute float kind;', vars: 'varying float vKind;', carry: 'vKind = kind;', turn: 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);',
    settings: { side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 },
    body: /* glsl */`
      vec2 p = vWorld.xz; int k = int(vKind + 0.5); vec3 c = vec3(0.5); float away = distance(cameraPosition, vWorld), broad = noise(p * 0.12) - 0.5;
      ${pick}
      if (k == 10 || k == 11) c = mix(c, vec3(${paint[9].map((v) => (v / 255).toFixed(3))}), smoothstep(90.0, 260.0, away));
      else if (k == 1 || k == 2 || k == 3 || k == 7) c *= 1.0 + broad * 0.08 + (noise(p * 1.7) - 0.5) * 0.10 * smoothstep(120.0, 20.0, away);
      else if (k == 8 || k == 5) { vec2 s = slabs(p, vec2(1.8, 1.8), 0.01); c += broad * 0.02 - s.x * 0.06; }
      else c *= 1.0 + broad * 0.05;
      diffuseColor.rgb = c * c;
      if (k == 0) { vec3 eye = normalize(vWorld - cameraPosition); float calm = smoothstep(300.0, 30.0, away);
        vec3 n = normalize(vec3((noise(p * 0.35) - 0.5) * 0.10 * calm, 1.0, (noise(p * 0.35 + 17.0) - 0.5) * 0.10 * calm));
        vec3 back = reflect(eye, n); back.y = max(back.y, 0.3); mirror = skyline(back); shine = 0.10 + 0.65 * pow(1.0 - abs(eye.y), 3.0); }`,
  }), NOISE).material;
};

// The painted picture of the ground, with a sheen where it is water blue.
const PICTURE = (map) => lit({
  body: /* glsl */`
    vec3 eye = normalize(vWorld - cameraPosition); float wet = smoothstep(0.045, 0.075, diffuseColor.b - diffuseColor.r);
    mirror = skyline(vec3(eye.x, max(-eye.y, 0.3), eye.z)); shine = wet * (0.10 + 0.65 * pow(1.0 - abs(eye.y), 3.0));`,
  settings: { map },
}).material;

const BOXES = () => lit({
  vertex: 'attribute vec4 spot; attribute vec3 size; attribute float foot; attribute vec3 wall; attribute vec3 roof;', vars: 'varying vec3 vWall; varying vec3 vRoof;', carry: 'vWall = wall; vRoof = roof;',
  turn: 'vec2 way = vec2(cos(size.z), sin(size.z)); vec3 objectNormal = vec3(normal.x * way.x + normal.z * way.y, normal.y, -normal.x * way.y + normal.z * way.x);',
  place: 'vec2 way2 = vec2(cos(size.z), sin(size.z)), at = position.xz * size.xy * 2.0; vec3 transformed = vec3(spot.x + at.x * way2.x + at.y * way2.y, position.y > 0.0 ? spot.z + spot.w : foot, -spot.y - at.x * way2.y + at.y * way2.x);',
  body: 'vec3 c = vFace.y > 0.5 ? vRoof : vWall * 0.88; diffuseColor.rgb = c * c;',
});

// Detailed houses: courses of brick, rows of tiles and seams in metal, which fade out with distance.
const SKIN = () => lit({
  vertex: 'attribute vec3 skin;', vars: 'varying vec3 vSkin;', carry: 'vSkin = skin;', settings: { vertexColors: true, side: THREE.DoubleSide },
  body: /* glsl */`
    vec3 c = vColor.rgb; c *= c; vec2 p = vSkin.xy, w = fwidth(p) * 0.7 + 1e-4; int k = int(vSkin.z + 0.5); float close = 1.0 - smoothstep(0.02, 0.10, max(w.x, w.y));
    if (k == 1) { float row = floor(p.y / 0.086), x = p.x + 0.12 * mod(row, 2.0); float joint = max(bar(p.y, 0.086, 0.0, 0.011, w.y), bar(x, 0.24, 0.0, 0.011, w.x)); c *= mix(1.0, 0.90 + 0.22 * hash(vec2(row, floor(x / 0.24))), close); c = mix(c, vec3(0.50, 0.47, 0.42), joint * 0.45 * close); }
    else if (k == 2) { float row = floor(p.y / 0.34); c *= 1.0 - 0.34 * bar(p.y, 0.34, 0.0, 0.07, w.y) - 0.16 * bar(p.x, 0.30, 0.0, 0.08, w.x); c *= mix(1.0, 0.92 + 0.16 * hash(vec2(row, floor(p.x / 0.3))), close); }
    else if (k == 3) c *= 1.0 - 0.18 * bar(p.x, 0.62, 0.0, 0.05, w.x);
    else if (k == 4) c *= 1.0 - 0.28 * bar(p.y, 0.17, 0.0, 0.022, w.y);
    else if (k == 5) c *= 1.0 - 0.16 * max(bar(p.x, 3.0, 0.0, 0.04, w.x), bar(p.y, 3.0, 0.0, 0.04, w.y));
    diffuseColor.rgb = c;`,
});

export class Suburbs {
  static async load(scene, base, tiles, small) {
    const at = `${base}suburbs/`, [res, buf, spans] = await Promise.all([fetch(`${at}index.json`), unzip(`${at}land.bin`), unzip(`${at}decks.bin`)]);
    if (!res.ok) throw new Error(`suburbs/index.json returned ${res.status}`);
    return new Suburbs(scene, at, await res.json(), buf, spans, tiles, small);
  }

  constructor(scene, base, info, buf, spans, tiles, small) {
    Object.assign(this, { base, info, tiles, small, reach: info.reach, jobs: new Map(), next: 0, running: 0, view: 5000, changed: false });
    const n = new DataView(buf).getUint32(0, true), q = new Uint8Array(buf, 8), z = new Float32Array(n * n), above = new Int32Array(n);
    // each height is stored as its difference from what the three neighbours before it suggest
    for (let r = 0, k = 0; r < n; r++) for (let c = 0, run = 0; c < n; c++, k++) { run += (q[k] | q[n * n + k] << 8) << 16 >> 16; above[c] += run; z[k] = above[c] / 20; }
    this.land = { n, half: info.half, z };
    this.group = new THREE.Group();
    scene.add(this.group);
    this.cells = new Map(info.cells.map(([i, j]) => [`${i}_${j}`, { i, j, key: `${i}_${j}`, levels: {}, asked: {} }]));
    // far-off shapes come 4 km at a time
    this.regions = new Map();
    for (const c of this.cells.values()) {
      const a = Math.floor(c.i / 4), b = Math.floor(c.j / 4), key = `${a}_${b}`;
      if (!this.regions.has(key)) this.regions.set(key, { key, a, b, cells: [], set: null, asked: false });
      c.region = this.regions.get(key); c.region.cells.push(c);
    }
    // how high each bridge stands, square by square
    const size = new DataView(spans).getUint32(0, true), decks = {};
    for (const [k, [, at, count]] of Object.entries(JSON.parse(new TextDecoder().decode(new Uint8Array(spans, 4, size))).a)) decks[k] = new Int16Array(spans, 4 + size + at, count);
    const look = { decks, hole: info.hole, gaps: info.gaps || [], walls: info.walls.map(hex), roofs: info.roofs.map(hex), paint: info.paint, lot: info.lot };
    this.workers = Array.from({ length: small ? 1 : 2 }, () => {
      const w = new Worker(new URL('./suburbs-worker.js', import.meta.url));
      w.postMessage({ land: this.land, look });
      w.onmessage = ({ data }) => { const job = this.jobs.get(data.id); this.jobs.delete(data.id); if (data.error) job.fail(new Error(data.error)); else job.done(data.out); };
      w.onerror = () => { for (const [k, job] of this.jobs) if (job.w === w) { this.jobs.delete(k); job.fail(new Error('The suburbs worker stopped')); } };
      return w;
    });
    const walls = WALLS(), box = BOXES();
    this.ink = {
      land: LAND(info.paint, info.lot), walls: walls.material, wallShade: walls.depth, box: box.material, boxShade: box.depth,
      lot: inject(lit({ body: `float broad = noise(vWorld.xz * 0.05) - 0.5; vec3 c = vec3(${info.lot.map((v) => (v / 255).toFixed(3))}) * (1.0 + broad * 0.10 + (noise(vWorld.xz * 0.7) - 0.5) * 0.06); diffuseColor.rgb = c * c;` }), NOISE).material,
      flat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }),
      leaf: new THREE.MeshLambertMaterial({ flatShading: true }), bark: new THREE.MeshLambertMaterial({ color: 0x75675a }),
    };
    this.wall = new THREE.BufferGeometry();
    this.wall.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3)); this.wall.setIndex([0, 1, 2, 0, 2, 3]);
    this.box = new THREE.BoxGeometry(1, 1, 1);
    this.box.setIndex([...this.box.index.array].filter((_, k) => k < 18 || k > 23));                    // no underside
    this.crown = [new THREE.IcosahedronGeometry(1, 1), new THREE.IcosahedronGeometry(1.04, 0)];
    this.stem = new THREE.CylinderGeometry(0.8, 1.2, 1, 5, 1, true).translate(0, 0.5, 0);
  }

  ask(level, url, cell, w, plot) {
    return new Promise((done, fail) => {
      const id = this.next++;
      w ||= this.workers[id % this.workers.length];
      this.jobs.set(id, { done, fail, w });
      w.postMessage({ id, level, url: url && new URL(url, document.baseURI).href, cell, plot });
    });
  }

  picture(url) {
    return new THREE.TextureLoader().loadAsync(url).then((map) => { map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; return map; });
  }

  // ---- turning worker results into meshes ----
  mesh(set, geometry, material, { casts = false, takes = true, order = 0, sphere } = {}) {
    const m = new THREE.Mesh(geometry, material);
    if (sphere) geometry.boundingSphere = sphere; else geometry.computeBoundingSphere();
    m.castShadow = casts; m.receiveShadow = takes; m.renderOrder = order; set.add(m);
    return m;
  }

  shape(arrays, index) {
    const g = new THREE.BufferGeometry();
    for (const [k, [a, size, norm]] of Object.entries(arrays)) g.setAttribute(k, new THREE.BufferAttribute(a, size, !!norm));
    if (index) g.setIndex(new THREE.BufferAttribute(index, 1));
    return g;
  }

  tones(bytes) { return bytes.map((c) => Math.round((c / 255) ** 2 * 255)); }                          // as the shaders do it

  start(cell) { const set = new THREE.Group(); set.position.set(cell.i * 1000, 0, -cell.j * 1000); set.visible = false; return set; }

  floor(set, t, material) { this.mesh(set, this.shape({ position: [t.pos, 3], normal: [t.nor, 3], uv: [t.uv, 2] }, t.index), material, { order: -2 }); }

  around(cell) { const c = this.land, z = c.z[Math.round((cell.j * 1000 + 500 + c.half) / S) * c.n + Math.round((cell.i * 1000 + 500 + c.half) / S)]; return new THREE.Sphere(new THREE.Vector3(500, z + 60, -500), 800); }

  wood(set, cell, t, near) {
    if (!t) return;
    const n = t.tone.length / 3, make = (g, m, matrix, casts) => { const mesh = new THREE.InstancedMesh(g, m, 0); mesh.instanceMatrix = new THREE.InstancedBufferAttribute(matrix, 16); mesh.count = n; mesh.boundingSphere = this.around(cell); mesh.castShadow = casts; mesh.receiveShadow = near; set.add(mesh); return mesh; };
    make(this.crown[near ? 0 : 1], this.ink.leaf, t.crown, near).instanceColor = new THREE.InstancedBufferAttribute(t.tone, 3);
    if (near) make(this.stem, this.ink.bark, t.stem, true);
  }

  near(cell, d) {
    const set = this.start(cell), ink = this.ink;
    this.floor(set, d.terrain, ink.lot);
    this.mesh(set, this.shape({ position: [d.ground.pos, 3], kind: [d.ground.kind, 1] }, d.ground.index), ink.land, { order: -1 });
    const plain = (h, set, sphere) => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = this.wall.index; g.setAttribute('position', this.wall.attributes.position);
      for (const [k, size, norm] of [['ends', 4], ['span', 3], ['paint', 4, true], ['tint', 4, true], ['about', 2]]) g.setAttribute(k, new THREE.InstancedBufferAttribute(h[k], size, !!norm));
      g.instanceCount = h.ends.length / 4;
      this.mesh(set, g, ink.walls, { casts: true, sphere }).customDepthMaterial = ink.wallShade;
      this.mesh(set, this.shape({ position: [h.roof, 3], color: [this.tones(h.tiles), 3, true] }), ink.flat, { casts: true });
    };
    if (d.houses) plain(d.houses, set, this.around(cell));
    // Plots with detailed houses show plain ones until someone is close.
    cell.plots = d.plots && d.plots.map(({ k, houses, always }) => {
      const p = { k, always, x: cell.i * 1000 + (k - 1) % 5 * 200 + 100, y: cell.j * 1000 + Math.floor((k - 1) / 5) * 200 + 100, plain: new THREE.Group(), fine: null, asked: false };
      const sphere = this.around(cell); sphere.center.x += p.x - cell.i * 1000 - 500; sphere.center.z -= p.y - cell.j * 1000 - 500; sphere.radius = 260;
      if (houses) plain(houses, p.plain, sphere);
      set.add(p.plain);
      return p;
    });
    if (d.bridges) this.mesh(set, this.shape({ position: [d.bridges.pos, 3], color: [this.tones(d.bridges.col), 3, true] }), ink.flat, { casts: true });
    this.wood(set, cell, d.trees, true);
    cell.solid = d.solid;
    cell.decks = this.decks(cell, d.bridges);
    this.onroads?.(cell, d.roads, d.bridges ? d.bridges.list : []);
    return set;
  }

  // ---- detailed houses, one plot of 200 m at a time ----
  async detail(cell, p) {
    p.asked = true; this.running++;
    try {
      const d = await this.ask('fine', null, [cell.i, cell.j], cell.worker, p.k);
      if (!cell.plots || !cell.plots.includes(p) || !p.asked) return;
      const set = p.fine = new THREE.Group(), s = d.solid, g = d.glass, near = cell.levels.near;
      if (s.index.length) this.mesh(set, this.shape({ position: [s.pos, 3], normal: [s.nor, 3, true], color: [s.col, 3, true], skin: [s.skin, 3] }, s.index), this.ink.skin ||= SKIN().material, { casts: true });
      if (g) this.mesh(set, this.shape({ position: [g.pos, 3], normal: [g.nor, 3, true], color: [this.tones(g.col), 3, true], cell: [g.cell, 2], pane: [g.pane, 2], look: [g.look, 3] }, g.index), this.ink.panes ||= Object.assign(PANES().material, { side: THREE.DoubleSide }));
      for (const q of d.signs) set.add(this.board(...q));
      near.add(set); p.plain.visible = false; this.changed = true;
    } catch (e) { console.warn(e); p.asked = false; } finally { this.running--; this.stale = true; }
  }

  bare(p) {
    p.asked = false; p.plain.visible = true;
    if (!p.fine) return;
    p.fine.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); if (m.material.map) { m.material.map.dispose(); m.material.dispose(); } } });
    p.fine.removeFromParent(); p.fine = null; this.changed = true;
  }

  // A shop's name on a board.
  board(text, x, y, z, ax, az, w, h, ink, back) {
    const c = document.createElement('canvas'), tall = 64, t = c.getContext('2d'); c.height = tall; c.width = Math.min(1024, Math.round(tall * w / h));
    t.fillStyle = back; t.fillRect(0, 0, c.width, tall); t.fillStyle = ink; t.textAlign = 'center'; t.textBaseline = 'middle'; t.font = '600 42px "Barlow Condensed", sans-serif'; t.fillText(text, c.width / 2, tall / 2 + 2, c.width - 16);
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide }));
    m.position.set(x - az * 0.45, y, z + ax * 0.45); m.rotation.y = Math.atan2(-az, ax);
    return m;
  }

  mid(cell, d, map) {
    const set = this.start(cell);
    this.floor(set, d.terrain, PICTURE(map));
    if (d.boxes) {
      const b = d.boxes, g = new THREE.InstancedBufferGeometry();
      g.index = this.box.index; g.setAttribute('position', this.box.attributes.position); g.setAttribute('normal', this.box.attributes.normal);
      for (const [k, size, norm] of [['spot', 4], ['size', 3], ['foot', 1], ['wall', 3, true], ['roof', 3, true]]) g.setAttribute(k, new THREE.InstancedBufferAttribute(b[k], size, !!norm));
      g.instanceCount = b.spot.length / 4;
      this.mesh(set, g, this.ink.box, { casts: true, sphere: this.around(cell) }).customDepthMaterial = this.ink.boxShade;
    }
    this.wood(set, cell, d.trees, false);
    return set;
  }

  // While all of a region is far away it is drawn in one go. As squares come close, the rest are drawn one by one from the same numbers.
  far(region, d, map) {
    const set = new THREE.Group(), whole = new THREE.Group(), ink = PICTURE(map);
    set.position.set(region.a * 4000, 0, -region.b * 4000); set.add(whole);
    const land = this.shape({ position: [d.land.pos, 3], normal: [d.land.nor, 3], uv: [d.land.uv, 2] }, d.land.index), built = d.built && this.shape({ position: [d.built.pos, 3], color: [this.tones(d.built.col), 3, true] });
    const some = (g, [from, n]) => { const p = new THREE.BufferGeometry(); for (const k in g.attributes) p.setAttribute(k, g.attributes[k]); p.setIndex(g.index); p.setDrawRange(from, n); return p; };
    this.mesh(whole, land, ink, { order: -2 });
    if (built) this.mesh(whole, built, this.ink.flat);
    region.cells.forEach((c, k) => {
      const part = new THREE.Group(), sphere = this.around(c), { land: l, built: b } = d.parts[k];
      sphere.center.x += (c.i - region.a * 4) * 1000; sphere.center.z -= (c.j - region.b * 4) * 1000;
      this.mesh(part, some(land, l), ink, { order: -2, sphere });
      if (b) this.mesh(part, some(built, b), this.ink.flat, { sphere });
      part.visible = false; c.levels.far = part; set.add(part);
    });
    region.whole = whole;
    return set;
  }

  // ---- loading and letting go ----
  async fetch(cell, level) {
    if (cell.asked[level]) return cell.asked[level];
    const url = `${this.base}${level}/${cell.key}`;
    this.running++;
    const worker = this.workers[Math.abs(cell.i + cell.j) % this.workers.length];
    if (level === 'near') cell.worker = worker;
    const job = (async () => {
      const [d, map] = await Promise.all([this.ask(level, `${url}.bin`, [cell.i, cell.j], level === 'near' ? worker : null), level === 'mid' ? this.picture(`${url}.webp`) : null]);
      const set = this[level](cell, d, map);
      cell.levels[level] = set; this.group.add(set); this.changed = true;
      this.settle(cell);
    })();
    // Everyone who asks for this square shares one promise. It never fails: a square that did not come is asked for again shortly.
    return cell.asked[level] = job
      .catch((e) => { console.warn(e); setTimeout(() => { delete cell.asked[level]; this.stale = true; }, 4000); })
      .finally(() => { this.running--; this.stale = true; });
  }

  async outline(region) {
    region.asked = true;
    this.running++;
    try {
      const [d, map] = await Promise.all([this.ask('far', `${this.base}far/${region.key}.bin`, region.cells.map((c) => [c.i, c.j])), this.picture(`${this.base}far/${region.key}.webp`)]);
      region.set = this.far(region, d, map); this.group.add(region.set);
      for (const c of region.cells) this.settle(c);
      this.join(region);
      this.changed = true;
    } catch (e) { console.warn(e); setTimeout(() => { region.asked = false; this.stale = true; }, 4000); } finally { this.running--; this.stale = true; }
  }

  forget(region) {
    region.set.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); if (m.material.map) { m.material.map.dispose(); m.material.dispose(); } } });
    this.group.remove(region.set);
    for (const c of region.cells) delete c.levels.far;
    region.set = region.whole = null; region.asked = false; this.changed = true;
  }

  join(region) {
    if (!region.set) return;
    const all = region.cells.every((c) => c.shown === 'far');
    region.whole.visible = all;
    for (const c of region.cells) c.levels.far.visible = !all && c.shown === 'far';
  }

  drop(cell, level) {
    const set = cell.levels[level];
    if (!set || (level === 'near' && cell.held)) return;
    if (level === 'near' && cell.plots) { for (const p of cell.plots) this.bare(p); cell.plots = null; cell.worker.postMessage({ drop: [cell.i, cell.j] }); }
    set.traverse((m) => {
      if (!m.isMesh) return;
      if (m.isInstancedMesh) m.dispose();
      else { if (m.geometry.isInstancedBufferGeometry) { m.geometry.index = null; m.geometry.deleteAttribute('position'); if (m.geometry.attributes.normal) m.geometry.deleteAttribute('normal'); } m.geometry.dispose(); }
      if (m.material.map && level === 'mid') { m.material.map.dispose(); m.material.dispose(); }
    });
    this.group.remove(set);
    delete cell.levels[level]; delete cell.asked[level];
    cell.shown = null;
    if (level === 'near') { cell.solid = cell.decks = null; }
  }

  settle(cell) {
    const order = [['near', 'mid', 'far'], ['mid', 'far', 'near'], ['far', 'mid', 'near']][cell.want ?? 2], best = order.find((l) => cell.levels[l]) || null;
    if (best === cell.shown) return;
    for (const l of ['near', 'mid']) if (cell.levels[l]) cell.levels[l].visible = l === best;
    cell.shown = best; this.join(cell.region); this.changed = true;
  }

  rings() { const k = this.tiles.ease * Math.min(this.tiles.quality, 1.4); return [(this.small ? 420 : 620) * k, (this.small ? 1700 : 2600) * k]; }

  away(cell, p) {
    const x = Math.max(cell.i * 1000 - p.x, 0, p.x - cell.i * 1000 - 1000), y = Math.max(cell.j * 1000 + p.z, 0, -p.z - cell.j * 1000 - 1000);
    return Math.hypot(x, y, Math.max(p.y - this.level(p.x, p.z) - 60, 0));
  }

  update(camera) {
    const p = camera.position, [near, mid] = this.rings();
    if (!this.at || this.at.distanceTo(p) > 25 || this.ring !== near || this.stale || Math.abs(this.seen - this.view) > 400) {
      this.at = (this.at || new THREE.Vector3()).copy(p); this.ring = near; this.seen = this.view; this.stale = false;
      const queue = [];
      for (const c of this.cells.values()) {
        const d = c.d = this.away(c, p);
        c.want = d < near ? 0 : d < mid ? 1 : 2;
        // a wider ring for letting go than for loading, so hovering on a line does not load the same square twice
        if (d > near * 1.5 + 60) this.drop(c, 'near');
        if (d > mid * 1.35 + 60) this.drop(c, 'mid');
        if (c.want === 0 && !c.asked.near) queue.push([d, c, 'near']);
        if (c.want === 1 && !c.asked.mid) queue.push([d + 300, c, 'mid']);
        this.settle(c);
        if (c.plots) for (const q of c.plots) {
          const e = Math.hypot(Math.max(Math.abs(p.x - q.x) - 100, 0), Math.max(Math.abs(-p.z - q.y) - 100, 0), Math.max(p.y - this.level(p.x, p.z) - 40, 0));
          if ((q.always || e < near * 0.55) && !q.asked) queue.push([e, c, q]);
          else if (!q.always && e > near * 0.75 + 30 && q.asked) this.bare(q);
        }
      }
      for (const g of this.regions.values()) {
        const d = Math.min(...g.cells.map((c) => c.d));
        if (!g.asked && d < this.view) queue.push([d < near ? 0 : d * 0.5, g]);
        else if (g.set && d > this.view * 1.3 + 1000) this.forget(g);
      }
      this.queue = queue.sort((a, b) => a[0] - b[0]);
    }
    while (this.queue.length && this.running < (this.small ? 3 : 6)) { const [, c, level] = this.queue.shift(); if (!level) { if (!c.asked) this.outline(c); } else if (level.k) { if (!level.asked && c.plots && c.plots.includes(level)) this.detail(c, level); } else if (!c.asked[level]) this.fetch(c, level); }
    this.busy = this.running > 0 || this.queue.length > 0;
  }

  // Loads the streets around a spot, so that someone can be put down there.
  async ensure(x, z) {
    const near = [...this.cells.values()].filter((c) => x > c.i * 1000 - 60 && x < c.i * 1000 + 1060 && -z > c.j * 1000 - 60 && -z < c.j * 1000 + 1060);
    // The camera is still somewhere else, so the squares that come first must not be let go while the others load.
    for (const c of near) c.held = (c.held || 0) + 1;
    await Promise.all(near.map((c) => this.fetch(c, 'near')));
    for (const c of near) c.held--;
    this.stale = true;
  }

  // ---- what the car and the walker feel ----
  cellAt(x, z) { return this.cells.get(`${Math.floor(x / 1000)}_${Math.floor(-z / 1000)}`); }

  decks(cell, made) {
    if (!made) return null;
    const grid = new Map(), X = cell.i * 1000, Y = cell.j * 1000;
    for (const { w, line } of made.list) for (let k = 0; k + 1 < line.length; k++) {
      const [ax, az, ay] = line[k], [bx, bz, by] = line[k + 1], piece = [ax + X, ay + Y, az, bx + X, by + Y, bz, w];
      for (let i = Math.floor((Math.min(ax, bx) + X - w) / 20); i <= Math.floor((Math.max(ax, bx) + X + w) / 20); i++) for (let j = Math.floor((Math.min(ay, by) + Y - w) / 20); j <= Math.floor((Math.max(ay, by) + Y + w) / 20); j++) { const key = i * 8192 + j; if (!grid.has(key)) grid.set(key, []); grid.get(key).push(piece); }
    }
    return grid;
  }

  // The highest bridge at a spot that is no more than a step above y.
  deck(x, z, y) {
    if (y === undefined) return null;
    const Y = -z, key = Math.floor(x / 20) * 8192 + Math.floor(Y / 20);
    let best = null;
    const ci = Math.floor(x / 1000), cj = Math.floor(Y / 1000);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
      const list = this.cells.get(`${i}_${j}`)?.decks?.get(key);
      if (!list) continue;
      for (const [ax, ay, az, bx, by, bz, w] of list) {
        const dx = bx - ax, dy = by - ay, t = Math.min(1, Math.max(0, ((x - ax) * dx + (Y - ay) * dy) / (dx * dx + dy * dy || 1))), h = az + (bz - az) * t;
        if (Math.hypot(ax + dx * t - x, ay + dy * t - Y) < w && h < y + 1.3 && (best === null || h > best)) best = h;
      }
    }
    return best;
  }

  level(x, z) {
    const { n, half, z: h } = this.land, fx = Math.min(Math.max((x + half) / S, 0), n - 1.001), fy = Math.min(Math.max((half - z) / S, 0), n - 1.001), c = Math.floor(fx), r = Math.floor(fy), u = fx - c, v = fy - r, i = r * n + c;
    return u + v < 1 ? h[i] + (h[i + 1] - h[i]) * u + (h[i + n] - h[i]) * v : h[i + n + 1] + (h[i + n] - h[i + n + 1]) * (1 - u) + (h[i + 1] - h[i + n + 1]) * (1 - v);
  }

  heightAt(x, z, y) { const g = this.level(x, z), d = this.deck(x, z, y); return d !== null && d > g - 0.5 ? d : g; }

  blocked(x, z, y) {
    const c = this.cellAt(x, z);
    if (!c || !c.solid || !this.within(x, z)) return true;
    if (this.deck(x, z, y) !== null) return false;
    if (y !== undefined && y - this.level(x, z) > 2.5) return true;                                     // the edge of a bridge
    const a = Math.floor(x - c.i * 1000), b = Math.floor(-z - c.j * 1000);
    return (c.solid[b * 125 + (a >> 3)] >> (a & 7) & 1) === 1;
  }

  within(x, z, margin = 0) { const c = this.cellAt(x, z); return !!c && Math.hypot(x, z) < this.reach + 200 - margin; }

  // The suburb a spot is in.
  hood(x, z) {
    const y = -z;
    for (const [name, , , s] of this.info.hoods) {
      let inside = false;
      for (let a = 0, b = s.length - 2; a < s.length; b = a, a += 2) if ((s[a + 1] > y) !== (s[b + 1] > y) && x < (s[b] - s[a]) * (y - s[a + 1]) / (s[b + 1] - s[a + 1]) + s[a]) inside = !inside;
      if (inside) return name;
    }
    return null;
  }
}
