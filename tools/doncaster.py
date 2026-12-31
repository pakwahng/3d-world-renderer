"""Doncaster, step 3. Add what the detailed houses, shops and towers of one suburb need to its squares.

Changes only the squares that suburbs.py already made there: colours and heights, which wall faces the street, where
the garage and drive are, front fences, signs, and the larger buildings described in doncaster_marks.py. The viewer
turns it into walls, windows and roofs as someone comes close (app/houses.js). Safe to run again.
Usage: python tools/doncaster.py
"""
import sys; sys.argv = sys.argv[:1]
from suburbs import *
from doncaster_marks import MARKS
from doncaster_homes import HOMES

HOOD, PLOT = 'Doncaster', 200
# colours seen in Bob Tan's April 2023 aerial photos, added after the shared ones
MORE_WALLS = ['#a0583c', '#7b5140', '#a98d6b', '#cdbd9c', '#ecebe6', '#8c8f90', '#5b4a40', '#4b4f52', '#b86a42', '#6d6a64', '#e2ddd0', '#c98a5a', '#cfcbc0']
MORE_ROOFS = ['#74716c', '#6b5a50', '#8a837a', '#b3603c', '#474b4f', '#d3d6d4', '#5f5650', '#948d86', '#8a5a48', '#5d6570']
W0, R0 = len(WALLS), len(ROOFS)
SHOP = {'retail', 'commercial', 'office', 'warehouse', 'supermarket', 'kiosk'}
NOT_SHOPS = ('real_estate', 'home', 'professional', 'b2b', 'corporate', 'construction', 'counsel', 'travel', 'lodging', 'historic', 'parking', 'organ', 'school', 'college', 'community', 'event', 'delivery', 'sport_league')


def unpack(path):
    b = gzip.decompress(open(path, 'rb').read()); n = struct.unpack('<I', b[:4])[0]; head = json.loads(b[4:4 + n]); a = head.pop('a')
    return {k: np.frombuffer(b, '<' + t if t[1] != '1' else t, c, 4 + n + at).copy() for k, (t, at, c) in a.items()}, head


def unstep(q): return np.cumsum(q.reshape(2, -1).T.astype('i8'), axis=0).astype('<i2') / 20


LAND = {}


def plant(A, new, drop):
    """Add garden trees to the end of a square's list, or take the last ones off again."""
    cols = dict(th=(2, 8, 'u1'), tr=(3, 20, 'u1'), tk=(4, 1, 'u1'), tz=(5, 20, '<i2')); tv = A['tv'].reshape(2, -1) if 'tv' in A else np.zeros((2, 0), '<u2')
    if drop: A['tv'] = tv[:, :-drop]; A.update({k: A[k][:-drop] for k in cols}); return A
    A['tv'] = np.hstack([tv, np.round(new[:, :2] * 50).astype('<u2').T]); A.update({k: np.r_[A.get(k, np.zeros(0, t)), np.round(new[:, c] * s).astype(t)] for k, (c, s, t) in cols.items()}); return A


def green_up(_, path, yard, o, size):
    """The painted ground further off: bare lots become gardens."""
    im = Image.open(path).convert('RGB'); n = im.width; k = n / size; mask = Image.new('L', im.size, 0); d = ImageDraw.Draw(mask)
    for p in polys(yard):
        for ring, on in [(p.exterior, 1), *[(q, 0) for q in p.interiors]]: d.polygon([tuple(v) for v in (np.array(ring.coords) - o) * [k, -k] + [0, n]], fill=on)
    a = np.array(im).astype(int); on = (np.array(mask) > 0) & (np.abs(a - LOT).sum(2) < 34)
    if on.any(): a[on] = (134, 150, 104); Image.fromarray(a.astype('u1')).save(path, quality=82, method=6)


def told(own, o, q):
    """What the viewer needs to know about a house described by hand, with places measured from its square's corner."""
    out = {k: v for k, v in own['own'].items() if k not in ('drives', 'port', 'entry')} | dict(carport=int(own['garage'] < 0))
    if 'port' in own['own']: x0, y0, x1, y1 = own['own']['port']; out['port'] = [round(float(a), 2) for a in (x0 + 13000 - o[0], y0 + 3000 - o[1], x1 + 13000 - o[0], y1 + 3000 - o[1])]
    if 'entry' in own['own']:                                                                      # which side of the outline, and how far along it
        x = shapely.Point(own['own']['entry'][0] + 13000, own['own']['entry'][1] + 3000); sides = [shapely.LineString([q[k], q[(k + 1) % len(q)]]) for k in range(len(q))]; k = min(range(len(q)), key=lambda k: sides[k].distance(x)); out['entry'] = [k, round(float(sides[k].project(x)), 2)]
    return out

def storeys(r, h):
    """How many floors a house has. The map's own count comes first. Satellite heights tell little: single
    storey houses here reach 5.3 m and half of the two storey ones measure under 4.9 m. So two only when it is clear."""
    n = r.get('num_floors')
    return min(int(n), 3) if n else 2 if h > 5.4 else 1


def addresses(clip, tree, G):
    """The streets each building's addresses are in, most common first, and how many addresses it has."""
    got = collections.defaultdict(list)
    for r in pq.read_table(RAW + 'address.parquet', columns=['geometry', 'street']).to_pylist():
        p = shapely.transform(shapely.from_wkb(r['geometry']), lambda c: ll2m(c) - [OX, OY])
        if not clip.contains(p) or not r['street']: continue
        near = [int(k) for k in tree.query(p.buffer(20)) if G[k].area > 60]
        if near: k = min(near, key=lambda k: G[k].distance(p)); got[k].append((G[k].distance(p) > .01, r['street'].upper())) if G[k].distance(p) < 20 else None
    return {k: ([a for a, _ in collections.Counter(s for _, s in v).most_common()], sum(not out for out, _ in v)) for k, v in got.items()}


def reroof(A, at, v, o, on):
    """Pitched roofs for houses whose outline was too ragged for one: tidy the outline first."""
    old = np.r_[0, np.cumsum(A['br'].astype(int))]; hp, hs, ha = np.round(unstep(A['hp']) * 20).T, A['hs'].reshape(2, -1), A['ha']; P, S_, H, n, made = [], [], [], [], 0
    for b in range(len(A['br'])):
        k = slice(old[b], old[b + 1]); rects = []
        if on[b]:
            p = shapely.Polygon(v[at[b]:at[b + 1]]).buffer(0)
            for tidy in (.8, 1.5, 2.2):
                q = p.simplify(tidy); rects = roof(q, False) if q.geom_type == 'Polygon' and q.is_valid else []
                if rects: break
        if rects: made += 1; R = np.array(rects, float); P.append(np.round((R[:, :2] - o) * 20).T); S_.append(np.round(R[:, 2:4] * 20).T); H.append(np.round(R[:, 4] % np.pi / np.pi * 65535)); n.append(len(R))
        else: P.append(hp[:, k]); S_.append(hs[:, k]); H.append(ha[k]); n.append(A['br'][b])
    A.update(hp=steps(np.hstack(P).T / 20), hs=np.hstack(S_).astype(A['hs'].dtype), ha=np.concatenate(H).astype(A['ha'].dtype), br=np.array(n, 'u1')); return made


def roads(clip):
    out = []
    for r in pq.read_table(RAW + 'segment.parquet', columns=['geometry', 'class', 'subtype', 'subclass', 'access_restrictions', 'names']).to_pylist():
        if r['subtype'] != 'road' or r['class'] not in KINDS[:9] or r['subclass'] in ('driveway', 'parking_aisle'): continue
        g = shapely.LineString(world(shapely.get_coordinates(shapely.from_wkb(r['geometry']))))
        if not g.intersects(clip): continue
        one = any(q['access_type'] == 'denied' and (q['when'] or {}).get('heading') == 'backward' for q in (r['access_restrictions'] or []))
        w = (ONEWAY if one else WIDTH).get(r['class'], WIDTH[r['class']]); w = min(w, 3.6) if r['subclass'] == 'alley' else w
        out.append((g, w, r['class'], (r['names'] or {}).get('primary')))
    return out


def edges(v):
    e = np.roll(v, -1, 0) - v; L = np.maximum(np.hypot(*e.T), 1e-6); return e / L[:, None], L, np.c_[e[:, 1], -e[:, 0]] / L[:, None]


def main():
    LAND.update(np.load(RAW + 'land.npz')) if os.path.exists(RAW + 'land.npz') else LAND.update(ground())
    info = json.load(open(OUT + 'index.json')); hood = next(h for h in info['hoods'] if h[0] == HOOD)
    area = shapely.Polygon(np.array(hood[3]).reshape(-1, 2)); clip = area.buffer(80)
    info['walls'], info['roofs'] = WALLS + MORE_WALLS, ROOFS + MORE_ROOFS; info['fine'] = PLOT
    json.dump(info, open(OUT + 'index.json', 'w'), separators=(',', ':'), ensure_ascii=False)
    # ---- the map ----
    t = pq.read_table(RAW + 'building.parquet', columns=['geometry', 'class', 'subtype', 'names', 'num_floors', 'height', 'roof_shape']).to_pylist()
    to = lambda w: shapely.make_valid(shapely.transform(shapely.from_wkb(w), lambda c: ll2m(c) - [OX, OY]))
    for r in t: r['g'] = to(r['geometry'])
    t = [r for r in t if r['g'].intersects(clip)]; G = np.array([r['g'] for r in t], object); tree = STRtree(G)
    road = roads(clip); lines_ = [r[0] for r in road]; rt = STRtree(lines_)
    near_road = lambda p: min(((lines_[k].distance(p) - road[k][1] / 2 + (14 if road[k][2] == 'service' else 0), k) for k in rt.query(p.buffer(90))), default=(1e9, None))
    shops = collections.defaultdict(list)
    for r in pq.read_table(RAW + 'place.parquet').to_pylist():
        p = to(r['geometry']); c = (r.get('categories') or {}).get('primary') or ''
        if not area.contains(p) or (r['confidence'] or 0) < .7 or not c or any(w in c for w in NOT_SHOPS): continue
        i = tree.query_nearest(p, max_distance=12)
        if len(i) and len(r['names']['primary']) < 30: shops[int(i[0])].append((-r['confidence'], r['names']['primary']))
    homes_on = addresses(clip.buffer(60), tree, G); marks = []
    for m in MARKS:
        i = tree.query(shapely.Point(m['at'][0] + 13000, m['at'][1] + 3000).buffer(3), predicate='intersects'); assert len(i), m['at']; k = min(i, key=lambda k: G[k].area); marks.append((G[k], m, int(k)))
    marked = {i: m for _, m, i in marks}; seen_homes = {}
    for m in HOMES: i = tree.query(shapely.Point(m['at'][0] + 13000, m['at'][1] + 3000), predicate='intersects'); assert len(i), m['at']; seen_homes[int(min(i, key=lambda k: G[k].area))] = m
    assert len(seen_homes) == len(HOMES)
    made = collections.Counter(); yards = []; fence_tree = []; recolour = []
    cells = sorted({(int(np.floor(x / CELL)), int(np.floor(y / CELL))) for x in np.arange(area.bounds[0], area.bounds[2] + 99, 100) for y in np.arange(area.bounds[1], area.bounds[3] + 99, 100)})
    for i, j in cells:
        path = f'{OUT}near/{i}_{j}.bin'; A, head = unpack(path); o = np.array([i, j]) * CELL
        A['bs'] = A.setdefault('bo', A['bs'].copy()).copy(); A['bh'] = A.setdefault('ho', A['bh'].copy()).copy()      # how suburbs.py had them
        for k in ('fd', 'yv', 'fv', 'fk', 'gyv', 'gyi'): A.pop(k, None)
        extra = head.pop('planted', 0)
        if extra: A = plant(A, None, extra)
        rng = np.random.default_rng(i * 1000 + j); n = A['bn'].astype(int); at = np.r_[0, np.cumsum(n)]; v = unstep(A['bv']) + o
        mid_ = [shapely.Polygon(v[at[b]:at[b + 1]]).buffer(0) for b in range(len(n))]; own = [next(iter(tree.query(p.representative_point(), predicate='intersects')), -1) for p in mid_]
        made['roofs'] += reroof(A, at, v, o, [not A['br'][b] and 60 < p.area < 620 and A['ho'][b] < 210 and area.contains(p.centroid) and own[b] >= 0 and own[b] not in marked and t[own[b]].get('roof_shape') != 'flat' and t[own[b]]['class'] not in (*SHOP, 'school', 'apartments', 'roof', 'carport') and not A['bo'][b] & 8 for b, p in enumerate(mid_)])
        plots = np.zeros(len(n), 'u1'); homes = []; blocks = []; signs = []; drives = []; wide_drives = []; fences = []; seen = set()
        for b in range(len(n)):
            q = v[at[b]:at[b + 1]]; p = shapely.Polygon(q); p = p if p.is_valid else p.buffer(0); c = np.array(p.centroid.coords[0])
            if not area.contains(shapely.Point(c)): continue
            hit = tree.query(p.representative_point(), predicate='intersects'); w = int(hit[0]) if len(hit) else -1; r = t[w] if w >= 0 else dict(names=None, num_floors=None); cls = r.get('class'); r['class'] = cls
            plots[b] = 1 + int((c[1] - o[1]) // PLOT) * 5 + int((c[0] - o[0]) // PLOT); h = A['bh'][b] / 20; m = marked.get(w); own = seen_homes.get(w); u, L, N = edges(q)
            party = [k for k in range(len(q)) if L[k] > 1 and any(x != w for x in tree.query(shapely.Point((q[k] + q[(k + 1) % len(q)]) / 2 + N[k] * .7), predicate='intersects'))]
            d, k = near_road(shapely.Point(c)); face = None; streets, doors = homes_on.get(w, ([], 0))
            for s in streets:                                                                      # the street in its address, not just the nearest one
                named = [(lines_[x].distance(shapely.Point(c)), x) for x in rt.query(shapely.Point(c).buffer(70)) if (road[x][3] or '').upper() == s]
                if named: made['turned'] += min(named)[1] != k and road[min(named)[1]][3] != road[k][3]; k = min(named)[1]; d = min(named)[0] - road[k][1] / 2; break
            if k is not None: x = lines_[k].interpolate(lines_[k].project(shapely.Point(c))); face = np.array([x.x, x.y]) - c; face /= max(np.hypot(*face), .1)
            if m:
                A['bh'][b] = round(max(z1 for *_, z1 in [(0, s['z'][1]) for s in m['parts']]) * 20) if not m.get('low') else round(m['low'] * 20); A['bs'][b] = 1 if m.get('low') or A['bh'][b] < 520 else 2 if m['parts'][0]['s'] == 'dark' else 4
                near = m['wall']; A['bw'][b] = nearest(info['walls'], near); A['bf'][b] = nearest(info['roofs'], m.get('roof', '#9aa0a2')); recolour.append((G[w], A['bh'][b] / 20, A['bw'][b], A['bf'][b]))
                if w not in seen: seen.add(w); blocks += build(m, G[w], plots[b], b, signs, o, A['bz'][b] / 20)
                elif not m.get('whole', 1): pass
                made['photographed'] += 1; continue
            trade = cls in SHOP or r.get('subtype') == 'commercial' or bool(A['bs'][b] & 8); roomy = 900 if doors < 3 and cls not in ('school', 'apartments', 'parking') and r.get('subtype') in (None, 'residential') else 620; big = p.area > roomy or h > 10.5 and (r.get('num_floors') or 9) > 3 or trade or cls in ('school', 'parking', 'apartments') and p.area > 330
            if big and not A['br'][b]:
                floors = max(1, round((h - .6) / 3.3)); kind = 'flats' if (cls == 'apartments' or (h > 9 or doors > 2) and not trade) and h > 5 else 'shop' if trade and h < 13 else 'school'; pick = [W0, W0 + 1, W0 + 3, W0 + 4, W0 + 5, 6] if kind == 'flats' else [6, 8, W0 + 4, W0 + 5, 5] if kind == 'shop' else [W0 + 1, W0 + 2, W0, 2]
                A['bw'][b] = rng.choice(pick); A['bf'][b] = rng.choice([4, 5, 8, R0 + 5]); A['bs'][b] = 1 if h < 26 else 4; fronts = [int(e) for e in range(len(q)) if face is not None and N[e] @ face > .6 and L[e] > 5 and e not in party][:6] if d < 70 else []
                blocks.append(dict(b=b, plot=int(plots[b]), z=[0, round(h, 1)], s=kind, n=floors, c=info['walls'][A['bw'][b]], c2='#e4e3dd' if kind == 'flats' else '#3c4144', r=info['roofs'][A['bf'][b]], f=fronts, x=party))
                if kind == 'shop' and fronts and shops.get(w):
                    e = max(fronts, key=lambda e: L[e]); names = [s for _, s in sorted(set(shops[w]))][:max(1, int(L[e] // 16))]
                    for a, s in enumerate(names): signs.append(sign(s, q[e] + u[e] * L[e] * (a + .5) / len(names) - o, u[e], A['bz'][b] / 20 + min(h - .55, 4.3), min(L[e] / len(names) - 1, 9), .9, plots[b])); made['signs'] += 1
                made[kind] += 1; continue
            # ---- a house ----
            small = p.area < 60 or cls in ('garage', 'shed', 'carport'); x = rng.random(); tall = own['floors'] if own else 1 if small else storeys(r, h)
            if tall > 1: h = 8 + (tall - 2) * 2.8 + rng.random() * .5 - .25; A['bh'][b] = round(h * 20); made[f'{tall} storeys'] += 1
            elif h > 5.6: h = 5.2; A['bh'][b] = 104
            A['bw'][b] = W0 + rng.choice(9, p=[.2, .27, .12, .1, .14, .04, .06, .02, .05]) if x < .9 else rng.choice([4, 5, 7]); A['bf'][b] = (R0 + rng.choice(8, p=[.3, .2, .16, .12, .1, .04, .04, .04])) if A['br'][b] else rng.choice([4, 5, 8, R0 + 5])
            A['bs'][b] = (A['bs'][b] & 16)
            if own: A['bw'][b], A['bf'][b], A['bs'][b] = info['walls'].index(own['wall']), info['roofs'].index(own['roof']), 16 * own['gable']; made['from street photos'] += 1
            front, garage, gu, gw, door = -1, -1, 0, 0, 0
            if face is not None and d < 60:
                score = (N @ face) * np.minimum(L, 9) * ~np.isin(np.arange(len(q)), party); score[(N @ face) < .5] = -1; front = int(np.argmax(score)) if score.max() > 1.5 else -1
            if front >= 0:
                others = [e for e in range(len(q)) if e != front and N[e] @ N[front] > .9 and 3 < L[e] < 8 and e not in party]; want = 5. if rng.random() < .45 else 2.7
                if small: garage, gw = front, min(L[front] - .5, want) if L[front] > 2.9 else 0; gu = L[front] / 2 - gw / 2
                elif others and not small: garage = max(others, key=lambda e: L[e]); gw = min(want, L[garage] - .6); gw = gw if gw > 4.4 or gw < 2.8 else 2.7; gu = (L[garage] - gw) / 2
                elif L[front] > gw + 6.5: garage = front; gw = want if L[front] > 12 else 2.7; gu = .5 if rng.random() < .5 else L[front] - gw - .5
                if own:
                    gw = min(abs(own['garage']), L[front] - 4); garage = front if gw > 2.2 else -1; gu = L[front] - gw - .5 if own['own'].get('far') else .5
                if garage >= 0 and gw > 2.2:
                    a, e = q[garage] + u[garage] * gu, q[garage] + u[garage] * (gu + gw); mid = (a + e) / 2; ray = shapely.LineString([mid + N[garage] * .1, mid + N[garage] * 45]); best = None
                    for k2 in rt.query(ray, predicate='intersects'):
                        x = ray.intersection(lines_[k2]); dd = ray.project(x if x.geom_type == 'Point' else x.representative_point())
                        if best is None or dd < best[0]: best = (dd, road[k2][1] / 2)
                    ok = best and best[0] - best[1] > 2; quad = shapely.Polygon([a, e, e + N[garage] * (best[0] - best[1] + .4), a + N[garage] * (best[0] - best[1] + .4)]) if ok else None
                    if own and not ok:                                                             # at the head of a court: slant towards the end of the road
                        x = lines_[k].interpolate(lines_[k].project(shapely.Point(mid))); to_ = np.array([x.x, x.y]) - mid; to_ *= 1 - (road[k][1] / 2 - .4) / np.hypot(*to_); quad = shapely.Polygon([a, e, e + to_, a + to_]); ok = quad.is_valid
                    if ok and not any(G[x].intersection(quad).area > .6 for x in tree.query(quad)): drives.append(np.array(quad.exterior.coords)[:4]); made['drives'] += 1
                    else: garage = -1 if not small and not own else garage
                else: garage = -1
                if own and 'drives' in own['own']:
                    for quad in own['own']['drives']: quad = shapely.Polygon(np.array(quad) + (13000, 3000)); drives.append(np.array(shapely.geometry.polygon.orient(quad, -1).exterior.coords)[:4]); wide_drives.append(quad); made['drives'] += 1
                lo, hi = (0, L[front]) if garage != front else ((gu + gw, L[front]) if gu < 1 else (0, gu)); door = lo + (hi - lo) * (.24 + .5 * rng.random())
                # a fence or hedge along the footpath, with gaps for the drive and the front path
                ln, wide, kk, _ = road[k]
                if rng.random() < .72 and not small and not own and kk != 'service':
                    s0 = ln.project(shapely.Point(c)); t0, t1 = [np.array(ln.interpolate(np.clip(s0 + s, 0, ln.length)).coords[0]) for s in (-.5, .5)]; tt = t1 - t0; tt /= max(np.hypot(*tt), 1e-6); nn = np.array([-tt[1], tt[0]]); nn *= np.sign(nn @ (c - (t0 + t1) / 2)) or 1
                    along = (q - c) @ tt; a, e = max(along.min() - 2.2, -11), min(along.max() + 2.2, 11); base = (t0 + t1) / 2 + nn * (wide / 2 + 4); fk = int(rng.choice(4, p=[.34, .34, .16, .16])); gate = (q[front] + u[front] * door - base) @ tt
                    for x0, x1 in ((a, min(gate - .8, e)), (max(gate + .8, a), e)):
                        if x1 - x0 < 1.5: continue
                        s = shapely.LineString([base + tt * x0, base + tt * x1])
                        for dv in drives[-1:]: s = s.difference(shapely.Polygon(dv).buffer(.35))
                        for s in runs(s):
                            if s.length < 2.6: continue
                            fat = s.buffer(.5)
                            if len(tree.query(fat, predicate='intersects')) or any(lines_[z].distance(s) < road[z][1] / 2 + 3.2 for z in rt.query(s.buffer(12))) or any(f.intersects(fat) for f in fence_tree[-60:]): continue
                            if s.distance(p) < 2: continue
                            fence_tree.append(s.buffer(.2)); fences.append((*(np.array(s.coords).reshape(-1) - np.tile(o, 2)), fk)); made['fences'] += 1
            homes.append([b, front, garage, round(float(gu), 2), round(float(gw), 2), round(float(door), 2), int(small) | tall - 1 << 1, party, *([told(own, o, q)] if own else [])]); made['houses'] += 1
        A['fd'] = plots
        if drives: A['yv'] = np.round((np.array(drives) - o).reshape(-1) * 20).clip(-32000, 32000).astype('<i2')
        if fences: f = np.array(fences); A['fv'] = np.round(f[:, :4].reshape(-1) * 20).astype('<i2'); A['fk'] = f[:, 4].astype('u1')
        # no tree in a drive
        if 'tk' in A and drives:
            tv = A['tv'].reshape(2, -1).T / 50 + o; keep = np.ones(len(tv), bool); keep[STRtree(shapely.points(tv)).query(np.array([shapely.Polygon(d).buffer(.6) for d in drives] + [q.buffer(2) for q in wide_drives], object), predicate='intersects')[1]] = False
            A['tv'] = A['tv'].reshape(2, -1)[:, keep]
            for k in ('th', 'tr', 'tk', 'tz'): A[k] = A[k][keep]
        # ---- lawns and gardens round the houses, and the trees in them ----
        square = shapely.box(*o, *(o + CELL)); own_ = [shapely.Polygon(v[at[q[0]]:at[q[0] + 1]]).buffer(0) for q in homes]; trade_ = [G[k] for k in tree.query(square) if G[k].area > 620]
        yard = shapely.union_all(shapely.buffer(np.array(own_, object), 11, quad_segs=2)) if own_ else shapely.Polygon()
        yard = yard.difference(shapely.union_all([lines_[k].buffer(road[k][1] / 2 + 3.1, quad_segs=2) for k in rt.query(square.buffer(20))] + [g.buffer(9, quad_segs=2) for g in trade_])).intersection(square.buffer(1, join_style='mitre')).intersection(area).simplify(.4)
        V, I, m0 = [], [], 0
        for p in polys(yard):
            if p.area < 40: continue
            rr = [np.array(q.coords)[:-1] for q in [p.exterior, *p.interiors]]; vv = np.concatenate(rr); V.append(vv - o); I.append(ec.triangulate_float64(vv, np.cumsum([len(q) for q in rr]).astype('u4')).astype(int) + m0); m0 += len(vv)
        green_up(path, f'{OUT}mid/{i}_{j}.webp', yard, o, CELL); yards.append(((i, j), yard)); planted = []
        if m0:
            A.update(gyv=np.round(np.concatenate(V).reshape(-1) * 20).astype('<i2'), gyi=np.concatenate(I).astype('<u4')); shut = shapely.union_all([G[k].buffer(1.6, quad_segs=1) for k in tree.query(square)] + [shapely.Polygon(d).buffer(1.2) for d in drives]); shapely.prepare(shut); shapely.prepare(yard)
            x = rng.random((1500, 2)) * CELL + o; x = x[shapely.contains_xy(yard, *x.T) & ~shapely.contains_xy(shut, *x.T)][:650]; hh = 3.5 + rng.random(len(x)) ** 1.6 * 9; planted = np.c_[x - o, hh, hh * (.32 + rng.random(len(x)) * .16), rng.integers(0, 3, len(x)), sample(LAND['T'], -LAND['half'], -LAND['half'], STEP, *x.T)]; A = plant(A, planted, 0)
        head.update(homes=homes, blocks=blocks, signs=signs, planted=len(planted), always=sorted({int(plots[b]) for b in range(len(n)) if plots[b] and any(q['b'] == b and 'e' in q for q in blocks)})); size = pack(path, A, head); made['MB'] += size / 1e6
        # ---- the plain boxes further off take the same colours and heights ----
        path = f'{OUT}mid/{i}_{j}.bin'; E, head = unpack(path); extra = head.pop('planted', 0); E = plant(E, None, extra) if extra else E; few = planted[:len(planted) * 2 // 5]
        if len(few): E = plant(E, few, 0); head['planted'] = len(few)
        if 'ma' in E:
            mid = E['mv'].reshape(2, -1).T / 20 + o; own = np.array([shapely.Polygon(v[at[b]:at[b + 1]]).centroid.coords[0] for b in range(len(n))]); boxes = STRtree(shapely.points(mid)); f = np.flatnonzero(plots)
            if len(f):
                a, b = boxes.query_nearest(shapely.points(own[f]), max_distance=9)
                for x, y in zip(a, b): E['mw'][y], E['mf'][y], E['mh'][y] = A['bw'][f[x]], A['bf'][f[x]], A['bh'][f[x]] / 2
        # parts that stand well above their outline get boxes of their own
        cols = ('ma', 'mz', 'mh', 'mw', 'mf'); old = head.pop('raised', 0)
        if old: E['mv'], E['ms'] = [E[k].reshape(2, -1)[:, :-old] for k in ('mv', 'ms')]; E.update({k: E[k][:-old] for k in cols})
        up = [(np.array(s['on']) + [13000, 3000], s, m) for g, m, _ in marks if m.get('low') for s in m['parts'] if 'on' in s and s['z'][1] > 20 and (np.floor(np.array(g.centroid.coords[0]) / CELL) == [i, j]).all()]
        if up:
            q = [(np.array(shapely.Polygon(p).minimum_rotated_rectangle.exterior.coords), s) for p, s, _ in up]; z = A['bz'][next(b for b in range(len(n)) if plots[b] and A['bh'][b] == 220)] / 20
            new = dict(mv=np.array([(r[0] + r[2]) / 2 - o for r, _ in q]).T * 20, ms=np.array([(np.hypot(*(r[1] - r[0])) / 2, np.hypot(*(r[2] - r[1])) / 2) for r, _ in q]).T * 20); E['mv'] = np.hstack([E['mv'].reshape(2, -1), np.round(new['mv']).astype('<i2')]); E['ms'] = np.hstack([E['ms'].reshape(2, -1), np.round(new['ms']).astype('<u2')])
            for k, vals in dict(ma=[np.arctan2(*(r[1] - r[0])[::-1]) % np.pi / np.pi * 255 for r, _ in q], mz=[z * 20 for _ in q], mh=[s['z'][1] * 10 for _, s in q], mw=[nearest(info['walls'], s['c']) for _, s in q], mf=[nearest(info['roofs'], s['r']) for _, s in q]).items(): E[k] = np.r_[E[k], np.round(vals).astype(E[k].dtype)]
            head['raised'] = len(q)
        pack(path, E, head)
    for a, b in {(i // 4, j // 4) for (i, j), _ in yards}: green_up(None, f'{OUT}far/{a}_{b}.webp', shapely.union_all([y for (i, j), y in yards if (i // 4, j // 4) == (a, b)]), np.array([a, b]) * 4000, 4000)
    far(recolour, info); print(dict(made))


def ground():
    """The published ground heights, for when suburbs_land.py's own copy is not at hand."""
    b = unzip(OUT + 'land.bin'); n = struct.unpack('<I', b[:4])[0]; q = np.frombuffer(b, 'u1', 2 * n * n, 8).astype(int); d = (q[:n * n] | q[n * n:] << 8).astype('<u2').astype('<i2').astype(int).reshape(n, n)
    return dict(T=d.cumsum(1).cumsum(0) / 20, half=json.load(open(OUT + 'index.json'))['half'])


def nearest(table, colour):
    f = lambda h: np.array([int(h[k:k + 2], 16) for k in (1, 3, 5)]); return int(np.argmin([np.abs(f(h) - f(colour)).sum() for h in table]))


def sign(text, at, along, z, w, h, plot, fg='#ffffff', bg='#2a2f33'):
    return [text, round(float(at[0]), 2), round(float(at[1]), 2), round(float(z), 2), round(float(along[0]), 3), round(float(along[1]), 3), round(float(w), 2), h, fg, bg, int(plot)]


def build(m, g, plot, b, signs, o, ground):
    """The volumes of a building described by hand, cut out of its mapped outline."""
    out = []; base = np.array([13000, 3000]); holes = [[*(np.array(s['on']) + base).min(0), *(np.array(s['on']) + base).max(0)] for s in m['parts'] if 'on' in s]
    for s in m['parts']:
        p = g
        if 'on' in s: p = shapely.Polygon(np.array(s['on']) + base)
        if s.get('top') == 'cars' and len(m['parts']) > 1: p = p.difference(shapely.union_all([shapely.Polygon(np.array(q['on']) + base).buffer(6, join_style='mitre') for q in m['parts'] if 'on' in q and q['z'][0] == 0] + [shapely.box(q['cut'][0] + 13000, q['cut'][1] + 3000, q['cut'][2] + 13000, q['cut'][3] + 3000) for q in m['parts'] if 'cut' in q]))
        if 'cut' in s: l, b0, r, t_ = s['cut']; p = p.intersection(shapely.box(l + 13000, b0 + 3000, r + 13000, t_ + 3000)).buffer(.3, join_style='mitre')
        if 'inset' in s: p = p.buffer(-s['inset'], join_style='mitre')
        for q in simple(p.simplify(.3)):
            q = shapely.geometry.polygon.orient(q); v = np.array(q.exterior.coords)[:-1]
            if len(v) < 3 or q.area < 12: continue
            u, L, N = edges(v); tri = ec.triangulate_float64(v, np.array([len(v)], 'u4')); f = [int(k) for k in range(len(v)) if any(N[k] @ d > .75 for d in WAY(s.get('front', '')))]; e = [int(k) for k in range(len(v)) if any(N[k] @ d > .75 for d in WAY(s.get('end', '')))]
            out.append(dict(b=b, plot=int(plot), v=np.round(v - o, 2).reshape(-1).tolist(), t=tri.tolist(), z=s['z'], s=s['s'], n=s.get('n', 1), c=s['c'], c2=s.get('c2', '#e4e3dd'), r=s.get('r', m.get('roof', '#9aa0a2')), f=f, e=e, ec=s.get('ec'), x=[], top=s.get('top')))
            if s.get('top') == 'cars': out[-1].update(holes=[(np.array(h) - np.tile(o, 2)).tolist() for h in holes], only=(np.array(s['only']) + np.tile(base - o, 2)).tolist() if 'only' in s else None)
            if s['s'] == 'pub': out[-1]['hips'] = [[round(float(a - b_), 3) for a, b_ in zip(h, (*o, 0, 0, 0))] for h in roof(q, False)]
            for text, way, z, w, h, fg, bg, *at in s.get('signs', []):
                d = WAY(way)[0]; k = int(np.argmax(np.where(N @ d > .6, L, 0))); a = at[0] if at else .5; signs.append(sign(text, v[k] + u[k] * L[k] * a - o, u[k], ground + z, w, h, plot, fg, bg))
    return out


def WAY(s): return [np.array(c if isinstance(c, tuple) else dict(n=(0, 1), s=(0, -1), e=(1, 0), w=(-1, 0))[c]) for c in s]


def far(changed, info):
    """The furthest view: give the large buildings their real height and colour."""
    todo = collections.defaultdict(list)
    for q in changed: c = q[0].centroid; todo[(int(c.x // 4000), int(c.y // 4000))].append((c, *q))
    dye = lambda h: [int(h[k:k + 2], 16) for k in (1, 3, 5)]
    for (a, b), L in todo.items():
        path = f'{OUT}far/{a}_{b}.bin'; A, head = unpack(path); got = 0
        for c, g, h, w, r in L:
            tag = f'{int(c.x // CELL)}_{int(c.y // CELL)}_'; n = A[tag + 'bn'].astype(int); at = np.r_[0, np.cumsum(n)]; v = unstep(A[tag + 'bv']) + [c.x // CELL * CELL, c.y // CELL * CELL]; N = len(n)
            for k in range(N):
                p = shapely.Polygon(v[at[k]:at[k + 1]]).buffer(0)
                if p.intersection(g).area > .6 * p.area: A[tag + 'bh'][k] = round(h * 20); A[tag + 'cw'].reshape(3, -1)[:, k] = dye(info['walls'][w]); A[tag + 'cf'].reshape(3, -1)[:, k] = dye(info['roofs'][r]); got += 1
        pack(path, A, head); print('far', a, b, len(L), got)


if __name__ == '__main__': main()
