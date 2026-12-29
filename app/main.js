import * as THREE from 'three';
import { TileCity } from './tiles.js';
import { Ground, Streets, loadRails, loadNewer, loadBacking } from './street.js';
import { Trees } from './trees.js';
import { DrawnCity } from './drawn.js';
import { Fly, Drive, Walk } from './modes.js';

const $ = (id) => document.getElementById(id);
const touch = matchMedia('(pointer: coarse)').matches;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const params = new URLSearchParams(location.search);

function fail(message) {
  $('loading').classList.remove('gone');
  $('loading-text').textContent = message;
  document.querySelector('.track').hidden = true;
}

async function start() {
  const id = (params.get('city') || 'melbourne').replace(/[^a-z0-9-]/g, '');
  const base = `cities/${id}/`;
  const get = async (name) => {
    const r = await fetch(base + name);
    if (!r.ok) throw new Error(`${name} returned ${r.status}`);
    return r.json();
  };
  const city = await get('city.json');
  document.title = `${city.name} in 3D`;
  $('loading-text').textContent = `Loading ${city.name}`;

  const canvas = $('view');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch {
    fail('This browser cannot show 3D. Turn on hardware acceleration, or try another browser.');
    return;
  }
  const scene = new THREE.Scene();
  const haze = new THREE.Color(0xbfd0db);
  scene.fog = new THREE.Fog(haze, 1200, 4600);
  const camera = new THREE.PerspectiveCamera(55, 1, 1, 9000);

  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: { haze: { value: haze } },
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww; }',
    fragmentShader: `uniform vec3 haze; varying vec3 d;
      #include <common>
      void main() {
        float h = max(normalize(d).y, 0.0);
        vec3 c = mix(sRGBTransferOETF(vec4(haze, 1.0)).rgb, vec3(0.33, 0.55, 0.80), pow(smoothstep(0.0, 0.75, h), 0.7));
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);
  // Seen only past the edge of the scan.
  const base0 = new THREE.Mesh(new THREE.CircleGeometry(14000, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x93a0a4 }));
  base0.position.y = -9;
  scene.add(base0);
  const sun = new THREE.DirectionalLight(0xfff3df, 2.6);
  sun.position.set(0.55, 1, -0.7);
  scene.add(sun, new THREE.HemisphereLight(0xcfe0ee, 0x6d6a60, 1.7));

  const [index, ground, buildings] = await Promise.all([get('tiles.json'), Ground.load(base, city.ground), get('buildings.json')]);
  const memory = (key, value) => { try { return value === undefined ? localStorage.getItem(key) : localStorage.setItem(key, value); } catch { return null; } };
  // The scan stays available as a second look; everything else works the same over either one.
  const look = params.get('look') || memory('look') || (city.drawn ? 'drawn' : 'scan');
  const drawn = Boolean(city.drawn) && look !== 'scan';
  const tiles = drawn ? new DrawnCity(renderer, scene, base, index, touch, ground) : new TileCity(renderer, scene, base, index, new Streets(base, index.street));
  if (drawn) {
    tiles.light(sun);
    // Shaded fronts still need some light from one side, or their detail goes flat.
    const fill = new THREE.DirectionalLight(0xbfd4ea, 0.75);
    fill.position.set(-0.75, 0.45, 0.6);
    scene.add(fill);
    loadRails(base).then((m) => { scene.add(m); dirty = 3; }).catch((e) => console.warn('Tram tracks did not load', e));
    tiles.ready.catch((e) => { console.error(e); fail('The city did not load. Check your connection, then reload.'); });
  } else {
    Promise.all([loadRails(base), loadNewer(base), loadBacking(base)])
      .then((parts) => { scene.add(...parts.flat()); dirty = 3; })
      .catch((e) => console.warn('Some street detail did not load', e));
    Trees.load(base).then((trees) => {
      scene.add(trees.group);
      tiles.onFine = (names) => { trees.show(names); dirty = 3; };
      tiles.onFine(tiles.fine || []);
    }).catch((e) => console.warn('Trees did not load', e));
  }
  // Keeps movement smooth by drawing fewer pixels, then less far-off detail, when frames run late.
  const pace = {
    scale: 1, late: 0, early: 0, average: 16, ceiling: 1, last: 0,
    sharpest() { return Math.min(devicePixelRatio, tiles.quality < 1 ? 1.25 : 2); },
    reset() { this.ceiling = 1; tiles.ease = 1; this.set(1); },
    set(k) { this.scale = k; this.late = this.early = 0; renderer.setPixelRatio(this.sharpest() * k); },
    // Only frames drawn back to back say anything about speed. Times are in milliseconds.
    seen(now, following) {
      const gap = Math.min(now - this.last, 250);
      this.last = now;
      if (!following || document.hidden) return;
      this.average += (gap - this.average) * 0.08;
      this.late = this.average > 25 ? this.late + gap : 0;
      this.early = this.average < 17.6 ? this.early + gap : 0;
      const floor = Math.max(0.5, 0.65 / this.sharpest());
      if (this.late > 1200) {
        if (this.scale > floor + 0.01) { this.ceiling = Math.max(this.scale - 0.12, floor); this.set(Math.max(this.scale * 0.82, floor)); resize(); }
        else if (tiles.ease > 0.55) { tiles.ease -= 0.15; this.late = 0; }
      } else if (this.early > 4000 && this.scale < this.ceiling - 0.01) { this.set(Math.min(this.scale * 1.1, this.ceiling)); resize(); }
    },
  };
  function setDetail(q) {
    tiles.quality = q;
    tiles.radius = 2600 + 1900 * Math.min(q, 1);
    pace.reset();
    resize();
    document.querySelectorAll('#detail button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.q) === q)));
  }
  let dirty = 3;
  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    dirty = 3;
  }
  addEventListener('resize', resize);
  setDetail(Number(memory('detail')) || (touch ? 0.6 : 1));
  document.querySelectorAll('#detail button').forEach((b) => b.addEventListener('click', () => { setDetail(Number(b.dataset.q)); memory('detail', b.dataset.q); }));

  // ---- modes ----
  const modes = { fly: new Fly(camera, canvas, ground), drive: new Drive(camera, scene, ground), walk: new Walk(camera, ground) };
  modes.walk.still = calm;
  let mode = null, glide = null;
  const HINTS = touch
    ? { fly: 'Drag to move, pinch to zoom, two fingers to tilt', drive: 'Use the stick to steer', walk: 'Stick to walk, drag to look' }
    : { fly: 'Drag to move, scroll to zoom, right-drag to tilt. Double-click a street to land.', drive: 'W A S D to drive, C to change view, R to reset', walk: 'W A S D to walk, drag to look around' };
  let hintTimer;
  function hint(text) {
    $('hint').textContent = text;
    $('hint').classList.remove('gone');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => $('hint').classList.add('gone'), 7000);
  }

  function setMode(next, spot) {
    const from = { p: camera.position.clone(), q: camera.quaternion.clone() };
    const last = mode && modes[mode].spot;
    if (mode) modes[mode].leave();
    if (next === 'fly') {
      if (!spot || !spot.eye) {
        const s = spot || last;
        const y = ground.heightAt(s.x, s.z), h = s.heading || 0;
        spot = { look: new THREE.Vector3(s.x, y, s.z), eye: new THREE.Vector3(s.x - Math.sin(h) * 300, y + 240, s.z + Math.cos(h) * 300) };
      }
      modes.fly.enter(spot);
    } else {
      let s = spot || last;
      if (s.heading === undefined) {
        const d = camera.getWorldDirection(new THREE.Vector3());
        s = { x: s.x, z: s.z, heading: Math.atan2(d.x, -d.z) };
      }
      const [w, so, e, n] = ground.streets;
      s.x = THREE.MathUtils.clamp(s.x, w + 40, e - 40);
      s.z = THREE.MathUtils.clamp(s.z, -n + 40, -so - 40);
      modes[next].enter(s);
    }
    glide = mode && !calm ? { ...from, t: 0 } : null;
    mode = next;
    tiles.low = mode !== 'fly';
    document.body.dataset.mode = mode;
    document.querySelectorAll('#modes button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.set === mode)));
    $('speed').hidden = mode !== 'drive';
    $('stick').hidden = !touch || mode === 'fly';
    $('touch-view').hidden = !touch || mode !== 'drive';
    keys.clear();
    pad.x = pad.y = 0;
    hint(HINTS[mode]);
    roll(true);
    dirty = 3;
  }

  // ---- input ----
  const keys = new Set(), pad = { x: 0, y: 0 };
  const held = (...k) => (k.some((x) => keys.has(x)) ? 1 : 0);
  const input = () => ({
    x: THREE.MathUtils.clamp(held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft') + pad.x, -1, 1),
    y: THREE.MathUtils.clamp(held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown') + pad.y, -1, 1),
    fast: held('ShiftLeft', 'ShiftRight') === 1, brake: held('Space') === 1,
  });
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || $('about').open) return;
    const onButton = e.target.closest?.('button');
    if (onButton && (e.code === 'Space' || e.code === 'Enter')) return;
    if (/^Arrow|^Space$/.test(e.code)) e.preventDefault();
    if (!e.repeat) {
      const pick = { Digit1: 'fly', Digit2: 'drive', Digit3: 'walk' }[e.code];
      if (pick && pick !== mode) setMode(pick);
      if (e.code === 'KeyC' && mode === 'drive') modes.drive.toggleView();
      if (e.code === 'KeyR' && mode === 'drive') modes.drive.reset();
      if (e.code === 'KeyL') { names = !names; dirty = 3; }
      if (e.code === 'Escape') showPlaces(false);
    }
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  let gaze = null;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus({ preventScroll: true });
    showPlaces(false);
    if (mode === 'walk' && !gaze) { gaze = { id: e.pointerId, x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!gaze || e.pointerId !== gaze.id || mode !== 'walk') return;
    const k = (camera.fov * Math.PI / 180) / innerHeight * 1.5;
    modes.walk.turn(-(e.clientX - gaze.x) * k, -(e.clientY - gaze.y) * k);
    gaze.x = e.clientX; gaze.y = e.clientY;
  });
  const endLook = (e) => { if (gaze && e.pointerId === gaze.id) gaze = null; };
  canvas.addEventListener('pointerup', endLook);
  canvas.addEventListener('pointercancel', endLook);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('dblclick', (e) => {
    if (mode !== 'fly') return;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2), camera);
    // March to the ground so a click between towers lands on the street behind it.
    const { origin: o, direction: d } = ray.ray;
    for (let t = 1; t < 5000; t += 2) {
      const x = o.x + d.x * t, z = o.z + d.z * t;
      if (ground.walkable(x, z, 20) && o.y + d.y * t < ground.heightAt(x, z) + 0.5) { setMode('walk', { x, z }); return; }
    }
  });

  const stick = $('stick'), knob = stick.firstElementChild;
  const moveStick = (e) => {
    const r = stick.getBoundingClientRect(), max = 42;
    let x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    const len = Math.hypot(x, y);
    if (len > max) { x *= max / len; y *= max / len; }
    knob.style.transform = `translate(${x}px, ${y}px)`;
    const soft = (v) => Math.sign(v) * Math.max(0, Math.abs(v) - 0.12) / 0.88;
    pad.x = soft(x / max); pad.y = soft(-y / max);
  };
  stick.addEventListener('pointerdown', (e) => { stick.setPointerCapture(e.pointerId); moveStick(e); });
  stick.addEventListener('pointermove', (e) => { if (stick.hasPointerCapture(e.pointerId)) moveStick(e); });
  for (const type of ['pointerup', 'pointercancel']) stick.addEventListener(type, () => { pad.x = pad.y = 0; knob.style.transform = ''; });

  $('touch-view').addEventListener('click', () => modes.drive.toggleView());
  document.querySelectorAll('#modes button').forEach((b) => b.addEventListener('click', () => { if (b.dataset.set !== mode) setMode(b.dataset.set); }));
  // Changing the look reloads the page at the same spot.
  document.querySelectorAll('#look button').forEach((b) => {
    b.setAttribute('aria-pressed', String((b.dataset.look === 'drawn') === drawn));
    b.addEventListener('click', () => {
      if ((b.dataset.look === 'drawn') === drawn) return;
      memory('look', b.dataset.look);
      const to = new URLSearchParams(location.search), s = modes[mode].spot;
      to.delete('look');
      to.set('mode', mode);
      to.set('at', [s.x, s.z, (s.heading || 0) * 180 / Math.PI].map(Math.round).join(','));
      location.search = to.toString();
    });
  });
  document.body.dataset.look = drawn ? 'drawn' : 'scan';
  $('look').hidden = $('look-title').hidden = !city.drawn;
  $('about-button').addEventListener('click', () => { keys.clear(); $('about').showModal(); });

  function showPlaces(open) { $('places').hidden = !open; $('places-button').setAttribute('aria-expanded', String(open)); }
  $('places-button').addEventListener('click', () => showPlaces($('places').hidden));
  const flyView = (p) => {
    const y = ground.inside(p.x, p.z) ? ground.heightAt(p.x, p.z) : 10, a = p.from * Math.PI / 180;
    return {
      look: new THREE.Vector3(p.x, y + (p.up || 0), p.z),
      eye: new THREE.Vector3(p.x + Math.sin(a) * p.back, y + p.high, p.z - Math.cos(a) * p.back),
    };
  };
  for (const p of city.places) {
    const b = document.createElement('button');
    b.textContent = p.name;
    b.addEventListener('click', () => {
      showPlaces(false);
      const at = p.street || [p.x, p.z];
      if (mode === 'fly' || !ground.walkable(at[0], at[1], 20)) setMode('fly', flyView(p));
      else setMode(mode, { x: p.street ? p.street[0] : p.x, z: p.street ? p.street[1] : p.z, heading: p.street ? p.street[2] * Math.PI / 180 : undefined });
    });
    $('places').append(b);
  }

  // ---- where am I ----
  let shown = '';
  function roll(force) {
    const s = modes[mode].spot;
    const at = ground.where(s.x, s.z);
    let top = at ? at.street : city.name, under = '';
    if (at && at.cross) under = at.at ? `at ${at.cross}` : `near ${at.cross}`;
    else if (!at) under = city.region;
    const key = top + under;
    if (key === shown && !force) return;
    const turned = $('street').textContent !== top;
    shown = key;
    $('street').textContent = top;
    $('cross').textContent = under;
    if (turned) { $('roll').classList.remove('turn'); void $('roll').offsetWidth; $('roll').classList.add('turn'); }
  }

  // ---- building names ----
  let names = true;
  const tags = Array.from({ length: touch ? 7 : 14 }, () => { const d = document.createElement('div'); d.hidden = true; $('labels').append(d); return d; });
  const v = new THREE.Vector3();
  function label() {
    const placed = [];
    if (names && mode === 'fly' && !glide) {
      const W = innerWidth, H = innerHeight;
      for (const [name, x, y, top, tall] of buildings) {
        if (placed.length === tags.length) break;
        v.set(x, top, -y);
        const d = v.distanceTo(camera.position);
        if (d > 700 + tall * 11 || tall < d / 32) continue;
        v.project(camera);
        if (v.z > 1 || Math.abs(v.x) > 0.95 || Math.abs(v.y) > 0.92) continue;
        const px = (v.x + 1) * W / 2, py = (1 - v.y) * H / 2 - 38, w = name.length * 7.6 + 16;
        if (py < 66 && px < 240) continue;
        if (placed.some((q) => Math.abs(q.px - px) < (q.w + w) / 2 + 6 && Math.abs(q.py - py) < 30)) continue;
        placed.push({ name, px, py, w });
      }
    }
    tags.forEach((el, n) => {
      const p = placed[n];
      el.hidden = !p;
      if (!p) return;
      if (el.textContent !== p.name) el.textContent = p.name;
      el.style.transform = `translate(${p.px.toFixed(1)}px, ${p.py.toFixed(1)}px) translateX(-50%)`;
    });
  }

  // ---- go ----
  const want = params.get('mode');
  const [px, pz, ph] = (params.get('at') || '').split(',').map(Number);
  setMode('fly', flyView(city.places[0].name === city.start.name ? city.places[0] : city.start));
  if (['drive', 'walk'].includes(want)) setMode(want, Number.isFinite(px) && Number.isFinite(pz) ? { x: px, z: pz, heading: (ph || 0) * Math.PI / 180 } : undefined);
  glide = null;

  const need = 14;
  let lastPose = new THREE.Matrix4(), then = performance.now(), ticks = 0, ready = false, drew = false;
  function step(dt) {
    modes[mode].update(dt, input());
    if (glide) {
      glide.t = Math.min(1, glide.t + dt / 1.5);
      const k = glide.t * glide.t * (3 - 2 * glide.t);
      const p = camera.position.clone(), q = camera.quaternion.clone();
      camera.position.lerpVectors(glide.p, p, k);
      camera.quaternion.slerpQuaternions(glide.q, q, k);
      if (mode === 'fly') { glide.restore = { p, q }; }
      if (glide.t === 1) glide = null;
    }
    const above = camera.position.y - (ground.inside(camera.position.x, camera.position.z) ? ground.heightAt(camera.position.x, camera.position.z) : 10);
    camera.near = THREE.MathUtils.clamp(above * 0.04, 0.25, 12);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const far = tiles.radius;
    scene.fog.near = far * 0.28 + above * 0.5;
    scene.fog.far = far * 0.9 + above * 0.4;
  }
  function frame(now) {
    const dt = Math.min(0.05, (now - then) / 1000);
    then = now;
    step(dt);
    tiles.update(camera);
    if (!ready) {
      const k = Math.min(1, tiles.loadedRoots / need);
      $('loading-bar').style.transform = `scaleX(${k})`;
      if (k === 1) { ready = true; $('loading').classList.add('gone'); hint(HINTS[mode]); }
      else if (!tiles.busy && now > 45000) fail('The city did not load. Check your connection, then reload.');
    }
    if (++ticks % 12 === 0) {
      roll();
      if (mode !== 'fly' && ticks % 60 === 0 && !ground.walkable(modes[mode].spot.x, modes[mode].spot.z, 25)) hint(`Street level ends here. Turn around, or fly to see the rest of ${city.name}.`);
    }
    if (mode === 'drive') $('kmh').textContent = Math.round(Math.abs(modes.drive.speed) * 3.6);
    // Nothing moved and nothing arrived: leave the last picture up and save the battery.
    if (!lastPose.equals(camera.matrixWorld) || tiles.changed || mode === 'drive') dirty = 3;
    lastPose.copy(camera.matrixWorld);
    tiles.changed = false;
    const draw = dirty > 0;
    if (draw) { dirty--; if (ready) pace.seen(now, drew); renderer.render(scene, camera); label(); }
    drew = draw;
    if (glide && glide.restore) { camera.position.copy(glide.restore.p); camera.quaternion.copy(glide.restore.q); }
  }
  renderer.setAnimationLoop(frame);
  canvas.addEventListener('webglcontextlost', () => { renderer.setAnimationLoop(null); fail('The graphics card ran out of memory. Reload, then choose lower detail under About.'); });
  window.city3d = { pace, renderer, scene, camera, tiles, modes, ground, setMode, step, get mode() { return mode; }, frame };
}

start().catch((error) => { console.error(error); fail('The city did not load. Check your connection, then reload.'); });
