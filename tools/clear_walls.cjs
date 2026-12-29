// Last step. The walls came from the scan, so they also stop people at sheds, hoardings and melted trees that are
// not drawn. This opens the viewer, sees what stands where, and clears every solid spot with nothing on it.
// Usage: python3 -m http.server 8000, then: node tools/clear_walls.cjs [address]   (needs Playwright)
const { chromium } = require('playwright'), fs = require('fs'), zlib = require('zlib');
const FILE = 'cities/melbourne/walls.bin', address = process.argv[2] || 'http://localhost:8000/';
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage();
  await page.goto(address);
  await page.waitForFunction(() => window.city3d && city3d.tiles.done && city3d.ground.suburbs, null, { timeout: 120000 });
  const text = await page.evaluate(async () => {
    const { tiles, ground: g, suburbs, renderer } = city3d, { width: W, height: H } = g, seen = new Uint8Array(W * H);
    renderer.setAnimationLoop(null);
    const mark = (x, z) => { const c = Math.floor(x - g.west), r = Math.floor(-z - g.south); if (c >= 0 && r >= 0 && c < W && r < H) seen[r * W + c] = 1; };
    // half-metre steps over a triangle's plan
    const tri = (a, b, c) => {
      const n = Math.ceil(Math.max(Math.hypot(b[0] - a[0], b[2] - a[2]), Math.hypot(c[0] - a[0], c[2] - a[2]), Math.hypot(c[0] - b[0], c[2] - b[2])) / 0.5) || 1;
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { const u = i / n, v = j / n; mark(a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * v, a[2] + (b[2] - a[2]) * u + (c[2] - a[2]) * v); }
    };
    const skip = new Set([tiles.marks, tiles.shades, tiles.rails, ...tiles.cells.values()]), count = { walls: 0, solids: 0, water: 0 };
    for (const m of tiles.group.children) {
      if (!m.isMesh || skip.has(m)) continue;
      const e = m.geometry.attributes.ends;
      if (e) { for (let k = 0; k < e.count; k++) { const a = [e.getX(k), 0, -e.getY(k)], b = [e.getZ(k), 0, -e.getW(k)]; tri(a, b, b); count.walls++; } continue; }
      if (m.geometry.attributes.uv) continue;                                                              // the ground
      const p = m.geometry.attributes.position, ix = m.geometry.index, n = ix ? ix.count : p.count, P = (k) => { const v = ix ? ix.getX(k) : k; return [p.getX(v), p.getY(v), p.getZ(v)]; };
      const water = !m.castShadow && !m.geometry.attributes.color;
      for (let k = 0; k < n; k += 3) { const a = P(k), b = P(k + 1), c = P(k + 2); if (!water && Math.max(a[1], b[1], c[1]) < g.own(a[0], a[2]) + 0.5) continue; tri(a, b, c); count[water ? 'water' : 'solids']++; }
    }
    for (const t of tiles.trees.list) mark(t.x, t.z);
    // Suburb houses that reach a little into the centre stop people too.
    const extra = [];
    for (const [w, s, e, n] of g.gaps) {
      await suburbs.ensure((w + e) / 2, -(s + n) / 2);
      for (let x = w - 25; x < e; x++) for (let y = s - 25; y < n; y++) if (g.paved(x + 0.5, -y - 0.5)) { const c = suburbs.cellAt(x + 0.5, -y - 0.5), a = Math.floor(x - c.i * 1000), b = Math.floor(y - c.j * 1000); if (c.solid && c.solid[b * 125 + (a >> 3)] >> (a & 7) & 1) extra.push((y - g.south) * W + x - g.west); }
    }
    const { unzip } = await import(new URL('app/street.js', document.baseURI)), old = new Uint8Array(await unzip('cities/melbourne/walls.bin')), out = new Uint8Array(old.length);
    let was = 0, now = 0, open = 0;
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const at = r * (W >> 3) + (c >> 3), solid = old[at] >> (c & 7) & 1;
      let near = 0;
      for (let y = Math.max(r - 1, 0); y <= Math.min(r + 1, H - 1) && !near; y++) for (let x = Math.max(c - 1, 0); x <= Math.min(c + 1, W - 1); x++) if (seen[y * W + x]) { near = 1; break; }
      was += solid; if (solid && near) { now++; out[at] |= 1 << (c & 7); } else if (seen[r * W + c] && !solid) open++;
    }
    for (const k of extra) out[(k / W | 0) * (W >> 3) + (k % W >> 3)] |= 1 << (k % W & 7);
    let s = ''; for (let k = 0; k < out.length; k += 8192) s += String.fromCharCode(...out.subarray(k, k + 8192));
    window.report = { was, now, added: extra.length, drawnButOpen: open, ...count };
    return btoa(s);
  });
  console.log(await page.evaluate(() => report));
  fs.writeFileSync(FILE, zlib.gzipSync(Buffer.from(text, 'base64'), { level: 9 }));
  await browser.close();
})();
