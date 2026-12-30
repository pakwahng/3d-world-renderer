"""Give the suburbs new ground without making their squares again. Run after suburbs_land.py.

Buildings and trees take their height from land.bin in the viewer. What is left is the bridges (decks.bin), and the
walls and trees of the drawn centre that stand outside its paved streets.
Usage: python tools/suburbs_heights.py [radius in metres]
"""
from suburbs import *

if __name__ == '__main__':
    D = dict(zip(('half', 'T', 'banks'), (lambda z: (int(z['half']), z['T'], z['banks']))(np.load(RAW + 'land.npz'))))
    lim = shapely.box(-D['half'], -D['half'], D['half'], D['half']); wet = []
    for p in water_shapes():
        s = shapely.make_valid(shapely.transform(p, lambda c: ll2m(c) - [OX, OY])).intersection(lim); wet += [(0, a) for a in getattr(s, 'geoms', [s]) if a.geom_type == 'Polygon' and a.area > 40]
    D['wet'] = wet_at(wet, D['half']); D['roads'], _ = lines(D); save_decks(D); lift_down(D)
