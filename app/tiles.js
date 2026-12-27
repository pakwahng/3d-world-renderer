// Streams the photographic city scan: three levels of detail, coarse to fine.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export class TileCity {
  constructor(renderer, scene, base, index, street) {
    this.scene = scene;
    this.base = base;
    this.street = street;
    this.queue = 0;
    this.changed = true;
    this.frame = 0;
    this.quality = 1;
    this.radius = 4500;
    this.low = false; // true when driving or walking
    this.ease = 1; // lowered when the computer cannot keep up
    this.ktx = new KTX2Loader()
      .setTranscoderPath(new URL('../vendor/three/addons/libs/basis/', import.meta.url).href)
      .detectSupport(renderer);
    this.loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(this.ktx);

    const make = (t) => ({
      name: t[0], level: t[1],
      box: new THREE.Box3(new THREE.Vector3(...t[2]), new THREE.Vector3(...t[3])),
      kids: [], object: null, state: 'idle', seen: 0,
    });
    const byKey = new Map();
    for (const t of index.tiles) byKey.set(t[0], make(t));
    this.roots = [];
    for (const node of byKey.values()) {
      const [level, i, j, a, d] = node.name.split('_').map(Number);
      if (level === 16) { this.roots.push(node); continue; }
      const parent = level === 18
        ? byKey.get(`16_${i}_${j}_0_0`)
        : byKey.get(`18_${i}_${j}_${a >> 1}_${d >> 1}`) || byKey.get(`16_${i}_${j}_0_0`);
      if (parent) parent.kids.push(node);
    }
  }

  // Finest tiles are 7 cm per pixel, so they only matter close up.
  splitDistance(node) {
    // At street level the buildings in front hide most of what is further off.
    const reach = this.low ? (node.level === 16 ? 430 : 210) : (node.level === 16 ? 850 : 250);
    return reach * this.quality * this.ease;
  }

  update(camera) {
    this.frame++;
    this.wanted = [];
    this.show = new Set();
    const eye = camera.position;
    for (const root of this.roots) {
      const d = root.box.distanceToPoint(eye);
      if (d < this.radius) this.visit(root, eye, d);
    }
    for (const node of this.shown || []) {
      if (!this.show.has(node)) { node.object.visible = false; this.changed = true; }
    }
    for (const node of this.show) {
      if (!node.object.visible) { node.object.visible = true; this.changed = true; }
    }
    this.shown = this.show;
    const fine = [...this.show].filter((n) => n.level === 20).map((n) => n.name.slice(3)).sort();
    if (!this.fine || fine.join() !== this.fine.join()) { this.fine = fine; this.onFine?.(fine); }
    this.wanted.sort((a, b) => a.rank - b.rank);
    for (const { node } of this.wanted) {
      if (this.queue >= 8) break;
      this.fetch(node);
    }
    if (this.frame % 60 === 0) this.evict();
  }

  visit(node, eye, d) {
    node.seen = this.frame;
    if (node.state !== 'ready') {
      if (node.state === 'idle') this.wanted.push({ node, rank: d + (node.level === 16 ? 0 : 400) });
      return false;
    }
    if (node.kids.length && d < this.splitDistance(node)) {
      let ready = true;
      const near = node.kids.map((kid) => [kid, kid.box.distanceToPoint(eye)]);
      for (const [kid, kd] of near) {
        kid.seen = this.frame;
        if (kid.state === 'idle') this.wanted.push({ node: kid, rank: kd });
        if (kid.state !== 'ready') ready = false;
      }
      if (ready) {
        for (const [kid, kd] of near) this.visit(kid, eye, kd);
        return true;
      }
    }
    this.show.add(node);
    return true;
  }

  async fetch(node) {
    node.state = 'loading';
    this.queue++;
    try {
      const [gltf, paving] = await Promise.all([
        this.loader.loadAsync(`${this.base}mesh/${node.name}.glb`),
        node.level === 20 ? this.street.load(node.name.slice(3)) : null,
      ]);
      const group = new THREE.Group();
      group.add(gltf.scene);
      if (paving) group.add(paving);
      group.visible = false;
      group.traverse((o) => {
        o.matrixAutoUpdate = false;
        if (o.isMesh && o.material.map) o.material.map.anisotropy = 8;
        o.updateMatrix();
      });
      this.scene.add(group);
      group.updateMatrixWorld(true);
      node.object = group;
      node.state = 'ready';
      node.tries = 0;
    } catch (error) {
      // Leave a gap in the queue before trying again; the coarser tile stays up.
      node.tries = (node.tries || 0) + 1;
      node.state = 'failed';
      if (node.tries < 5) setTimeout(() => { node.state = 'idle'; }, 1500 * 2 ** node.tries);
      console.warn(`Tile ${node.name} did not load`, error);
    }
    this.queue--;
  }

  evict() {
    const spare = [];
    const walk = (n) => {
      if (n.state === 'ready' && n.level > 16 && this.frame - n.seen > 240) spare.push(n);
      n.kids.forEach(walk);
    };
    this.roots.forEach(walk);
    spare.sort((a, b) => b.seen - a.seen);
    for (const node of spare.slice(24)) {
      this.scene.remove(node.object);
      node.object.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry.dispose();
        if (o.material.map) { o.material.map.dispose(); o.material.dispose(); }
      });
      node.object = null;
      node.state = 'idle';
    }
  }

  get loadedRoots() { return this.roots.filter((r) => r.state === 'ready').length; }
  get busy() { return this.queue > 0 || (this.wanted && this.wanted.length > 0); }
}
