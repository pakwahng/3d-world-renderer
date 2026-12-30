"""Suburbs, step 1. One height grid for everything outside the surveyed centre, 25 m between points.

The ground comes from Geoscience Australia's laser survey, and from Victoria's 1 to 5 m contours where that stops.
The few places with neither use the satellite height model, which sees roofs and treetops, so it is opened (small
humps removed) and pulled onto the ground levels the council measured at each building. World metres: x east, y north,
from the city's centre. Usage: python tools/suburbs_land.py [radius in metres]
"""
from common import *
import gzip, struct, sys, shapely, tifffile, pyarrow.parquet as pq
from PIL import Image, ImageDraw
from scipy import ndimage as nd

STEP = 25
OX, OY = 2000, -250
PAVED = (-1500, -1250, 1000, 1250)          # drawn street by street already: left, bottom, right, top
# corners of that box in Fitzroy, which the council's survey leaves out; the suburbs draw them
GAPS = [(625, 825, 1000, 1250), (825, 800, 1000, 825)]
CITY = 'cities/melbourne/'
RAW = W + 'suburbs/'
world = lambda lonlat: ll2m(np.asarray(lonlat)[:, :2]) - [OX, OY]
radius = lambda: float(sys.argv[1]) if len(sys.argv) > 1 else 5000.


def unzip(path):
    b = open(path, 'rb').read()
    return gzip.decompress(b) if b[:2] == b'\x1f\x8b' else b


def sample(grid, x0, y0, step, x, y):
    fx = np.clip((np.asarray(x) - x0) / step, 0, grid.shape[1] - 1.001); fy = np.clip((np.asarray(y) - y0) / step, 0, grid.shape[0] - 1.001)
    i, j = fx.astype(int), fy.astype(int); u, v = fx - i, fy - j
    return (grid[j, i] * (1 - u) + grid[j, i + 1] * u) * (1 - v) + (grid[j + 1, i] * (1 - u) + grid[j + 1, i + 1] * u) * v


def water_shapes():
    out = []
    for r in pq.read_table(RAW + 'water.parquet', columns=['geometry', 'class', 'subtype']).to_pylist():
        if r['class'] in ('swimming_pool', 'fountain', 'bay', 'strait', 'cape', 'wastewater') and r['class'] != 'wastewater': continue
        for p in getattr(shapely.from_wkb(r['geometry']), 'geoms', [shapely.from_wkb(r['geometry'])]):
            if p.geom_type == 'Polygon': out.append(p)
    return out


def fill(z, known, rounds=60):
    """The smoothest surface through the known points, worked out coarse to fine."""
    if min(z.shape) > 24:
        h, w = z.shape; pad = ((0, h % 2), (0, w % 2)); a, k = np.pad(np.where(known, z, 0), pad), np.pad(known.astype('f4'), pad)
        a, k = [v.reshape(v.shape[0] // 2, 2, v.shape[1] // 2, 2).sum((1, 3)) for v in (a, k)]
        up = fill(a / np.maximum(k, 1), k > 0, rounds); up = nd.zoom(up, 2, order=1, grid_mode=True, mode='nearest')[:h, :w]; z = np.where(known, z, up)
    else: z = np.where(known, z, z[known].mean() if known.any() else 0)
    z = z.astype('f4'); k = np.array([[0, .25, 0], [.25, 0, .25], [0, .25, 0]], 'f4')
    for _ in range(rounds): z = np.where(known, z, nd.correlate(z, k, mode='nearest'))
    return z


def surveyed(half, base):
    """Measured bare ground on the 25 m grid: the laser survey first, then contours, then the satellite model far from both."""
    n = 4 * half // STEP + 1; ax = np.arange(n) * STEP / 2 - half; X, Y = np.meshgrid(ax, ax); lon, lat = Transformer.from_crs(28355, 4283, always_xy=True).transform(X + 319000 + OX, Y + 5813000 + OY)
    L = np.load(RAW + 'lidar.npz'); z = L['z']; ok = np.isfinite(z); at = [(float(L['north']) - lat) / float(L['each']) - .5, (lon - float(L['west'])) / float(L['each']) - .5]
    w = nd.uniform_filter(ok.astype('f4'), 3); a = nd.uniform_filter(np.where(ok, z, 0), 3); part = nd.map_coordinates(w, at, order=1); F = nd.map_coordinates(a, at, order=1) / np.maximum(part, .01); laser = part > .5
    p = np.load(RAW + 'contours.npz')['p']; q = world(p); c = np.round((q + half) / STEP * 2).astype(int); ok = ((c >= 0) & (c < n)).all(1); c = c[ok, 1] * n + c[ok, 0]
    m = np.bincount(c, minlength=n * n).reshape(n, n); s = np.bincount(c, p[ok, 2], n * n).reshape(n, n) / np.maximum(m, 1); lines = (m > 0) & ~laser; F = np.where(laser, F, s)
    known = laser | lines; far = nd.distance_transform_edt(~known) * STEP / 2 > 600; sat = nd.zoom(base, (n / len(base),) * 2, order=1)
    print('ground from the laser survey, contours and satellite, %:', *(np.round(100 * v.mean(), 1) for v in (laser, ~laser & ~far, far)))
    both = lines & nd.binary_dilation(laser, iterations=2); near = fill(np.where(laser, F, 0), laser, 5); print('contours against the laser survey where they meet, m:', np.percentile((s - near)[both], [5, 50, 95]).round(2))
    F = fill(np.where(known, F, sat), known | far); soft = nd.gaussian_filter(F, 1.6); F = np.where(laser, nd.gaussian_filter(F, .7), soft)
    return F[::2, ::2]


def level_gaps(T, half):
    """The scan took hospital roofs for hills there. Stretch the ground smoothly from edge to edge instead."""
    m = np.zeros(T.shape, bool)
    for l, b, r, t in GAPS: m[(b + half) // STEP + 1:(t + half) // STEP, (l + half) // STEP + 1:(r + half) // STEP] = True
    y, x = np.nonzero(m); box = np.s_[y.min() - 1:y.max() + 2, x.min() - 1:x.max() + 2]; m = m[box]; t = T[box].astype(float); t[m] = np.median(t[~m])
    for _ in range(4000): t[m] = nd.convolve(t, [[0, .25, 0], [.25, 0, .25], [0, .25, 0]])[m]
    T[box] = t


def save_land(T, half):
    # each height as the surprise after its three neighbours, high bytes apart from low ones: a third of the size
    q = np.round(T * 20).astype('i4'); q = np.diff(np.diff(q, axis=1, prepend=0), axis=0, prepend=0).astype('<i2').tobytes()
    out = gzip.compress(struct.pack('<II', len(T), STEP) + q[0::2] + q[1::2], 9, mtime=0); open(CITY + 'suburbs/land.bin', 'wb').write(out); print('land.bin KB', len(out) // 1000)


def main():
    half = int(np.ceil(radius() / 1000) + 1) * 1000
    n = 2 * half // STEP + 1; ax = np.arange(n) * STEP - half; X, Y = np.meshgrid(ax, ax)
    back = Transformer.from_crs(28355, 4326, always_xy=True)
    lon, lat = back.transform(X + 319000 + OX, Y + 5813000 + OY)
    tif = np.block([[tifffile.imread(RAW + 'cop.tif'), tifffile.imread(RAW + 'cop145.tif')], [tifffile.imread(RAW + 'cop39.tif'), tifffile.imread(RAW + 'cop39145.tif')]]).astype('f4')
    r, c = (-37 - lat) * 3600 - .5, (lon - 144) * 3600 - .5
    top = nd.map_coordinates(tif, [r, c], order=1)                        # roofs and treetops
    mid = nd.median_filter(top, 3); low = nd.grey_opening(mid, size=(9, 9))
    low = nd.gaussian_filter(low, 2.5) + nd.gaussian_filter(mid - low, 12)                    # hands broad hilltops back
    # water first, so banks do not pull levels about
    lakes = []
    window = shapely.box(-half, -half, half, half)
    for p in water_shapes():
        q = shapely.Polygon(world(p.exterior.coords), [world(h.coords) for h in p.interiors]).buffer(0).intersection(window)
        for a in getattr(q, 'geoms', [q]):
            if a.geom_type != 'Polygon' or a.area < 1500: continue
            l, b, r_, t = a.bounds; i0, j0 = int((l + half) // STEP), int((b + half) // STEP); w, h_ = int((r_ - l) // STEP) + 3, int((t - b) // STEP) + 3; o = np.array([i0, j0])
            im = Image.new('L', (w, h_), 0); e = ImageDraw.Draw(im); e.polygon([tuple(v) for v in (np.array(a.exterior.coords) + half) / STEP - o], fill=1)
            for h in a.interiors: e.polygon([tuple(v) for v in (np.array(h.coords) + half) / STEP - o], fill=0)
            y, x = np.nonzero(np.array(im)); y, x = y + j0, x + i0; ok = (x < n) & (y < n)
            if ok.any(): lakes.append(y[ok] * n + x[ok])
    # ground the council measured
    f = json.load(open(RAW + 'fp.geojson'))['features']
    at = np.array([[q['properties']['geo_point_2d']['lon'], q['properties']['geo_point_2d']['lat']] for q in f if q['properties']['footprint_type'] == 'Structure'])
    lev = np.array([q['properties']['structure_min_elevation'] or np.nan for q in f if q['properties']['footprint_type'] == 'Structure'], float)
    p = world(at); ok = np.isfinite(lev) & (np.abs(p) < half - 50).all(1); p, lev = p[ok], lev[ok]
    res = lev - sample(low, -half, -half, STEP, p[:, 0], p[:, 1]); ok = np.abs(res - np.median(res)) < 9; p, res = p[ok], res[ok]
    print('council ground minus opened satellite model, m:', np.percentile(res, [5, 50, 95]).round(2))
    ij = np.round((p + half) / STEP).astype(int); s = np.zeros((n, n)); k = np.zeros((n, n)); np.add.at(s, (ij[:, 1], ij[:, 0]), res); np.add.at(k, (ij[:, 1], ij[:, 0]), 1)
    add = np.full((n, n), np.median(res)); trust = 0.05
    for sig in (40, 12, 4, 1.6):
        a, b = nd.gaussian_filter(s, sig), nd.gaussian_filter(k, sig); w = b / (b + trust / sig ** 2 * 2); add = add * (1 - w) + w * a / np.maximum(b, 1e-12)
    T = low + add
    left = np.abs(lev[ok] - sample(T, -half, -half, STEP, p[:, 0], p[:, 1])); print('left over after fitting, median and 95th:', np.percentile(left, [50, 95]).round(2))
    T = surveyed(half, T); left = np.abs(lev[ok] - sample(T, -half, -half, STEP, p[:, 0], p[:, 1])); print('the survey against the council, median and 95th:', np.percentile(left, [50, 95]).round(2))
    # the paved centre has finer ground of its own
    info = json.load(open(CITY + 'city.json'))['ground']; cols, rows = info['width'] // info['step'], info['height'] // info['step']
    G = np.cumsum(np.frombuffer(unzip(CITY + 'ground.bin'), '<i2').reshape(rows, cols), 1, dtype='i2') / 20
    C = sample(G, info['west'] + 1, info['south'] + 1, info['step'], X, Y)
    paved = (X >= PAVED[0]) & (X <= PAVED[2]) & (Y >= PAVED[1]) & (Y <= PAVED[3])
    # and meets the ground outside without a step
    ring, ix = nd.distance_transform_edt(~paved, return_indices=True); T = T + (C - T)[tuple(ix)] * np.clip(1 - ring / 8, 0, 1)
    level_gaps(T, half)
    # flat water, with the bank's level carried across for bridges to start from
    dry = np.ones((n, n), bool)
    for m in lakes: dry.flat[m] = False
    ix = nd.distance_transform_edt(~dry, return_distances=False, return_indices=True); banks = nd.gaussian_filter(np.where(dry, T, T[tuple(ix)]), 1.5); banks = np.where(dry, T, banks)
    valley = nd.gaussian_filter(nd.minimum_filter(T, 3), 1)
    for m in sorted(lakes, key=lambda m: -len(m)):
        lo, z, hi = np.percentile(T.flat[m], [10, 20, 90]); sea = z < 1.2 and (hi < 4 or len(m) * STEP ** 2 > 3e6); z = 0.3 if sea else z; m = m[~paved.flat[m]]
        T.flat[m] = np.minimum(T.flat[m], valley.flat[m]) if hi - lo > 2.5 and not sea else z                           # a river falls on its way, a lake does not
    print('heights', T.min().round(1), T.max().round(1), 'grid', n)
    np.savez(RAW + 'land.npz', T=T.astype('f4'), banks=banks.astype('f4'), top=top.astype('f4'), half=half)
    os.makedirs(CITY + 'suburbs', exist_ok=True)
    save_land(T, half)
    v = np.clip((T + 2) * 4, 0, 255).astype('u1'); Image.fromarray(v[::-1]).save(RAW + 'land.png')


if __name__ == '__main__': main()
