"""Last but one step. The scan took the Flinders Street rail viaduct and a few mounds for ground, so streets
climbed over them. Each box below is levelled in the published files, from the ground at one end to the other.
Safe to run again. Usage: python tools/level_roads.py"""
import glob, gzip, json, os, struct
import numpy as np

CITY = 'cities/melbourne/'
# middle (x east, z south), the way to level along, half its length, half the width across
SPOTS = [(-1014, 699, -.39, .92, 28, 85),      # the viaduct over Spencer and Flinders Streets
         (-541, 547, .30, .95, 36, 27),        # the viaduct over William Street
         (-435, 507, 0, 1, 30, 28),            # the viaduct over Market Street, by Queens Bridge
         (-1127, 817, .93, -.36, 28, 11),      # Siddeley Street
         (-1000, -255, .37, .93, 32, 7),       # Park Street, West Melbourne
         (-673, 441, .93, -.36, 20, 6)]        # Flinders Lane near King Street


def unzip(path):
    b = open(path, 'rb').read(); return gzip.decompress(b) if b[:2] == b'\x1f\x8b' else b


def save(path, b, zipped): open(path, 'wb').write(gzip.compress(b, 9, mtime=0) if zipped else b)


def main():
    g = json.load(open(CITY + 'city.json'))['ground']; W, S, step = g['west'], g['south'], g['step']; cols, rows = g['width'] // step, g['height'] // step
    G = np.cumsum(np.frombuffer(unzip(CITY + 'ground.bin'), '<i2').reshape(rows, cols), 1, dtype='i2') / 20; new = G.copy()

    def at(grid, x, y):                                                 # y north, as the viewer reads it
        fx = np.clip((np.asarray(x, float) - W) / step - .5, 0, cols - 1.001); fy = np.clip((np.asarray(y, float) - S) / step - .5, 0, rows - 1.001); c, r = fx.astype(int), fy.astype(int); u, v = fx - c, fy - r
        return (grid[r, c] * (1 - u) + grid[r, c + 1] * u) * (1 - v) + (grid[r + 1, c] * (1 - u) + grid[r + 1, c + 1] * u) * v

    X, Y = np.meshgrid(W + (np.arange(cols) + .5) * step, S + (np.arange(rows) + .5) * step)
    for x, z, dx, dz, L, half in SPOTS:
        l = np.hypot(dx, dz); dx, dy = dx / l, -dz / l; a = (X - x) * dx + (Y + z) * dy; b = -(X - x) * dy + (Y + z) * dx; m = (np.abs(a) < L) & (np.abs(b) < half); t = (a[m] + L) / (2 * L)
        end = lambda s: at(new, x + dx * s - dy * b[m], -z + dy * s + dx * b[m])
        # only ever down: hollows between mounds stay
        flat = np.minimum(new[m], end(-L) * (1 - t) + end(L) * t); print((x, z), 'lowered by up to', round(float((new[m] - flat).max()), 1), 'm'); new[m] = flat
    D = new - G
    if np.abs(D).max() < .1: print('nothing to level'); return
    q = np.round(new * 20).astype('<i2'); d = q.copy(); d[:, 1:] = q[:, 1:] - q[:, :-1]; save(CITY + 'ground.bin', d.tobytes(), True)
    n = 0
    for p in sorted(glob.glob(CITY + 'street/*.bin')):
        i, j, a, e = map(int, os.path.basename(p)[:-4].split('_')); raw = open(p, 'rb').read(); b = unzip(p); k, ni, z0 = struct.unpack('<IIf', b[:12]); v = np.frombuffer(b, '<u2', k * 3, 12).reshape(-1, 3)
        dz = at(D, (i - 12) * 500 + a * 125 - 2000 + v[:, 0] / 500, (j - 12) * 500 + e * 125 + 250 + v[:, 1] / 500)
        if np.abs(dz).max() < .005: continue
        z = z0 + v[:, 2] / 100 + dz; v = v.copy(); v[:, 2] = np.round((z - z.min()) * 100); save(p, struct.pack('<IIf', k, ni, z.min()) + v.astype('<u2').tobytes() + b[12 + k * 6:], raw[:2] == b'\x1f\x8b'); n += 1
    b = unzip(CITY + 'rails.bin'); k = struct.unpack('<I', b[:4])[0]; v = np.frombuffer(b, '<f4', k * 3, 8).reshape(-1, 3).copy(); v[:, 1] += at(D, v[:, 0], -v[:, 2]); save(CITY + 'rails.bin', b[:8] + v.astype('<f4').tobytes() + b[8 + k * 12:], True)
    b = unzip(CITY + 'drawn/ground.bin'); nx, ny, x0, y0 = struct.unpack('<IIff', b[:16]); v = np.frombuffer(b, '<i2', nx * ny, 16).reshape(ny, nx); x, y = np.meshgrid(x0 + np.arange(nx) * 10, y0 + np.arange(ny) * 10); save(CITY + 'drawn/ground.bin', b[:16] + np.round(v + at(D, x, y) * 20).astype('<i2').tobytes() + b[16 + nx * ny * 2:], True)
    t = np.frombuffer(unzip(CITY + 'drawn/trees.bin'), '<f4').reshape(-1, 7).copy(); t[:, 2] += at(D, t[:, 0], t[:, 1]); save(CITY + 'drawn/trees.bin', t.astype('<f4').tobytes(), True)
    print('street squares changed', n)


if __name__ == '__main__': main()
