// Three ways to move: fly over it, drive through it, walk around in it.
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';

const UP = new THREE.Vector3(0, 1, 0);
const clamp = THREE.MathUtils.clamp;
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

export class Fly {
  constructor(camera, element, ground) {
    this.camera = camera;
    this.ground = ground;
    const c = this.controls = new MapControls(camera, element);
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.zoomToCursor = true;
    c.minDistance = 30;
    c.maxDistance = 9000;
    this.reach = 3500;
    c.maxPolarAngle = 1.5;
    c.zoomSpeed = 1.4;
    c.enabled = false;
  }

  enter({ eye, look }) {
    this.camera.position.copy(eye);
    this.controls.target.copy(look);
    this.controls.enabled = true;
    this.controls.update();
  }

  leave() { this.controls.enabled = false; }

  update(dt, input) {
    const { camera, controls } = this;
    const reach = camera.position.distanceTo(controls.target);
    if (input.x || input.y) {
      const fwd = new THREE.Vector3().subVectors(controls.target, camera.position).setY(0).normalize();
      const side = new THREE.Vector3().crossVectors(fwd, UP);
      const move = fwd.multiplyScalar(input.y).addScaledVector(side, input.x).multiplyScalar(dt * reach * (input.fast ? 1.6 : 0.7));
      camera.position.add(move);
      controls.target.add(move);
    }
    const t = controls.target;
    const far = this.reach / Math.max(Math.hypot(t.x, t.z), this.reach), x = t.x * far, z = t.z * far;
    camera.position.x += x - t.x; camera.position.z += z - t.z;
    t.x = x; t.z = z;
    if (this.ground.inside(t.x, t.z)) t.y += (this.ground.heightAt(t.x, t.z) - t.y) * ease(4, dt);
    controls.update();
    const floor = (this.ground.inside(camera.position.x, camera.position.z) ? this.ground.heightAt(camera.position.x, camera.position.z) : 10) + 6;
    if (camera.position.y < floor) camera.position.y = floor;
  }

  get spot() { return this.controls.target; }
}

function buildCar() {
  const car = new THREE.Group();
  const paint = new THREE.MeshPhongMaterial({ color: 0xf2b51d, shininess: 70, specular: 0x666666 });
  const glass = new THREE.MeshPhongMaterial({ color: 0x1b2329, shininess: 120, specular: 0x99aabb });
  const dark = new THREE.MeshLambertMaterial({ color: 0x1a1b1d });
  const metal = new THREE.MeshLambertMaterial({ color: 0xb9bdc2 });
  const slab = (points, width, material, bevel) => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), {
      depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3,
    }).translate(0, 0, -(width / 2 - bevel)).rotateY(Math.PI / 2);
    return new THREE.Mesh(g, material);
  };
  // Side profile: x runs nose (+) to tail (-) in metres. After the turn, the nose faces -z.
  car.add(slab([[2.2, 0.38], [2.27, 0.62], [2.05, 0.82], [1.05, 0.97], [-1.55, 1.0], [-2.2, 0.98], [-2.27, 0.6], [-2.2, 0.36]], 1.78, paint, 0.07));
  car.add(slab([[1.02, 0.95], [0.32, 1.38], [-0.95, 1.4], [-1.72, 0.97]], 1.52, glass, 0.06));
  car.add(slab([[0.24, 1.39], [0.1, 1.45], [-0.8, 1.46], [-0.98, 1.4]], 1.4, paint, 0.04));
  const wheels = [];
  for (const [side, along] of [[-1, 1.38], [1, 1.38], [-1, -1.36], [1, -1.36]]) {
    const hub = new THREE.Group();
    const tyre = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.22, 20).rotateZ(Math.PI / 2), dark);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.235, 8).rotateZ(Math.PI / 2), metal);
    hub.add(tyre, rim);
    hub.rotation.order = 'YXZ';
    hub.position.set(side * 0.82, 0.33, -along);
    car.add(hub);
    wheels.push(hub);
  }
  const lamp = (x, y, z, w, colour) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.13, 0.06), new THREE.MeshBasicMaterial({ color: colour }));
    m.position.set(x, y, z);
    car.add(m);
    return m;
  };
  for (const s of [-1, 1]) lamp(s * 0.62, 0.68, -2.27, 0.36, 0xfff6dc);
  car.userData.brakes = [-1, 1].map((s) => lamp(s * 0.62, 0.78, 2.27, 0.4, 0x7a1212));
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 0.03), metal);
  plate.position.set(0, 0.6, 2.33);
  car.add(plate);
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d'), grad = ctx.createRadialGradient(32, 32, 6, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,.75)'); grad.addColorStop(0.6, 'rgba(0,0,0,.5)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 64, 64);
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 5.6).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  shade.position.y = 0.05;
  car.add(shade);
  car.userData.wheels = wheels;
  return car;
}

export class Drive {
  constructor(camera, scene, ground) {
    Object.assign(this, { camera, ground, speed: 0, heading: 0, steer: 0, inside: false, spin: 0 });
    this.car = buildCar();
    this.car.visible = false;
    this.car.rotation.order = 'YXZ';
    scene.add(this.car);
    this.eye = new THREE.Vector3();
    this.look = new THREE.Vector3();
  }

  enter(spot) {
    const road = this.ground.nearestDrive(spot.x, spot.z, spot.floor) || this.ground.nearestDrive(spot.x, spot.z);
    if (road) this.place(road, spot.heading);
    this.car.visible = !this.inside;
  }

  place(road, heading) {
    // Face whichever way along the street is closest to where the person was looking.
    let h = road.heading;
    if (heading !== undefined && Math.cos(h - heading) < 0) h += Math.PI;
    this.heading = h;
    // Keep left.
    const x = road.x - Math.cos(h) * 1.4, z = road.z - Math.sin(h) * 1.4;
    this.car.position.y = road.floor ?? this.ground.heightAt(road.x, road.z);
    const ok = !this.hits(x, z, h);
    this.car.position.set(ok ? x : road.x, this.car.position.y, ok ? z : road.z);
    this.speed = 0;
    this.settle(1);
    this.follow(1);
  }

  leave() { this.car.visible = false; this.speed = 0; }

  hits(x, z, h) {
    const sx = Math.sin(h), cz = -Math.cos(h);
    for (const along of [2.1, 0.7, -0.7, -2.1]) for (const side of [-0.8, 0.8]) {
      if (this.ground.blocked(x + sx * along - cz * side, z + cz * along + sx * side, this.car.position.y + 0.3)) return along > 0 ? 1 : -1;
    }
    return 0;
  }

  update(dt, input) {
    const { car } = this;
    const top = input.fast ? 30 : 16.7;
    const gas = input.y;
    if (gas > 0) this.speed += (this.speed < 0 ? 14 : 5.5 * Math.max(0, 1 - this.speed / top)) * gas * dt;
    else if (gas < 0) this.speed += (this.speed > 0.2 ? 13 : 4 * Math.max(0, 1 + this.speed / 6)) * gas * dt;
    if (!gas || this.speed > top) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), (this.speed > top ? 5 : 2.2) * dt);
    if (input.brake) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 16 * dt);
    const lock = 0.58 / (1 + Math.abs(this.speed) * 0.09);
    this.steer += (input.x * lock - this.steer) * ease(7, dt);
    const turn = (this.speed / 2.75) * Math.tan(this.steer) * dt;
    const h = this.heading + turn;
    const x = car.position.x + Math.sin(h) * this.speed * dt, z = car.position.z - Math.cos(h) * this.speed * dt;
    const wasStuck = this.hits(car.position.x, car.position.z, this.heading);
    const hit = this.hits(x, z, h);
    if (!hit || (wasStuck && Math.sign(this.speed) !== wasStuck)) {
      this.heading = h;
      car.position.x = x;
      car.position.z = z;
    } else {
      // Glance along walls rather than sticking to them.
      const slide = [0.05, -0.05, 0.12, -0.12].find((a) => !this.hits(car.position.x + Math.sin(h + a * 4) * this.speed * dt, car.position.z - Math.cos(h + a * 4) * this.speed * dt, h + a));
      if (slide !== undefined && Math.abs(this.speed) > 0.5) {
        this.heading = h + slide;
        car.position.x += Math.sin(h + slide * 4) * this.speed * dt;
        car.position.z -= Math.cos(h + slide * 4) * this.speed * dt;
        this.speed *= 1 - 1.5 * dt;
      } else this.speed *= -0.15;
    }
    this.spin -= (this.speed / 0.33) * dt;
    car.userData.wheels.forEach((w, n) => { w.rotation.x = this.spin; w.rotation.y = n < 2 ? -this.steer : 0; });
    const braking = input.brake || (gas < 0 && this.speed > 0.2);
    car.userData.brakes.forEach((b) => b.material.color.setHex(braking ? 0xff2a1a : 0x7a1212));
    this.settle(ease(12, dt));
    this.follow(ease(5, dt));
  }

  settle(k) {
    const { car, ground } = this, p = car.position, s = Math.sin(this.heading), c = -Math.cos(this.heading);
    const mid = ground.heightAt(p.x, p.z, p.y);
    const at = (f, r) => { const h = ground.heightAt(p.x + s * f - c * r, p.z + c * f + s * r, p.y); return h < mid - 1.2 ? mid : h; };      // a wheel by the edge of a bridge
    const front = (at(1.4, -0.8) + at(1.4, 0.8)) / 2, back = (at(-1.4, -0.8) + at(-1.4, 0.8)) / 2;
    const left = (at(1.4, -0.8) + at(-1.4, -0.8)) / 2, right = (at(1.4, 0.8) + at(-1.4, 0.8)) / 2;
    p.y += ((front + back) / 2 + 0.03 - p.y) * k;
    car.rotation.y = -this.heading;
    car.rotation.x += (Math.atan2(front - back, 2.8) - car.rotation.x) * k;
    car.rotation.z += (Math.atan2(right - left, 1.6) + this.steer * this.speed * 0.006 - car.rotation.z) * k;
  }

  follow(k) {
    const { car, camera, ground } = this, p = car.position;
    if (this.camHeading === undefined || k === 1) this.camHeading = this.heading;
    this.camHeading += Math.atan2(Math.sin(this.heading - this.camHeading), Math.cos(this.heading - this.camHeading)) * k * 0.8;
    const s = Math.sin(this.camHeading), c = -Math.cos(this.camHeading);
    if (this.inside) {
      const hs = Math.sin(this.heading), hc = -Math.cos(this.heading);
      this.eye.set(p.x + hs * 0.1, p.y + 1.32, p.z + hc * 0.1);
      this.look.set(p.x + hs * 20, p.y + 1.1 + Math.sin(car.rotation.x) * 20, p.z + hc * 20);
    } else {
      let back = 7.2;
      while (back > 3 && ground.blocked(p.x - s * back, p.z - c * back, p.y + 0.3)) back -= 0.4;
      const ex = p.x - s * back, ez = p.z - c * back;
      const ey = Math.max(p.y + 2.5, ground.heightAt(ex, ez, p.y + 0.5) + 1.3);
      this.eye.set(ex, k === 1 ? ey : this.eye.y + (ey - this.eye.y) * k, ez);
      this.look.set(p.x + s * 6, p.y + 1.3, p.z + c * 6);
    }
    camera.position.copy(this.eye);
    camera.up.copy(UP);
    camera.lookAt(this.look);
  }

  toggleView() { this.inside = !this.inside; this.car.visible = !this.inside; this.follow(1); }
  reset() { const p = this.car.position, r = this.ground.nearestDrive(p.x, p.z, p.y) || this.ground.nearestDrive(p.x, p.z); if (r) this.place(r, this.heading); }
  get spot() { return { x: this.car.position.x, z: this.car.position.z, heading: this.heading, floor: this.car.position.y }; }
}

export class Walk {
  constructor(camera, ground) {
    Object.assign(this, { camera, ground, x: 0, z: 0, y: 0, heading: 0, pitch: 0, stride: 0 });
    this.vel = new THREE.Vector2();
  }

  enter(spot) {
    this.heading = spot.heading ?? 0;
    this.y = spot.floor;
    // Landing off-street usually means a rooftop or a building site, so start from the nearest street.
    const lanes = (r) => r.d + (r.kind === 'service' ? 40 : 0);
    const [road] = this.ground.nearRoads(spot.x, spot.z, 90).filter((r) => !this.ground.blocked(r.x, r.z, r.floor) && this.ground.level(r, spot.floor)).sort((p, q) => lanes(p) - lanes(q));
    if (road && road.d > (this.ground.paved(spot.x, spot.z) ? 14 : 5)) spot = { x: road.x, z: road.z, heading: spot.heading };
    // on a bridge, stand on it and not in the water below
    if (road && road.floor !== undefined) { spot = { x: road.x, z: road.z, heading: spot.heading }; this.y = road.floor; }
    let at = null;
    for (let r = 0; r < 60 && !at; r += 2) for (let a = 0; a < 6.28; a += 0.5) {
      const x = spot.x + Math.cos(a) * r, z = spot.z + Math.sin(a) * r;
      if (!this.hits(x, z)) { at = { x, z }; break; }
    }
    if (!at) at = this.ground.nearestDrive(spot.x, spot.z) || spot;
    // Start with a view along the street, not a face full of wall.
    const wall = (h) => [4, 8, 12, 16, 20].some((d) => this.ground.blocked(at.x + Math.sin(h) * d, at.z - Math.cos(h) * d, this.y));
    if (road && (spot.heading === undefined || wall(this.heading))) {
      const back = road.heading + Math.PI;
      const turned = Math.cos(road.heading - this.heading) < 0 ? [back, road.heading] : [road.heading, back];
      this.heading = turned.find((h) => !wall(h)) ?? turned[0];
    }
    this.x = at.x; this.z = at.z; this.pitch = 0.06;
    this.y = this.ground.heightAt(this.x, this.z, this.y);
    this.vel.set(0, 0);
    this.update(0, { x: 0, y: 0 });
  }

  leave() {}

  hits(x, z) {
    const g = this.ground, r = 0.45, y = this.y;
    return g.blocked(x + r, z, y) || g.blocked(x - r, z, y) || g.blocked(x, z + r, y) || g.blocked(x, z - r, y);
  }

  turn(dx, dy) {
    this.heading += dx;
    this.pitch = clamp(this.pitch - dy, -1.35, 1.45);
  }

  update(dt, input) {
    const pace = input.fast ? 7 : 2.6, s = Math.sin(this.heading), c = Math.cos(this.heading);
    const len = Math.max(1, Math.hypot(input.x, input.y)), ix = input.x / len, iy = input.y / len;
    const k = dt ? ease(10, dt) : 0;
    this.vel.x += ((s * iy + c * ix) * pace - this.vel.x) * k;
    this.vel.y += ((-c * iy + s * ix) * pace - this.vel.y) * k;
    const nx = this.x + this.vel.x * dt, nz = this.z + this.vel.y * dt, stuck = this.hits(this.x, this.z);
    if (stuck || !this.hits(nx, this.z)) this.x = nx; else this.vel.x = 0;
    if (stuck || !this.hits(this.x, nz)) this.z = nz; else this.vel.y = 0;
    this.y += (this.ground.heightAt(this.x, this.z, this.y) - this.y) * (dt ? ease(12, dt) : 1);
    this.stride += Math.hypot(this.vel.x, this.vel.y) * dt;
    const bob = this.still ? 0 : Math.sin(this.stride * 4.2) * 0.02;
    const cam = this.camera, cp = Math.cos(this.pitch);
    cam.position.set(this.x, this.y + 1.7 + bob, this.z);
    cam.up.copy(UP);
    cam.lookAt(this.x + s * cp, cam.position.y + Math.sin(this.pitch), this.z - c * cp);
  }

  get spot() { return { x: this.x, z: this.z, heading: this.heading, floor: this.y }; }
}
