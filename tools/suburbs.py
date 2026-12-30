"""Suburbs, step 2. Cut the map around the city into 1 km squares, each at three levels of detail.

near/  every building outline with a pitched roof, roads with verges and lines, parks, trees
mid/   one plain box per building, fewer trees, and a painted ground picture
far/   whole street blocks as one shape, towers as boxes, 4 km of ground to a picture
Usage: python tools/suburbs.py [radius in metres] [squares]
With squares, such as 0_0,0_1, only those are made again and the drawn city is left alone. The map data then only has to cover them.
"""
from suburbs_land import *
import mapbox_earcut as ec, collections, heapq, shutil, shapely.ops, shapely.geometry
from multiprocessing import Pool
from shapely.strtree import STRtree
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components
from scipy.sparse.linalg import spsolve

OUT = CITY + 'suburbs/'
CELL = 1000
HOLE = shapely.box(*PAVED).difference(shapely.union_all([shapely.box(*g) for g in GAPS]))
WALLS = ['#9a6350', '#875347', '#b39070', '#e4dccb', '#d8cdb4', '#efece4', '#cfd2d0', '#b7ab98', '#9aa0a0', '#77706a', '#c7b08a', '#dfe3e2']
ROOFS = ['#9a6a58', '#87594c', '#a87f68', '#7f8588', '#9aa0a2', '#b9bdbd', '#5a5e62', '#6e6a66', '#cfd1ce', '#85796c']
# what the ground is made of: 0 water 1 grass 2 pitch 3 wood 4 sand 5 hard 6 ballast 7 verge 8 path 9 asphalt 10 line 11 rail
PAINT = [(86, 118, 128), (128, 150, 92), (116, 146, 84), (104, 130, 78), (222, 206, 168), (168, 166, 160), (140, 132, 120), (134, 154, 100), (172, 170, 163), (92, 95, 99), (225, 225, 220), (110, 108, 106)]
LOT = (157, 160, 140)
WIDTH = dict(motorway=11, trunk=11, primary=13, secondary=12, tertiary=10, residential=7.4, unclassified=7.4, living_street=5.5, service=4, pedestrian=6, track=3.5, footway=1.8, path=1.8, cycleway=2.4, steps=2, unknown=4)
ONEWAY = dict(motorway=11, trunk=10, primary=8, secondary=7.5, tertiary=6.5, residential=6, unclassified=6)
KINDS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service', 'pedestrian', 'track', 'footway', 'path', 'cycleway', 'steps', 'unknown', 'rail', 'tram']
TALL_DECK = [(-3100, -420, 420, 27), (-6120, -1330, 700, 55)]      # Bolte and West Gate Bridges: middle, half length, height of the road


def pack(path, arrays, more=None):
    """A gzip of: length of the index, the index as JSON, then the arrays one after another, each on a 4 byte step."""
    head, body, at = {}, [], 0
    for k, a in arrays.items():
        a = np.ascontiguousarray(a); b = a.tobytes(); head[k] = [a.dtype.str[1:], at, a.size]; b += b'\0' * (-len(b) % 4); body.append(b); at += len(b)
    h = json.dumps(dict(a=head, **(more or {})), separators=(',', ':'), ensure_ascii=False).encode(); h += b' ' * (-(len(h) + 4) % 4)
    data = gzip.compress(struct.pack('<I', len(h)) + h + b''.join(body), 9, mtime=0); open(path, 'wb').write(data); return len(data)


def steps(v, scale=20):
    """Positions as differences from the one before, which squeeze much smaller."""
    q = np.round(np.asarray(v, float).reshape(-1, 2) * scale).astype('i4').astype('<i2'); return np.diff(q, axis=0, prepend=np.zeros((1, 2), '<i2')).astype('<i2').T


def simple(p):
    """Polygons without holes: a shape with a courtyard is cut through the courtyard."""
    out, todo = [], [p]
    while todo:
        a = todo.pop()
        if a.geom_type != 'Polygon':
            todo += [q for q in getattr(a, 'geoms', [])]; continue
        if a.area < 4: continue
        holes = [h for h in a.interiors if shapely.Polygon(h).area > 12]
        if not holes: out.append(shapely.Polygon(a.exterior)); continue
        x = shapely.Polygon(holes[0]).centroid.x; l, b, r, t = a.bounds
        if not l + .1 < x < r - .1: out.append(shapely.Polygon(a.exterior)); continue
        a = shapely.Polygon(a.exterior, holes); todo += [a.intersection(shapely.box(l - 1, b - 1, x, t + 1)), a.intersection(shapely.box(x, b - 1, r + 1, t + 1))]
    return out


def roof(p, long_only):
    """The rectangles that make up a house's plan. A hipped roof on each, run through each other, is the real roof."""
    c = np.array(p.exterior.coords)[:-1]; m = p.minimum_rotated_rectangle
    if m.geom_type != 'Polygon': return []
    e = np.diff(np.array(p.exterior.coords), axis=0); L = np.hypot(*e.T); a = np.arctan2(e[:, 1], e[:, 0]); t = np.angle((np.exp(4j * a) * L).sum()) / 4
    co, si = np.cos(t), np.sin(t); q = np.c_[c[:, 0] * co + c[:, 1] * si, -c[:, 0] * si + c[:, 1] * co]; f = np.vstack([q, q[:1]]); d = np.abs(np.diff(f, axis=0)); square = L[(d.min(1) < .2 * d.max(1))].sum() / max(L.sum(), 1e-6)
    lo, hi = q.min(0), q.max(0)
    if square < .85 or long_only:
        if p.area < .8 * np.prod(hi - lo): return []
        rects = [(lo[0], hi[0], lo[1], hi[1])]
    else:
        def lines(v):
            v = np.sort(v); keep = [v[0]]
            for x in v[1:]:
                if x - keep[-1] > .9: keep.append(x)
            return np.array(keep)
        xs, ys = lines(q[:, 0]), lines(q[:, 1])
        if len(xs) < 2 or len(ys) < 2 or len(xs) > 12 or len(ys) > 12: return []
        cx, cy = (xs[1:] + xs[:-1]) / 2, (ys[1:] + ys[:-1]) / 2; gx, gy = np.meshgrid(cx, cy); full = shapely.contains_xy(shapely.Polygon(q), gx, gy); size = np.outer(np.diff(ys), np.diff(xs)); S = np.pad(full.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
        cand = [(i, j, k, l) for i in range(len(xs) - 1) for j in range(i + 1, len(xs)) for k in range(len(ys) - 1) for l in range(k + 1, len(ys)) if min(xs[j] - xs[i], ys[l] - ys[k]) > 2.2 and S[l, j] - S[k, j] - S[l, i] + S[k, i] == (j - i) * (l - k)]
        left = full.copy(); rects = []
        while cand and len(rects) < 5:
            gain = [(size[k:l, i:j] * left[k:l, i:j]).sum() for i, j, k, l in cand]; b = int(np.argmax(gain))
            if gain[b] < max(8, .06 * p.area): break
            i, j, k, l = cand[b]; left[k:l, i:j] = False; rects.append((xs[i], xs[j], ys[k], ys[l]))
    out = []
    for x0, x1, y0, y1 in rects:
        u, v = (x0 + x1) / 2, (y0 + y1) / 2; w, h = (x1 - x0) / 2, (y1 - y0) / 2; a = t
        if h > w: w, h, a = h, w, t + np.pi / 2
        out.append((u * co - v * si, u * si + v * co, w, h, a % np.pi))
    return out


def load():
    """Everything the squares need, in world metres."""
    half = np.load(RAW + 'land.npz')['half']; reach = radius(); land = np.load(RAW + 'land.npz'); T, top, banks = land['T'], land['top'], land['banks']
    gz = lambda x, y: sample(T, -half, -half, STEP, x, y)
    to = lambda g: shapely.transform(g, lambda c: ll2m(c) - [OX, OY])
    lim = shapely.box(-half, -half, half, half)
    # ---- buildings ----
    t = pq.read_table(RAW + 'building.parquet', columns=['geometry', 'height', 'num_floors', 'class', 'is_underground', 'bbox']); bb = t['bbox'].combine_chunks()
    mid = world(np.c_[(np.array(bb.field('xmin')) + np.array(bb.field('xmax'))) / 2, (np.array(bb.field('ymin')) + np.array(bb.field('ymax'))) / 2])
    under = np.array([bool(v) for v in t['is_underground'].to_pylist()]); keep = np.flatnonzero((np.abs(mid) < half - 60).all(1) & (np.hypot(*mid.T) < reach + 1500) & ~under); t = t.take(keep)
    g = to(shapely.from_wkb(t['geometry'].to_numpy(zero_copy_only=False))); bad = ~shapely.is_valid(g); g[bad] = shapely.make_valid(g[bad]); area = shapely.area(g); c = shapely.get_coordinates(shapely.centroid(g))
    h = t['height'].to_numpy(zero_copy_only=False).astype(float); fl = t['num_floors'].to_numpy(zero_copy_only=False).astype(float); cls = np.array(t['class'].to_pylist(), object)
    how = np.where(np.isfinite(h), 1, 0)
    fp = [q for q in json.load(open(RAW + 'fp.geojson'))['features'] if q['properties']['footprint_type'] == 'Structure']
    council = np.array([to(shapely.make_valid(shapely.geometry.shape(q['geometry']))) for q in fp], object); ch = np.array([(q['properties']['structure_max_elevation'] or 0) - (q['properties']['structure_min_elevation'] or 0) for q in fp], float)
    tree = STRtree(council); a, b = tree.query(g, predicate='intersects'); ov = shapely.area(shapely.intersection(g[a], council[b])); cover = np.bincount(a, ov, len(g)) / np.maximum(area, 1)
    # the council's height for the largest share of each outline, but a tower counts over its podium
    part = ov > .25 * area[a]; hc = np.zeros(len(g)); np.maximum.at(hc, a[part], ch[b[part]]); m = (hc > 2.2); h[m] = hc[m]; how[m] = 2
    drawn_city = np.array([w for w in walls_box()]); centre = (c[:, 0] > drawn_city[0]) & (c[:, 0] < drawn_city[2]) & (c[:, 1] > drawn_city[1]) & (c[:, 1] < drawn_city[3])
    have = drawn_mask(); done = centre & ((cover > .3) | have(c)) | shapely.contains_xy(HOLE, c[:, 0], c[:, 1])
    m = ~(h > 0) & (fl > 0); h[m] = fl[m] * 3.15 + 1.2; how[m] = 3
    rng = np.random.default_rng(7); r = rng.random(len(g)); r2 = rng.random(len(g))
    # against the ground model and against its own surroundings, so a school on a hill is not a tower
    near = nd.percentile_filter(top, 25, size=9); seen = sample(top, -half, -half, STEP, c[:, 0], c[:, 1]); seen = seen - np.maximum(gz(c[:, 0], c[:, 1]), sample(near, -half, -half, STEP, c[:, 0], c[:, 1]))
    m = ~(h > 0) & (area > 450); h[m] = np.clip(seen[m] * 1.1, 4.5, 60); how[m] = 4
    m = ~(h > 0); how[m] = 0; h[m] = np.where(area[m] < 45, 2.7 + r[m] * .5, np.where(r[m] < .28, 7.2 + r2[m] * 1.2, 4.9 + r2[m] * 1.0)); h[np.isin(cls, ['garage', 'shed', 'carport', 'roof'])] = np.minimum(h[np.isin(cls, ['garage', 'shed', 'carport', 'roof'])], 4)
    h = np.clip(h, 2.4, 320)
    for k, n in ((1, 'map'), (2, 'council'), (3, 'storeys'), (4, 'satellite'), (0, 'typical')): print(f'height from {n}: {((how == k) & (np.hypot(*c.T) < reach)).sum()}')
    hood = Image.new('L', (int(half) // 5, int(half) // 5), 0)                                    # 10 m: what the land is used for
    dr = ImageDraw.Draw(hood); lu = pq.read_table(RAW + 'land_use.parquet', columns=['geometry', 'class', 'subtype']).to_pylist(); areas = []
    PLAIN = {'park': 1, 'golf': 1, 'cemetery': 1, 'agriculture': 1, 'protected': 1}
    BY = dict(grass=1, garden=1, recreation_ground=1, pitch=2, track=5, playground=4, railway=6, dog_park=1, nature_reserve=1, meadow=1, allotments=1, pedestrian=5, plaza=5, green=2, fairway=2, tee=2, bunker=4, village_green=1, water_hazard=0)
    for q in lu:
        k = BY.get(q['class'], PLAIN.get(q['subtype'])); trade = 2 if q['class'] in ('retail', 'commercial') else 1 if q['subtype'] in ('developed', 'construction') else 0
        if k is None and not trade: continue
        s = to(shapely.make_valid(shapely.from_wkb(q['geometry'])))
        for p in getattr(s, 'geoms', [s]):
            if p.geom_type != 'Polygon' or p.area < 30 or not p.intersects(lim): continue
            if trade: dr.polygon([tuple(v) for v in (np.array(p.exterior.coords) + half) / 10], fill=trade)
            else: areas.append((k, p))
    for q in pq.read_table(RAW + 'land.parquet', columns=['geometry', 'class', 'subtype'], filters=[('class', 'not in', ['tree', 'tree_row'])]).to_pylist():
        k = {'forest': 3, 'shrub': 3, 'grass': 1, 'sand': 4, 'wetland': 1}.get(q['subtype'])
        if k is None: continue
        s = to(shapely.make_valid(shapely.from_wkb(q['geometry'])))
        for p in getattr(s, 'geoms', [s]):
            if p.geom_type == 'Polygon' and p.area > 30 and p.intersects(lim): areas.append((k, p))
    for q in pq.read_table(RAW + 'infrastructure.parquet', columns=['geometry', 'class'], filters=[('class', 'in', ['parking', 'pier', 'platform'])]).to_pylist():
        s = to(shapely.make_valid(shapely.from_wkb(q['geometry'])))
        for p in getattr(s, 'geoms', [s]):
            if p.geom_type == 'Polygon' and p.area > 60 and p.intersects(lim): areas.append((5, p))
    for q in pq.read_table(RAW + 'infrastructure.parquet', columns=['geometry', 'class'], filters=[('class', 'in', ['runway', 'taxiway'])]).to_pylist():
        s = to(shapely.from_wkb(q['geometry'])); s = s if 'Polygon' in s.geom_type else s.buffer(20 if q['class'] == 'runway' else 7.5, cap_style='flat'); areas += [(9, p) for p in getattr(shapely.make_valid(s), 'geoms', [s]) if p.geom_type == 'Polygon' and p.intersects(lim)]
    for p in water_shapes():
        s = to(p)
        s = shapely.make_valid(s).intersection(lim)
        for a in getattr(s, 'geoms', [s]):
            if a.geom_type == 'Polygon' and a.area > 40: areas.append((0, a))
    hood = np.array(hood); trade = hood[np.clip(((c[:, 1] + half) / 10).astype(int), 0, len(hood) - 1), np.clip(((c[:, 0] + half) / 10).astype(int), 0, len(hood) - 1)]; shops = trade == 2; trade = trade > 0
    big = (area > 700) & (h < 16)
    wall = np.where(big, rng.choice([6, 7, 8, 11, 5], len(g)), np.where(h > 14, rng.choice([5, 6, 7, 8, 9, 11, 3], len(g)), rng.choice(12, len(g), p=[.2, .13, .09, .13, .1, .13, .05, .05, .02, .03, .04, .03])))
    cover_ = np.where(big, rng.choice([4, 5, 8, 8, 3], len(g)), np.where(h > 14, rng.choice([4, 5, 7, 8], len(g)), rng.choice(10, len(g), p=[.2, .12, .08, .16, .12, .08, .1, .06, .03, .05])))
    style = np.where(h < 9, 0, np.where(h < 26, 1, np.where(r < .4, 2, np.where(r < .75, 4, 3)))); blank = (((trade & ~shops & (area > 900)) | ((area > 2500) & ~shops)) & (h < 14)) | ((area < 350) & (h > 90)); style[blank | (shops & (h < 9))] = 1
    return dict(half=half, T=T, banks=banks, wet=wet_at(areas, half), g=g, c=c, h=h, area=area, wall=wall, roof=cover_, style=style, blank=blank, flat=(h > 10.5) | (area > 620) | trade | blank, done=done, r=r2, areas=areas)


def wet_at(areas, half):
    """Whether a spot is water, on a 5 m grid."""
    im = Image.new('1', (2 * int(half) // 5,) * 2, 0); d = ImageDraw.Draw(im)
    for k, p in areas:
        if k: continue
        d.polygon([tuple(v) for v in (np.array(p.exterior.coords) + half) / 5], fill=1)
        for h in p.interiors: d.polygon([tuple(v) for v in (np.array(h.coords) + half) / 5], fill=0)
    m = np.array(im); return lambda x, y: bool(m[min(int((y + half) / 5), len(m) - 1), min(int((x + half) / 5), len(m) - 1)])


def walls():
    b = unzip(CITY + 'drawn/buildings.bin'); q = struct.unpack('<I', b[:4])[0]; return b, q, np.frombuffer(b, '<i4', q * 7, 16).reshape(7, q)


def walls_box():
    q = walls()[2] / 20; return q[[0, 2]].min(), q[[1, 3]].min(), q[[0, 2]].max(), q[[1, 3]].max()


def drawn_mask():
    """Where the drawn city already has a wall, on a 5 m grid."""
    q = walls()[2] / 20; m = np.zeros((1100, 1100), bool)
    for t in np.linspace(0, 1, 12):
        x, y = q[0] + (q[2] - q[0]) * t, q[1] + (q[3] - q[1]) * t; m[((y + 2750) / 5).astype(int), ((x + 2750) / 5).astype(int)] = True
    m = nd.binary_closing(m, iterations=1); return lambda p: m[np.clip(((p[:, 1] + 2750) / 5).astype(int), 0, 1099), np.clip(((p[:, 0] + 2750) / 5).astype(int), 0, 1099)]


def lift_down(D, keep=False):
    """The drawn city outside its paved streets came with the scan's ground, false hills and all. Bring those walls and trees to this one."""
    if keep: return np.frombuffer(unzip(CITY + 'drawn/trees.bin'), '<f4').reshape(-1, 7)
    b, n, q = walls(); q = q.copy(); x, y = (q[0] + q[2]) / 40, (q[1] + q[3]) / 40; out = ~shapely.contains_xy(HOLE, x, y); z = sample(D['T'], -D['half'], -D['half'], STEP, x, y)
    low = out & (q[4] <= q[6] + 60); q[6][low] = np.round(z[low] * 20); q[4][low] = np.round(z[low] * 20 - 20); print('walls put on the ground', int(low.sum()))
    open(CITY + 'drawn/buildings.bin', 'wb').write(gzip.compress(b[:16] + q.astype('<i4').tobytes() + b[16 + n * 28:], 9, mtime=0))
    t = np.frombuffer(unzip(CITY + 'drawn/trees.bin'), '<f4').reshape(-1, 7).copy(); out = ~shapely.contains_xy(HOLE, t[:, 0], t[:, 1]); t[out, 2] = sample(D['T'], -D['half'], -D['half'], STEP, t[out, 0], t[out, 1])
    open(CITY + 'drawn/trees.bin', 'wb').write(gzip.compress(t.astype('<f4').tobytes(), 9, mtime=0)); return t


def spread(G, start, slope):
    """The highest each point has to be, if a deck may fall away from the points in start by this slope and no faster."""
    best = dict(start); heap = [(-z, p) for p, z in best.items()]; heapq.heapify(heap)
    while heap:
        z, p = heapq.heappop(heap); z = -z
        if z < best[p]: continue
        for q, d in G[p]:
            if z - d * slope > best.get(q, -1e9): best[q] = z - d * slope; heapq.heappush(heap, (-best[q], q))
    return best


def bridge_heights(D, R, deck):
    """A bridge runs from the ground at one end to the ground at the other, and rises only as far as it must to clear
    the roads, railways and water it crosses."""
    half = D['half']; key = lambda p: (round(p[0]), round(p[1])); G = collections.defaultdict(list); ground = {key(p) for r in R if not r['up'] for p in r['line'].coords}
    land = lambda c, k: sample(D[k], -half, -half, STEP, c[:, 0], c[:, 1])
    for r in deck:
        r['line'] = shapely.segmentize(r['line'], 12); c = [key(p) for p in r['line'].coords]
        for p in c: G[p]
        for p, q in zip(c[:-1], c[1:]):
            if p != q: d = np.hypot(p[0] - q[0], p[1] - q[1]); G[p].append((q, d)); G[q].append((p, d))
    P = sorted(G); at = {p: k for k, p in enumerate(P)}; xy = np.array(P, float); bank, floor = land(xy, 'banks'), land(xy, 'T'); ends = np.array([p in ground for p in P])
    high = centre_decks(xy); own = np.isfinite(high); bank = np.where(own, high - .1, bank); ends |= own                   # what the centre already draws
    # straight from end to end: every point is the average of its neighbours
    i, j, w = np.array([(at[p], at[q], 1 / max(d, .5)) for p in P for q, d in G[p]]).T; i, j = i.astype(int), j.astype(int); n = len(P); part = connected_components(csr_matrix((w, (i, j)), (n, n)))[1]; held = np.bincount(part, ends, part.max() + 1)[part] > 0
    fix = ends | ~held; go = ~fix[i]; A = csr_matrix((np.r_[-w[go], np.where(fix, 1, np.bincount(i, w, n))], (np.r_[i[go], np.arange(n)], np.r_[j[go], np.arange(n)])), (n, n)); base = spsolve(A.tocsc(), np.where(fix, bank, 0)); base = np.where(held, base, bank + 6)
    # what passes underneath
    need = {}; tree = STRtree([r['line'] for r in R]); a, b = tree.query([r['line'] for r in deck], predicate='crosses')
    def raise_(line, c, h):
        q = np.array(line.coords); m = np.hypot(*(q - c).T); p = key(q[int(m.argmin())]); z = float(land(np.array([c]), 'T')[0]) + h
        need[p] = max(need.get(p, -1e9), z)
    for x, y in zip(a, b):
        r, o = deck[x], R[y]
        if o['up'] >= r['up']: continue
        h = 6 * r['up'] + .5 if o['up'] else 7 if o['k'] >= 16 else 6 if o['k'] < 9 else 4
        for g in getattr(r['line'].intersection(o['line']), 'geoms', [r['line'].intersection(o['line'])]):
            if g.geom_type == 'Point': raise_(r['line'], np.array(g.coords[0]), h)
    for p, z in zip(P, floor):
        if D['wet'](*p): need[p] = max(need.get(p, -1e9), z + 2)
    for r in deck:
        if r['k'] < 2:
            c = np.array(r['line'].coords)
            for x, y, wide, high in TALL_DECK:
                s = np.clip(1.5 - np.hypot(c[:, 0] - x, c[:, 1] - y) / wide, 0, 1); t = high * s * s * (3 - 2 * s)
                for p, z, g in zip(c, t, land(c, 'banks')):
                    if z > 6: need[key(p)] = max(need.get(key(p), -1e9), z + g)
    up = spread(G, need, .03); low = spread(G, {p: -z for p, z, e in zip(P, bank, ends) if e}, .075)                         # no steeper than this from an end
    z = np.array([min(max(h, up.get(p, -1e9), f + .3), -low[p] if p in low else 1e9) for p, h, f in zip(P, base, floor)]); z = np.where(ends, bank, z)
    m = np.bincount(i, minlength=n)
    for _ in range(4): z = np.where(ends, z, .5 * z + .5 * np.bincount(i, z[j], n) / np.maximum(m, 1))                          # ease the kinks
    for r in deck: r['z'] = np.round([z[at[key(p)]] + .1 for p in r['line'].coords], 2)
    print('bridge points', n, 'ends', int(ends.sum()), 'steepest, %:', np.percentile(np.abs(z[i] - z[j]) * w * 100, [50, 95, 99]).round(1))


def centre_decks(xy):
    """Heights of the bridges that tools/centre_ground.py made, where there is one."""
    if not os.path.exists(CITY + 'bridges.bin'): return np.full(len(xy), np.nan)
    b = unzip(CITY + 'bridges.bin'); size = struct.unpack('<I', b[:4])[0]; A = json.loads(b[4:4 + size])['a']; get = lambda k: np.frombuffer(b, '<' + A[k][0], A[k][2], 4 + size + A[k][1]); g = json.load(open(CITY + 'city.json'))['ground']; cols, rows = g['width'] // g['step'], g['height'] // g['step']
    H = np.full(cols * rows, np.nan); runs = get('runs').reshape(-1, 2); H[np.concatenate([np.arange(a, a + n) for a, n in runs])] = get('high') / 20; c, r = [np.floor((xy[:, k] - g[w]) / g['step']).astype(int) for k, w in ((0, 'west'), (1, 'south'))]; ok = (c >= 0) & (r >= 0) & (c < cols) & (r < rows)
    out = np.full(len(xy), np.nan); out[ok] = H[r[ok] * cols + c[ok]]; return out


def save_decks(D):
    """One small file with the height of every bridge, so the ground can change without making the squares again."""
    out = {}; at = {(r['k'], *np.round(np.array(r['line'].coords)[[0, -1]] * 4).astype(int).reshape(-1), len(r['line'].coords)): r['z'] for r in D['roads'] if r['up']}; lost = 0
    for f in sorted(os.listdir(OUT + 'near')):
        i, j = map(int, f[:-4].split('_')); b = unzip(OUT + 'near/' + f); size = struct.unpack('<I', b[:4])[0]; A = json.loads(b[4:4 + size])['a']
        if 'dk' not in A: continue
        get = lambda k: np.frombuffer(b, '<' + A[k][0], A[k][2], 4 + size + A[k][1]); v = get('dv').reshape(2, -1).T / 20 + [i * CELL, j * CELL]; zs = []; n = 0
        for k, c in zip(get('dk'), get('dc')):
            q = np.round(v[[n, n + c - 1]] * 4).astype(int).reshape(-1); z = at.get((int(k), *q, int(c)))
            if z is None: z = next((h for (k_, *e, c_), h in at.items() if k_ == k and c_ == c and np.abs(np.array(e) - q).max() < 2), None)
            if z is None: lost += 1; z = get('dz')[n:n + c] / 20
            zs.append(z); n += c
        out[f[:-4]] = np.round(np.concatenate(zs) * 20).astype('<i2')
    print('bridge heights KB', pack(OUT + 'decks.bin', out) // 1000, 'squares', len(out), 'bridges not found', lost)


def lines(D):
    """Roads and rails as centre lines. Stretches on bridges get heights of their own."""
    half = D['half']; t = pq.read_table(RAW + 'segment.parquet', columns=['geometry', 'names', 'class', 'subtype', 'subclass', 'road_flags', 'rail_flags', 'level_rules', 'access_restrictions', 'connectors', 'bbox']); bb = t['bbox'].combine_chunks()
    a, b = world(np.c_[np.array(bb.field('xmin')), np.array(bb.field('ymin'))]), world(np.c_[np.array(bb.field('xmax')), np.array(bb.field('ymax'))]); t = t.take(np.flatnonzero((b > -half).all(1) & (a < half).all(1)))
    R = []; meet = collections.Counter(); spot = {}
    for r in t.to_pylist():
        rail = r['subtype'] == 'rail'
        if r['subtype'] not in ('road', 'rail') or (r['class'] is None and not rail) or r['subclass'] in ('sidewalk', 'crosswalk', 'driveway', 'parking_aisle', 'cycle_crossing'): continue
        k = ('tram' if r['class'] == 'tram' else 'rail') if rail else r['class']
        if k not in KINDS: continue
        fl = (r['rail_flags'] if rail else r['road_flags']) or []; near = lambda name: [tuple(f['between'] or (0, 1)) for f in fl if name in f['values']]
        if any(near(n) for n in ('is_tunnel', 'is_abandoned', 'is_under_construction', 'is_indoor', 'is_disused')): continue
        lv = [(tuple(q['between'] or (0, 1)), q['value']) for q in (r['level_rules'] or [])]
        if any(v < 0 for _, v in lv): continue
        c = world(shapely.get_coordinates(shapely.from_wkb(r['geometry']))); s = shapely.LineString(c); one = any(q['access_type'] == 'denied' and (q['when'] or {}).get('heading') == 'backward' for q in (r['access_restrictions'] or []))
        name = (r['names'] or {}).get('primary') or ''; w = (3.4 if k == 'rail' else 3) if rail else (ONEWAY if one else WIDTH).get(k, WIDTH.get(k, 4)); w = min(w, 6) if r['subclass'] == 'link' else w; w = min(w, 3.6) if r['subclass'] == 'alley' else w
        cut = near('is_bridge'); up = max([v for _, v in lv] + [1]); at = sorted({0., 1., *[x for q in cut for x in q]})
        if not rail and KINDS.index(k) < 9:
            for q in r['connectors'] or []: meet[q['connector_id']] += 1 if 0 < q['at'] < 1 else .5; spot[q['connector_id']] = s.interpolate(q['at'], normalized=True).coords[0]
        for u, v in zip(at[:-1], at[1:]):
            if v - u < 1e-6: continue
            p = shapely.ops.substring(s, u, v, normalized=True)
            if p.geom_type == 'LineString' and p.length > .3: R.append(dict(k=KINDS.index(k), w=w, one=one, name=name, line=p, up=up if any(x <= u + 1e-6 and y >= v - 1e-6 for x, y in cut) else 0))
    deck = [r for r in R if r['up']]; bridge_heights(D, R, deck)
    joins = [spot[k] for k, v in meet.items() if v >= 1.5]; print('roads', len(R), 'of them on bridges', len(deck)); return R, np.array(joins)


D = {}
def polys(g): return [p for p in getattr(g, 'geoms', [g]) if p.geom_type == 'Polygon' and p.area > 1]
def runs(g): return [p for p in getattr(g, 'geoms', [g]) if p.geom_type == 'LineString' and p.length > .2]


def blend(table, which, weight):
    return np.round(np.average([[int(table[k][i:i + 2], 16) for i in (1, 3, 5)] for k in which], axis=0, weights=weight)).astype(int).tolist()


def cell(ij):
    i, j = ij; o = np.array([i * CELL, j * CELL], float); box = shapely.box(*o, *(o + CELL)); room = box.difference(HOLE)
    spare = box.buffer(12, join_style='mitre').difference(HOLE.buffer(-12, join_style='mitre'))      # the viewer trims roads to the square
    if room.area < 1: return None
    half = D['half']; rng = np.random.default_rng((i + 500) * 1000 + j + 500); gz = lambda x, y: sample(D['T'], -half, -half, STEP, x, y); A = {}; c = D['c']
    # ---- ground pieces ----
    V, I, K = [], [], []; n = 0; rank = [1, 3, 2, 4, 5, 6, 9, 0]; found = [(k, p.intersection(room.buffer(1, join_style='mitre'))) for k, p in [D['areas'][q] for q in D['areas_tree'].query(room, predicate='intersects')]]
    found = [(k, q) for k, p in found for q in polys(p)]; found.sort(key=lambda q: (rank.index(q[0]), -q[1].area))
    for k, p in found:
        p = p.simplify(.3)
        for p in polys(p):
            rr = [np.array(q.coords)[:-1] for q in [p.exterior, *p.interiors]]; v = np.concatenate(rr); t = ec.triangulate_float64(v, np.cumsum([len(q) for q in rr]).astype('u4')); V.append(v - o); I.append(t.astype(int) + n); K.append(np.full(len(t) // 3, k)); n += len(v)
    if n: A.update(gv=steps(np.concatenate(V)), gi=np.concatenate(I).astype('<u2' if n < 65536 else '<u4'), gk=np.concatenate(K).astype('u1'))
    # ---- roads ----
    names, rows, pts, decks, dz = [''], [], [], [], []; here = [D['roads'][q] for q in D['road_tree'].query(spare, predicate='intersects')]
    for r in here:
        nm = names.index(r['name']) if r['name'] in names else (names.append(r['name']) or len(names) - 1)
        if r['up']:
            # a bridge belongs to the square its middle is in
            m = r['line'].interpolate(.5, normalized=True)
            if not (o[0] <= m.x < o[0] + CELL and o[1] <= m.y < o[1] + CELL) or HOLE.contains(m): continue
            q = np.array(r['line'].coords); decks.append((r['k'], round(r['w'] * 10), nm, len(q))); dz.append(np.c_[(q - o), r['z']]); continue
        for p in runs(r['line'].intersection(spare)):
            p = p.simplify(.25); q = np.array(p.coords); rows.append((r['k'] | (32 if r['one'] else 0), round(r['w'] * 10), nm, len(q))); pts.append(q - o)
    if rows: q = np.array(rows); A.update(rk=q[:, 0].astype('u1'), rw=q[:, 1].astype('u1'), rn=q[:, 2].astype('<u2'), rc=q[:, 3].astype('<u2'), rv=steps(np.concatenate(pts)))
    if decks: q = np.array(decks); z = np.concatenate(dz); A.update(dk=q[:, 0].astype('u1'), dw=q[:, 1].astype('u1'), dn=q[:, 2].astype('<u2'), dc=q[:, 3].astype('<u2'), dv=np.round(z[:, :2] * 20).astype('<i4').T, dz=np.round(z[:, 2] * 20).astype('<i2'))
    # broken centre lines, stopping short of junctions
    J = D['joins']; J = J[((J > o - 20) & (J < o + CELL + 20)).all(1)]; clear = shapely.union_all(shapely.buffer(shapely.points(J), 11)) if len(J) else shapely.Polygon(); L = []
    for r in here:
        if r['k'] in (2, 3, 4) and not r['one'] and not r['up']:
            for p in runs(r['line'].intersection(spare).difference(clear)):
                if p.length > 8: L.append(np.array(p.simplify(.25).coords) - o)
    if L: A.update(lc=np.array([len(q) for q in L]).astype('<u2'), lv=steps(np.concatenate(L)))
    # ---- buildings ----
    ids = np.flatnonzero((c[:, 0] >= o[0]) & (c[:, 0] < o[0] + CELL) & (c[:, 1] >= o[1]) & (c[:, 1] < o[1] + CELL) & (D['area'] > 9)); solid = []; B = collections.defaultdict(list); M = []; low = []
    for q in ids:
        g = D['g'][q]; solid.append(g)
        if D['done'][q]: continue
        x, y = c[q]; z = float(gz(x, y)); h = float(D['h'][q]); pg = g.simplify(.35); pg = pg if pg.is_valid and pg.area > 5 else g
        r = pg.minimum_rotated_rectangle
        if r.geom_type == 'Polygon':
            rc = np.array(r.exterior.coords); e0, e1 = rc[1] - rc[0], rc[2] - rc[1]; l0, l1 = np.hypot(*e0), np.hypot(*e1); k = np.sqrt(max(.35, D['area'][q] / max(r.area, 1))); m = (rc[0] + rc[2]) / 2
            # shrunk so that the plain box covers as much ground as the real plan
            M.append((*(m - o), l0 / 2 * k, l1 / 2 * k, np.arctan2(e0[1], e0[0]) % np.pi, z, h, D['wall'][q], D['roof'][q], D['area'][q])); low.append((h < 13, pg, h, D['roof'][q], D['wall'][q], z, q))
        for p in simple(pg):
            p = shapely.geometry.polygon.orient(p); v = np.array(p.exterior.coords)[:-1]
            if len(v) > 250: v = np.array(p.simplify(1).exterior.coords)[:-1]
            if len(v) < 3 or len(v) > 250: continue
            t = ec.triangulate_float64(v, np.array([len(v)], 'u4')); rects = [] if D['flat'][q] or p.area < 24 else roof(p, False); base = gz(v[:, 0], v[:, 1])
            B['n'].append(len(v)); B['v'].append(v - o); B['tn'].append(len(t) // 3); B['t'].append(t); B['z'].append((base.min(), z)); B['h'].append(h); B['s'].append(D['style'][q] + (8 if D['blank'][q] else 0) + (16 if D['r'][q] < .3 else 0)); B['w'].append(D['wall'][q]); B['f'].append(D['roof'][q]); B['rn'].append(len(rects)); B['r'] += [(a - o[0], b - o[1], w, d, t_) for a, b, w, d, t_ in rects]
    if B['n']:
        z = np.array(B['z']); A.update(bn=np.array(B['n'], 'u1'), bv=steps(np.concatenate(B['v'])), bt=np.array(B['tn'], 'u1'), bi=np.concatenate(B['t']).astype('u1'), bl=np.round(z[:, 0] * 20).astype('<i2'), bz=np.round(z[:, 1] * 20).astype('<i2'), bh=np.round(np.array(B['h']) * 20).astype('<u2'), bs=np.array(B['s'], 'u1'), bw=np.array(B['w'], 'u1'), bf=np.array(B['f'], 'u1'), br=np.array(B['rn'], 'u1'))
        if B['r']: q = np.array(B['r']); A.update(hp=steps(q[:, :2]), hs=np.round(q[:, 2:4] * 20).astype('<u2').T, ha=np.round(q[:, 4] / np.pi * 65535).astype('<u2'))
    # ---- what stops a car or a walker: 1 m squares ----
    im = Image.new('L', (CELL, CELL), 0); d = ImageDraw.Draw(im); tr = lambda q: [tuple(v) for v in np.array(q)[:, :2] - o - .5]
    for q in D['tree'].query(box):
        for p in polys(D['g'][q]):
            d.polygon(tr(p.exterior.coords), fill=1)
            for hh in p.interiors: d.polygon(tr(hh.coords), fill=0)
    built = np.array(im) > 0
    for k, p in found:
        if k == 0:
            d.polygon(tr(p.exterior.coords), fill=2)
            for hh in p.interiors: d.polygon(tr(hh.coords), fill=0)
    wall = np.array(im) > 0; A['no'] = np.packbits(wall, axis=1, bitorder='little').reshape(-1)
    road = Image.new('L', (CELL, CELL), 0); d = ImageDraw.Draw(road)
    for r in here:
        if len(r['line'].coords) > 1: d.line(tr(r['line'].coords), fill=1, width=int(r['w'] + 2))
    shut = nd.binary_dilation(built, iterations=2) | (np.array(road) > 0) | (np.array(im) == 2)
    # ---- trees: mapped ones, then typical ones along streets, in parks and in back yards ----
    t = D['trees']; t = t[(t[:, 0] >= o[0]) & (t[:, 0] < o[0] + CELL) & (t[:, 1] >= o[1]) & (t[:, 1] < o[1] + CELL)]; made = []; mapped = len(t)
    for r in here:
        if r['k'] in (3, 4, 5, 6) and not r['up'] and r['line'].length > 25:
            for side in (-1, 1):
                for s in np.arange(9 + rng.random() * 8, r['line'].length - 8, 13):
                    if rng.random() > .62: continue
                    a, b = r['line'].interpolate(s), r['line'].interpolate(s + .5); e = np.array([b.x - a.x, b.y - a.y]); e /= max(np.hypot(*e), 1e-6); made.append((a.x - e[1] * side * (r['w'] / 2 + 1.7), a.y + e[0] * side * (r['w'] / 2 + 1.7), 5 + rng.random() * 6, 0, rng.integers(0, 3)))
    for k, p in found:
        if k in (1, 3) and p.area > 300:
            m = int(p.area / (110 if k == 3 else 900)); l, b, r_, t_ = p.bounds; q = rng.random((m * 2, 2)) * [r_ - l, t_ - b] + [l, b]; q = q[shapely.contains_xy(p, q[:, 0], q[:, 1])][:m]; made += [(x, y, 7 + rng.random() * 9, 0, rng.integers(0, 3)) for x, y in q]
    yard = rng.random((900, 2)) * CELL + o; lived = nd.zoom(nd.binary_dilation(built[::10, ::10], iterations=4).astype('u1'), 10, order=0) > 0; yard = yard[lived[(yard[:, 1] - o[1]).astype(int), (yard[:, 0] - o[0]).astype(int)]]; yard = yard[shapely.contains_xy(room, yard[:, 0], yard[:, 1])]; green = [p for k, p in found if k != 0]; g = shapely.union_all(green) if green else shapely.Polygon(); yard = yard[~shapely.contains_xy(g, yard[:, 0], yard[:, 1])]; made += [(x, y, 4 + rng.random() * 5, 0, rng.integers(0, 3)) for x, y in yard]
    used = np.zeros((126, 126), bool); out = []
    for q, own in [(r, 1) for r in t] + [(r, 0) for r in made]:
        x, y = q[0] - o[0], q[1] - o[1]
        if not (0 <= x < CELL and 0 <= y < CELL) or HOLE.contains(shapely.Point(q[0], q[1])): continue
        if not own and (used[int(y / 8), int(x / 8)] or shut[int(y), int(x)] or D['council_trees'](q[0], q[1])): continue
        if own and built[int(y), int(x)]: continue
        used[int(y / 8), int(x / 8)] = True; h = q[2]; out.append((x, y, h, h * (.3 + rng.random() * .12), q[4], gz(q[0], q[1]), own))
    # shuffled, so the plain view can use the first part of the list
    if out: q = np.array(out)[rng.permutation(len(out))]; TR = dict(tv=np.round(q[:, :2] * 50).astype('<u2').T, th=np.round(q[:, 2] * 8).astype('u1'), tr=np.round(q[:, 3] * 20).astype('u1'), tk=q[:, 4].astype('u1'), tz=np.round(q[:, 5] * 20).astype('<i2')); A.update(TR)
    size = pack(f'{OUT}near/{i}_{j}.bin', A, dict(names=names)); E = {}
    if M: q = np.array(M); E.update(mv=np.round(q[:, :2] * 20).astype('<i2').T, ms=np.round(q[:, 2:4] * 20).astype('<u2').T, ma=np.round(q[:, 4] / np.pi * 255).astype('u1'), mz=np.round(q[:, 5] * 20).astype('<i2'), mh=np.round(q[:, 6] * 10).astype('<u2'), mw=q[:, 7].astype('u1'), mf=q[:, 8].astype('u1'))
    if out: m = len(out) * 2 // 5; E.update(tv=TR['tv'][:, :m], th=TR['th'][:m], tr=TR['tr'][:m], tk=TR['tk'][:m], tz=TR['tz'][:m])
    size2 = pack(f'{OUT}mid/{i}_{j}.bin', E)
    # ---- far: neighbouring houses melt into one low block ----
    F = {}; house = [q for q in low if q[0]]; tall = [q for q in low if not q[0]]; S = []
    if house:
        u = shapely.union_all(shapely.buffer(np.array([q[1] for q in house], object), 5, join_style='mitre', quad_segs=1)).buffer(-5, join_style='mitre').simplify(4); ps = [p for p in polys(u) if p.area > 90]; T_ = STRtree(ps) if ps else None; got = collections.defaultdict(list)
        if ps:
            hc = shapely.points([c[q[6]] for q in house]); a, b = T_.query(hc, predicate='dwithin', distance=6)
            for x, y in zip(a, b): got[y].append(house[x])
        for k, p in enumerate(ps):
            e = got.get(k)
            if e: S.append((p, np.average([q[2] for q in e], weights=[q[1].area for q in e]) * .8, blend(ROOFS, [q[3] for q in e], [q[1].area for q in e]), blend(WALLS, [q[4] for q in e], [q[1].area for q in e])))
    for q in tall: S.append((q[1].simplify(2), q[2], blend(ROOFS, [q[3]], [1]), blend(WALLS, [q[4]], [1])))
    N = collections.defaultdict(list)
    for p, h, rf, wl in S:
        for p in simple(p):
            p = shapely.geometry.polygon.orient(p); v = np.array(p.exterior.coords)[:-1]
            if len(v) < 3 or len(v) > 250: continue
            t = ec.triangulate_float64(v, np.array([len(v)], 'u4')); z = gz(v[:, 0], v[:, 1]); N['n'].append(len(v)); N['v'].append(v - o); N['tn'].append(len(t) // 3); N['t'].append(t); N['z'].append((z.min(), z.mean())); N['h'].append(h); N['w'].append(wl); N['f'].append(rf)
    if N['n']: z = np.array(N['z']); F.update(bn=np.array(N['n'], 'u1'), bv=steps(np.concatenate(N['v'])), bt=np.array(N['tn'], 'u1'), bi=np.concatenate(N['t']).astype('u1'), bl=np.round(z[:, 0] * 20).astype('<i2'), bz=np.round(z[:, 1] * 20).astype('<i2'), bh=np.round(np.array(N['h']) * 20).astype('<u2'), cw=np.array(N['w'], 'u1').T, cf=np.array(N['f'], 'u1').T)
    # ---- the painted ground ----
    k = 2; im = Image.new('RGB', (CELL * k, CELL * k), LOT); d = ImageDraw.Draw(im); tr = lambda q: [tuple(v) for v in (np.array(q)[:, :2] - o) * k]
    for q in found: d.polygon(tr(q[1].exterior.coords), fill=PAINT[q[0]])
    for wide, col, pick in ((3.0, 8, range(2, 8)), (0, 9, range(0, 10))):
        for r in here:
            if r['k'] in pick: d.line(tr(r['line'].coords), fill=PAINT[col], width=int((r['w'] + wide * 2) * k), joint='curve')
    for r in here:
        if r['k'] > 9 and r['k'] != 17: d.line(tr(r['line'].coords), fill=PAINT[6 if r['k'] == 16 else 8], width=max(2, int(r['w'] * k)))
    im = im.transpose(Image.FLIP_TOP_BOTTOM); im.resize((512, 512), Image.BOX).save(f'{OUT}mid/{i}_{j}.webp', quality=78, method=6)
    return dict(ij=ij, near=size, mid=size2, F=F, im=im.resize((256, 256), Image.BOX), n=int((~D['done'][ids]).sum()), trees=(mapped, len(out)), tris=sum(B['tn']) + 2 * sum(B['n']) + 6 * sum(B['rn']))


def main():
    global D
    some = [tuple(map(int, s.split('_'))) for s in sys.argv[2].split(',')] if len(sys.argv) > 2 else None
    D = load(); reach = radius(); D['roads'], D['joins'] = lines(D)
    D['tree'] = STRtree(D['g']); D['road_tree'] = STRtree([r['line'] for r in D['roads']]); D['areas_tree'] = STRtree([p for _, p in D['areas']])
    old = lift_down(D, bool(some)); box = (old[:, 0].min(), old[:, 1].min(), old[:, 0].max(), old[:, 1].max()); inside = lambda x, y: (x > box[0]) & (x < box[2]) & (y > box[1]) & (y < box[3]) & ~np.any([(x > a) & (x < c) & (y > b) & (y < d) for a, b, c, d in GAPS], 0)
    rng = np.random.default_rng(5); ct = json.load(open(RAW + 'trees.json')); p = world([[q['longitude'], q['latitude']] for q in ct if q['latitude']]); dia = np.array([q['diameter_breast_height'] or 20 for q in ct if q['latitude']]); town = STRtree(shapely.points(p)); C_ = np.c_[p, np.clip(3 + dia * .22, 3.5, 24), 0 * dia, rng.integers(0, 3, len(p))]; C_ = C_[~inside(C_[:, 0], C_[:, 1])]
    o = pq.read_table(RAW + 'land.parquet', columns=['geometry'], filters=[('class', '=', 'tree')]); q = shapely.from_wkb(o['geometry'].to_numpy(zero_copy_only=False)); q = world(shapely.get_coordinates(q[shapely.get_type_id(q) == 0])); q = q[~inside(q[:, 0], q[:, 1]) & (np.abs(q) < D['half']).all(1)]; near = town.query(shapely.buffer(shapely.points(q), 6))[0]; q = q[~np.isin(np.arange(len(q)), near)]
    D['trees'] = np.vstack([C_, np.c_[q, 5 + rng.random(len(q)) * 8, 0 * q[:, 0], rng.integers(0, 3, len(q))]]); D['council_trees'] = inside
    for n in () if some else ('near', 'mid', 'far'): shutil.rmtree(OUT + n, ignore_errors=True); os.makedirs(OUT + n)
    m = int(np.ceil(reach / CELL)); todo = [(i, j) for i in range(-m, m) for j in range(-m, m) if np.hypot(i + .5, j + .5) * CELL < reach + 350]
    todo = some or todo
    with Pool(os.cpu_count()) as pool: got = [g for g in pool.imap_unordered(cell, todo, 1) if g]
    far = collections.defaultdict(list)
    for g in got: far[(g['ij'][0] // 4, g['ij'][1] // 4)].append(g)
    fs = 0
    for (a, b), gs in far.items():
        im = Image.new('RGB', (1024, 1024), LOT); arr = {}
        if some:
            im = Image.open(f'{OUT}far/{a}_{b}.webp').convert('RGB'); raw = unzip(f'{OUT}far/{a}_{b}.bin'); size = struct.unpack('<I', raw[:4])[0]; tags = tuple(f'{i}_{j}_' for i, j in todo)
            arr = {k: np.frombuffer(raw, '<' + kind, m, 4 + size + at) for k, (kind, at, m) in json.loads(raw[4:4 + size])['a'].items() if not k.startswith(tags)}
        for g in gs:
            i, j = g['ij']; im.paste(g['im'], ((i - a * 4) * 256, (3 - (j - b * 4)) * 256))
            for k, v in g['F'].items(): arr[f'{i}_{j}_{k}'] = v
        im.save(f'{OUT}far/{a}_{b}.webp', quality=78, method=6); fs += pack(f'{OUT}far/{a}_{b}.bin', arr)
    if some:
        info = json.load(open(OUT + 'index.json')); info.update(hole=PAVED, gaps=GAPS, cells=sorted([*c] for c in {*map(tuple, info['cells']), *(g['ij'] for g in got)}))
        json.dump(info, open(OUT + 'index.json', 'w'), separators=(',', ':'), ensure_ascii=False); print('squares made again', [(g['ij'], g['n']) for g in got]); save_decks(D); return
    save_decks(D)
    # suburb names, at a point inside each
    hoods = []
    t = pq.read_table(RAW + 'division_area.parquet', columns=['geometry', 'names', 'subtype', 'class'])
    for r in t.to_pylist():
        if r['subtype'] not in ('macrohood', 'locality') or r['class'] != 'land': continue
        g = shapely.transform(shapely.from_wkb(r['geometry']), lambda c: ll2m(c) - [OX, OY]); g = max(getattr(g, 'geoms', [g]), key=lambda p: p.area); g = shapely.make_valid(g) if not g.is_valid else g; q = g.representative_point() if not g.contains(g.centroid) else g.centroid
        if g.area > 8e7 or r['names']['primary'] in {h[0] for h in hoods}: continue
        if g.distance(shapely.Point(0, 0)) < reach: s = np.array(g.simplify(25).exterior.coords); hoods.append([r['names']['primary'], round(q.x), round(q.y), np.round(s).astype(int).reshape(-1).tolist()])
    json.dump(dict(reach=reach, half=int(D['half']), cell=CELL, hole=PAVED, gaps=GAPS, walls=WALLS, roofs=ROOFS, paint=PAINT, lot=LOT, kinds=KINDS, cells=sorted([*g['ij']] for g in got), hoods=hoods), open(OUT + 'index.json', 'w'), separators=(',', ':'), ensure_ascii=False)
    print('squares', len(got), 'buildings', sum(g['n'] for g in got), 'trees mapped and all', np.sum([g['trees'] for g in got], 0), 'most triangles in a square', max(g['tris'] for g in got))
    kb = lambda n, e: sum(os.path.getsize(f'{OUT}{n}/{f}') for f in os.listdir(OUT + n) if f.endswith(e)) / 1e6
    for n in ('near', 'mid', 'far'): print(n, 'MB', round(kb(n, 'bin'), 2), 'pictures', round(kb(n, 'webp'), 2))
    print('largest near file, KB', max(g['near'] for g in got) // 1000)


if __name__ == '__main__': main()
