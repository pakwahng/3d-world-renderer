"""Run after level_roads.py and clear_walls.cjs, then run suburbs_heights.py. Put the paved centre on measured ground.

The scan took roofs, lanes roofed by trees and whole viaducts for hills, so lanes climbed over them. The laser survey
knows better: wherever the centre's ground stands above it, the ground comes down, and with it the paving, the feet of
walls, the trees and the tram lines. Streets that really are bridges stay up, and become decks with room underneath.
Writes cities/melbourne/bridges.bin. Run once on a fresh build. Usage: python tools/centre_ground.py
"""
import sys; sys.argv = sys.argv[:1] + ['20000']
from suburbs import *
from scipy.spatial import cKDTree

# streets that are bridges here for longer than the map says: name, then the box they are in (x east, y north)
RAISED = [('La Trobe Street', (-1500, -1300, 100, 220)), ('Collins Street', (-1500, -1030, -700, -430)), ('Kings Way', (-720, -430, -1250, -1000)), ('', (-720, -430, -1250, -1000))]
# building sites that were pits when the scan was made (x east, y north): level now
PITS = [(30, 115, -135, -35), (-690, -585, 485, 580), (-1225, -1140, 5, 90), (660, 760, 455, 550)]
# Federation Square is a deck too, and drawn by hand; the survey leaves out Princes Bridge's ends and the road at
# Southbank Boulevard, and caught Lonsdale Street dug up
KEEP = [(95, 335, -405, -185), (120, 185, -445, -385), (190, 280, -725, -630), (375, 475, 595, 665)]
KEEP_STREETS = [('Batman Avenue', (480, 770, -330, -80))]                  # over the railway


def grid_at(g, a, x, y, order=1): return nd.map_coordinates(a, [(np.asarray(y, float) - g['south']) / 2 - .5, (np.asarray(x, float) - g['west']) / 2 - .5], order=order, mode='nearest')


def write(path, b): open(path, 'wb').write(gzip.compress(b, 9, mtime=0))


def laser(g, X, Y, G):
    lon, lat = Transformer.from_crs(28355, 4283, always_xy=True).transform(X + 319000 + OX, Y + 5813000 + OY); L = np.load(RAW + 'lidar.npz'); c, r = (lon - float(L['west'])) / float(L['each']) - .5, (float(L['north']) - lat) / float(L['each']) - .5
    c0, r0 = int(c.min()) - 3, int(r.min()) - 3; z = L['z'][r0:int(r.max()) + 4, c0:int(c.max()) + 4]; ok = np.isfinite(z); at = [r - r0, c - c0]
    part = nd.map_coordinates(ok.astype('f4'), at, order=1); A = nd.map_coordinates(np.where(ok, z, 0), at, order=1) / np.maximum(part, .01); return np.where(part > .6, A, G)


def street_files():
    for p in sorted(os.listdir(CITY + 'street')):
        i, j, a, e = map(int, p[:-4].split('_')); b = unzip(CITY + 'street/' + p); k, ni, z0 = struct.unpack('<IIf', b[:12]); v = np.frombuffer(b, '<u2', k * 3, 12).reshape(-1, 3).astype(float)
        at = (12 + k * 6 + k + 3) // 4 * 4; yield CITY + 'street/' + p, b, k, np.c_[(i - 12) * 500 + a * 125 - 2000 + v[:, 0] / 500, (j - 12) * 500 + e * 125 + 250 + v[:, 1] / 500, z0 + v[:, 2] / 100], np.frombuffer(b, '<u4', ni, at).reshape(-1, 3)


def main():
    info = json.load(open(CITY + 'city.json')); g = info['ground']; cols, rows = g['width'] // 2, g['height'] // 2
    G = np.cumsum(np.frombuffer(unzip(CITY + 'ground.bin'), '<i2').reshape(rows, cols), 1, dtype='i2') / 20; X, Y = np.meshgrid(g['west'] + 1 + 2 * np.arange(cols), g['south'] + 1 + 2 * np.arange(rows)); A = laser(g, X, Y, G); d = G - A
    box = lambda x, y, b: (x > b[0]) & (x < b[1]) & (y > b[2]) & (y < b[3])
    land = np.load(RAW + 'land.npz'); D = dict(half=int(land['half']), T=land['T'], banks=land['banks'], wet=lambda x, y: False); near = [r for r in lines(D)[0] if HOLE.intersects(r['line'])]
    # ---- which streets are bridges ----
    spines = []; frame = shapely.box(PAVED[0], PAVED[1], PAVED[2], PAVED[3])
    for r in near:
        named = [b for n, b in RAISED if n == r['name']]
        if r['k'] == 16 or not (named and (r['name'] or r['up'])) or (r['k'] > 8 and r['k'] != 17): continue
        c = np.array(shapely.segmentize(r['line'], 4).coords); on = grid_at(g, d, *c.T) > .5
        on &= np.any([box(*c.T, b) for b in named], 0)
        on = nd.binary_dilation(on, iterations=2 if kings(r) else 5) if on.any() else on; lab, n = nd.label(on)
        for q in range(1, n + 1):
            p = c[lab == q]
            if len(p) > 4: spines.append((shapely.LineString(p).intersection(frame), r))
    spines = [(l, r) for l, r in spines if l.length > 12]; print('bridge streets', sorted({(r['name'], KINDS[r['k']]) for _, r in spines}))
    # Kings Way was a jumble in the scan, so its height is worked out: up a ramp where it leaves the ground, then level
    prof = []; roads = []; trams = []
    for l, r in spines:
        c = np.array(shapely.segmentize(l, 4).coords)
        if kings(r): (trams if r['k'] == 17 else roads).append(c)
        else: prof.append(np.c_[c, nd.gaussian_filter1d(grid_at(g, G, *c.T), 4, mode='nearest'), np.zeros(len(c))])
    c = np.vstack(roads); link = {i: [] for i in range(len(c))}; k = 0; ends = []
    for q in roads:
        for i in range(k, k + len(q) - 1): m = np.hypot(*(c[i + 1] - c[i])); link[i].append((i + 1, m)); link[i + 1].append((i, m))
        ends += [k, k + len(q) - 1]; k += len(q)
    joined = {i: [j for j in ends if i != j and np.hypot(*(c[i] - c[j])) < 5] for i in ends}
    for i in ends: link[i] += [(j, np.hypot(*(c[i] - c[j]))) for j in joined[i]]
    way = np.full(len(c), 99.); todo = [i for i in ends if not joined[i] and grid_at(g, d, *c[[i]].T)[0] < 1.2 and c[i][1] > g['south'] + 5]; way[todo] = 0; line = np.repeat(np.arange(len(roads)), [len(q) for q in roads])
    for i in ends:                                             # lanes that split off part way along
        if joined[i] or i in todo: continue
        far = np.hypot(*(c - c[i]).T) + 99 * (line == line[i]); j = int(far.argmin())
        if far[j] < 9: link[i].append((j, far[j])); link[j].append((i, far[j]))
    while todo:
        i = todo.pop()
        for j, m in link[i]:
            if way[i] + m < way[j] - 1e-6: way[j] = way[i] + m; todo.append(j)
    low = lambda c: grid_at(g, nd.gaussian_filter(A, 4), *c.T)
    kw = [np.c_[c, low(c) + 6 * smooth((way - 25) / 80)]]; tree = cKDTree(c)
    for c in trams:  # the trams run between the lanes, then leave down a ramp of their own
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))]; f, i = tree.query(c); up = np.where(f < 9, kw[0][i, 2] - low(c), 0); h = (up - .1 * np.abs(s[:, None] - s)).max(1).clip(0); off = np.minimum(s if c[0][1] > g['south'] + 5 else 99, s[-1] - s if c[-1][1] > g['south'] + 5 else 99); kw.append(np.c_[c, low(c) + nd.gaussian_filter1d(np.minimum(h, off * .11), 2, mode='nearest')])
    prof += [np.c_[q, np.ones(len(q))] for q in kw]
    prof = np.vstack(prof); kw = prof[prof[:, 3] > 0]; tree = cKDTree(kw[:, :2])
    def ramp(x, y): f, i = tree.query(np.c_[x, y], k=10); w = 1 / (f + .5) ** 2; return (kw[i, 2] * w).sum(1) / w.sum(1)
    town = shapely.union_all([l.buffer(r['w'] / 2 + 7, cap_style='flat') for l, r in spines if not kings(r)]); south = shapely.union_all([l.buffer(r['w'] / 2 + .8, cap_style='flat') for l, r in spines if kings(r)]).buffer(1.5).buffer(-1.5).simplify(.3); room = shapely.union_all([town, south])
    old = prof[prof[:, 3] == 0]; near_old = cKDTree(old[:, :2])
    def across(x, y): f, i = near_old.query(np.c_[x, y], k=12); w = 1 / (f + 1) ** 2; return (old[i, 2] * w).sum(1) / w.sum(1)      # the same height right across a street
    def high(p): return (p[:, 2] - grid_at(g, A, p[:, 0], p[:, 1]) > .3) & (shapely.contains_xy(south.buffer(.02), p[:, 0], p[:, 1]) | (p[:, 2] > old[near_old.query(p[:, :2])[1], 2] - 1.5))
    files = []; lifted = []; paving = []
    for path, b, k, v, t in street_files():
        kind = np.frombuffer(b, 'u1', k, 12 + k * 6); v, t, kind, up = split(v, t, kind, room, high); k = len(v); ks = up & shapely.contains_xy(south.buffer(.02), v[:, 0], v[:, 1]); v[ks, 2] = ramp(v[ks, 0], v[ks, 1]) + .03; ks = up & ~ks; v[ks, 2] = across(v[ks, 0], v[ks, 1]) + .03
        files.append((path, b, kind, v, t)); lifted.append(up); tri = v[t[up[t].all(1)]][:, :, :2]; tri = tri[np.abs(cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])) > 1e-3] if len(tri) else tri
        if len(tri): paving.append(shapely.union_all(shapely.polygons(tri).tolist(), grid_size=.01))
    tidy = lambda s: [shapely.Polygon(p.exterior, [h for h in p.interiors if shapely.Polygon(h).area > 40]) for p in polys(s) if p.area > 60]
    decks = tidy(shapely.union_all(paving + [l.buffer(r['w'] / 2, cap_style='flat') for l, r in spines if not kings(r) and r['k'] != 17], grid_size=.01).difference(south.buffer(.1)).buffer(.6, join_style='mitre').buffer(-.5, join_style='mitre').simplify(.3)); kings_deck = tidy(south.intersection(frame))
    # ---- the railway viaducts: level from the station to the yards ----
    before = np.cumsum(np.frombuffer(gzip.decompress(os.popen('git show 3d08c80^:' + CITY + 'ground.bin').buffer.read()), '<i2').reshape(rows, cols), 1, dtype='i2') / 20
    track = []; height_at = []
    for r in near:
        if r['k'] != 16 or not r['up'] or 'iaduct' not in r['name']: continue
        l = shapely.segmentize(r['line'].intersection(frame), 5); c = np.array(l.coords); h = grid_at(g, before, *c.T); over = h - grid_at(g, A, *c.T); s = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))]; good = over > 3
        if good.sum() < 5: continue
        ends = np.flatnonzero(good)[[0, -1]]; z = np.interp(s, s[good], nd.percentile_filter(h[good], 80, 13)); way = np.minimum(s - s[ends[0]], s[ends[1]] - s) / 50; z = nd.gaussian_filter1d(np.maximum(z, grid_at(g, A, *c.T) + 5.6 * np.clip(way, 0, 1)), 6); c, z = c[ends[0]:ends[1] + 1], z[ends[0]:ends[1] + 1]
        print('viaduct', r['name'], c[0].round(), c[-1].round(), z[[0, len(z) // 2, -1]].round(1)); track.append(shapely.LineString(c).buffer(2.9, cap_style='flat')); height_at.append(np.c_[c, z])
    rail = [p for p in polys(shapely.union_all(track).buffer(1.2).buffer(-1.2).simplify(.3)) if p.area > 60] if track else []; tz = np.vstack(height_at) if track else np.zeros((0, 3))
    def rail_z(x, y): return nd_nearest(tz, x, y)
    # ---- the new ground ----
    w = np.clip((d - .2) / .5, 0, 1); w = w * w * (3 - 2 * w); keep = np.any([box(X, Y, b) for b in KEEP], 0); 
    for r in near:
        for n, b in KEEP_STREETS:
            if r['name'] == n: keep |= shapely.contains_xy(r['line'].buffer(r['w'] / 2 + 4), X, Y) & box(X, Y, b)
    w[keep] = 0; w[~box(X, Y, (g['west'], 1100, g['south'], 1500))] = 0
    for l, q in spines:                                        # a bank where a bridge meets the street
        for x, y in (l.coords[0], l.coords[-1]):
            if not kings(q) and x > g['west'] + 5: w *= smooth((np.hypot(X - x, Y - y) - 12) / 35)
    for b in PITS: w[box(X, Y, b)] = 1
    N = G * (1 - w) + A * w; N = np.where(w > .5, nd.gaussian_filter(N, .8), N); E = N - G; print('ground lowered on', int((E < -.5).sum() * 4), 'square metres, raised on', int((E > .5).sum() * 4))
    q = np.round(N * 20).astype('<i2'); s = q.copy(); s[:, 1:] = q[:, 1:] - q[:, :-1]; write(CITY + 'ground.bin', s.tobytes())
    move = lambda x, y: grid_at(g, E, x, y)
    def settle(x, y, z, up=0.):
        # small corrections keep kerbs and falls; where a whole hump went, things sit on the new ground
        e = move(x, y); k = np.clip((np.abs(e) - .4) / .6, 0, 1); return (z + e) * (1 - k) + (grid_at(g, N, x, y) + up) * k
    n = 0
    for (path, b, kind, v, t), up in zip(files, lifted):
        z = np.where(up, v[:, 2], settle(*v.T, .03)); raw = open(path, 'rb').read(2)
        if len(v) == struct.unpack('<I', b[:4])[0] and np.abs(z - np.frombuffer(b, '<u2', len(v) * 3, 12).reshape(-1, 3)[:, 2] / 100 - struct.unpack('<f', b[8:12])[0]).max() < .01: continue
        i, j, a, e = map(int, os.path.basename(path)[:-4].split('_')); o = np.c_[(v[:, 0] - ((i - 12) * 500 + a * 125 - 2000)) * 500, (v[:, 1] - ((j - 12) * 500 + e * 125 + 250)) * 500, (z - z.min()) * 100]
        out = struct.pack('<IIf', len(v), t.size, z.min()) + np.clip(np.round(o), 0, 65535).astype('<u2').tobytes() + kind.astype('u1').tobytes(); out += b'\0' * (-len(out) % 4) + t.astype('<u4').tobytes(); open(path, 'wb').write(gzip.compress(out, 9, mtime=0) if raw == b'\x1f\x8b' else out); n += 1
    print('street squares changed', n)
    top = shapely.union_all(decks + kings_deck)
    b = unzip(CITY + 'rails.bin'); k = struct.unpack('<I', b[:4])[0]; v = np.frombuffer(b, '<f4', k * 3, 8).reshape(-1, 3).copy(); v[:, 1] = np.where(shapely.contains_xy(top, v[:, 0], -v[:, 2]), v[:, 1], settle(v[:, 0], -v[:, 2], v[:, 1], .05)); write(CITY + 'rails.bin', b[:8] + v.astype('<f4').tobytes() + b[8 + k * 12:])
    b = unzip(CITY + 'drawn/ground.bin'); nx, ny, x0, y0 = struct.unpack('<IIff', b[:16]); v = np.frombuffer(b, '<i2', nx * ny, 16).reshape(ny, nx); x, y = np.meshgrid(x0 + np.arange(nx) * 10, y0 + np.arange(ny) * 10); write(CITY + 'drawn/ground.bin', b[:16] + np.round(v + move(x, y) * 20).astype('<i2').tobytes() + b[16 + nx * ny * 2:])
    t = np.frombuffer(unzip(CITY + 'drawn/trees.bin'), '<f4').reshape(-1, 7).copy(); on = shapely.contains_xy(top, t[:, 0], t[:, 1]) | ~shapely.contains_xy(HOLE, t[:, 0], t[:, 1]); t[:, 2] = np.where(on, t[:, 2], settle(t[:, 0], t[:, 1], t[:, 2])); write(CITY + 'drawn/trees.bin', t.astype('<f4').tobytes())
    # walls keep their tops and reach down to the new ground
    b, m, q = walls(); q = q.copy(); x, y = (q[0] + q[2]) / 40, (q[1] + q[3]) / 40; e = np.minimum(np.minimum(move(q[0] / 20, q[1] / 20), move(q[2] / 20, q[3] / 20)), move(x, y)); on = shapely.contains_xy(HOLE, x, y) & (np.abs(e) > .1) & (q[4] <= q[6] + 60)
    q[4][on] += np.minimum(np.round(e[on] * 20), 0).astype(int); q[6][on] += np.round(move(x, y)[on] * 20).astype(int); write(CITY + 'drawn/buildings.bin', b[:16] + q.astype('<i4').tobytes() + b[16 + m * 28:]); print('walls lengthened', int(on.sum()))
    f = json.load(open(CITY + 'drawn/fronts.json')); n = 0
    for r in f['fronts']:
        p, u = np.array(r['p']), np.array(r['q']); o = np.array([(u - p)[1], -(u - p)[0]]) / max(np.hypot(*(u - p)), .1) * 2; k = np.linspace(0, 1, len(r['g']))[:, None]; c = p + (u - p) * k + o; e = move(*c.T)
        if np.abs(e).max() > .15: r['g'] = [round(float(z + h), 2) for z, h in zip(r['g'], e)]; n += 1
    json.dump(f, open(CITY + 'drawn/fronts.json', 'w'), separators=(',', ':'), ensure_ascii=False); print('street fronts moved', n)
    # ---- the decks: a height for every 2 m square on them, and something to look at from below ----
    layer = np.full((rows, cols), -32768, '<i2'); V, C_, F = [], [], []; pale, dim, side, bed = (186, 184, 176), (120, 118, 114), (150, 148, 142), (140, 132, 120)
    def quad(p, c): V.extend(p); C_.extend([c] * len(p)); F.extend((len(V) - len(p) + np.array([0, 1, 2, 0, 2, 3])).tolist())
    for ps, zf, own in ((decks, across, False), (kings_deck, ramp, 'road'), (rail, rail_z, 'rail')):
        for p in ps:
            p = shapely.geometry.polygon.orient(shapely.segmentize(p, 8)); m = shapely.contains_xy(p.buffer(1.2), X, Y); layer[m] = np.round(zf(X[m], Y[m]) * 20)
            rr = [np.array(r.coords)[:-1] for r in (p.exterior, *p.interiors)]; v = np.concatenate(rr); t = ec.triangulate_float64(v, np.cumsum([len(r) for r in rr]).astype('u4')).reshape(-1, 3); z = zf(*v.T); gap = z - grid_at(g, N, *v.T); thick = np.clip(gap - .1, .1, 1.2)
            k = len(V); V += np.c_[v, z - thick].tolist(); C_ += [dim] * len(v); F += (t[:, ::-1] + k).reshape(-1).tolist()
            if own: k = len(V); V += np.c_[v, z].tolist(); C_ += [bed if own == 'rail' else (92, 95, 99)] * len(v); F += (t + k).reshape(-1).tolist()
            at = 0
            for r in rr:
                n = len(r)
                for a in range(n):
                    i, j = at + a, at + (a + 1) % n
                    if min(gap[i], gap[j]) < .7: continue                                                              # where it meets the street
                    A0, B0 = v[i], v[j]
                    if frame.exterior.distance(shapely.Point((A0 + B0) / 2)) < 1: continue                             # it runs on, drawn by the suburbs
                    rise = .5 if own == 'rail' else 1.0
                    quad([[*A0, z[i] - thick[i]], [*B0, z[j] - thick[j]], [*B0, z[j] + rise], [*A0, z[i] + rise]], pale)
                at += n
            # piers, clear of the streets below
            for x, y in piers(p):
                h = float(zf(np.array([x]), np.array([y]))[0]); f_ = float(grid_at(g, N, [x], [y])[0])
                if h - f_ < 4 or any(o['line'].distance(shapely.Point(x, y)) < o['w'] / 2 + 1.5 for o in near if not o['up'] and o['k'] in range(9)): continue
                c = [(x - .7, y - .7), (x + .7, y - .7), (x + .7, y + .7), (x - .7, y + .7)]
                for a in range(4): quad([[*c[a], f_ - 1], [*c[(a + 1) % 4], f_ - 1], [*c[(a + 1) % 4], h - 1], [*c[a], h - 1]], side)
    V = np.array(V, '<f4'); V = np.c_[V[:, 0], V[:, 2], -V[:, 1]].astype('<f4'); flat = layer.reshape(-1); on = np.flatnonzero(flat > -32768); cut = np.flatnonzero(np.diff(on) > 1); a = np.r_[on[0], on[cut + 1]]; e = np.r_[on[cut], on[-1]] + 1
    print('bridges.bin KB', pack(CITY + 'bridges.bin', dict(pos=V.reshape(-1), col=np.array(C_, 'u1').reshape(-1), index=np.array(F, '<u4'), runs=np.c_[a, e - a].astype('<u4').reshape(-1), high=flat[on])) // 1000, 'triangles', len(F) // 3)
    # ---- street lines on the decks carry their height, so a car can be put down on them ----
    j = json.load(open(CITY + 'roads.json')); out = []; n = 0
    for r in j['roads']:
        l = shapely.LineString(r[2]) if len(r[2]) > 1 else None
        if l is None or len(r) > 4 or not any(r[0] == s['name'] for _, s in spines) or not l.intersects(top): out.append(r); continue
        for p in runs(l.difference(top)): out.append([r[0], r[1], np.round(p.coords, 1).tolist(), *r[3:]])
        for p in runs(l.intersection(top)): c = np.array(shapely.segmentize(p, 12).coords); out.append([r[0], r[1], np.round(c, 1).tolist(), r[3] if len(r) > 3 else 1, np.round(ramp(*c.T) if r[0] == 'Kings Way' else across(*c.T), 2).tolist()]); n += 1
    j['roads'] = out; json.dump(j, open(CITY + 'roads.json', 'w'), separators=(',', ':'), ensure_ascii=False); print('street lines on bridges', n)


def smooth(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)


def kings(r): return r['name'] in ('Kings Way', '')


def split(v, t, kind, room, high):
    """Cut paving along the edge of a bridge, so that each piece is all up or all down."""
    box = shapely.box(*v[:, :2].min(0), *v[:, :2].max(0))
    if not room.intersects(box): return v, t, kind, np.zeros(len(v), bool)
    near = room.intersection(box.buffer(1)); T = shapely.polygons(v[t][:, :, :2]); shapely.prepare(near); inside = shapely.contains(near.buffer(.01), T); touch = shapely.intersects(near, T) & ~inside; V, F, K, U = [], [], [], []; n = 0
    plain = ~inside & ~touch
    for pick, up in ((plain, False), (inside, True)):
        if pick.any():
            at, back = np.unique(t[pick], return_inverse=True); q = v[at]; F.append(back.reshape(-1) + n); V.append(q); K.append(kind[at]); U.append(high(q) & up); n += len(at)
    for i in np.flatnonzero(touch):
        p = v[t[i]]; m = np.c_[p[:, :2], np.ones(3)]
        if abs(np.linalg.det(m)) < 1e-4: continue
        plane = np.linalg.solve(m, p[:, 2])
        for piece, up in ((T[i].intersection(near), True), (T[i].difference(near), False)):
            for a in polys_small(piece):
                r = [np.array(h.coords)[:-1] for h in (a.exterior, *a.interiors)]; q = np.concatenate(r); f = ec.triangulate_float64(q, np.cumsum([len(h) for h in r]).astype('u4')).astype(int); q = np.c_[q, q @ plane[:2] + plane[2]]
                F.append(f + n); V.append(q); K.append(np.full(len(q), kind[t[i][0]])); U.append(high(q) & up); n += len(q)
    return np.concatenate(V), np.concatenate(F).reshape(-1, 3), np.concatenate(K), np.concatenate(U)


def polys_small(g): return [p for p in getattr(g, 'geoms', [g]) if p.geom_type == 'Polygon' and p.area > .01]


def cross(a, b): return a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]


def nd_nearest(t, x, y):
    return t[cKDTree(t[:, :2]).query(np.c_[x, y])[1], 2]


def piers(p):
    """A pier about every 18 m, on a fixed grid inside the deck."""
    l, b, r, t = p.bounds; inner = p.buffer(-1.6); out = []
    for x in np.arange(np.floor(l / 18) * 18, r, 18):
        for q in runs(inner.intersection(shapely.LineString([(x, b), (x, t)]))): out += [(x, q.interpolate(s).y) for s in ([q.length / 2] if q.length < 14 else np.linspace(1, q.length - 1, int(q.length // 12) + 1))]
    return out


if __name__ == '__main__': main()
