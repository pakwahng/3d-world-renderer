"""Step 5. Triangulate the surveyed paving onto the street heights, in 125 m cells."""
from tile import *
import shapely,mapbox_earcut as ec,collections
from shapely.geometry import shape,box
from shapely.strtree import STRtree
g=np.load(W+'ground.npz');G=g['G']
def gz(x,y):
    fx=np.clip(x-X0-.5,0,NX-2);fy=np.clip(y-Y0-.5,0,NY-2);i=fx.astype(int);j=fy.astype(int);u=fx-i;v=fy-j
    return (G[j,i]*(1-u)+G[j,i+1]*u)*(1-v)+(G[j+1,i]*(1-u)+G[j+1,i+1]*u)*v
def kind(p):
    t,m=p['type'],(p['surfacematerial'] or '');k=t.replace('Road ','')
    if k in('Median','Nature Strip'): return 7 if 'Turf' in m or 'Unmade' in m or 'Plant' in m else 6 if 'Gravel' in m or 'Rock' in m else 0 if 'HMA' in m else 4 if 'Bluestone' in m else 5
    if k in('Carriageway','Arterial','Footway'):
        if 'Pitcher' in m: return 3
        if k=='Footway': return 4 if 'Bluestone' in m or 'Granite Paver' in m else 6 if 'Gravel' in m else 7 if 'Turf' in m else 5
        return 0
    return {'Tram Formation':1,'Channel':3,'Kerb':2}.get(k)

def main():
    rs=json.load(open(W+'rs.geojson'))['features'];P=[];K=[]
    for f in rs:
        k=kind(f['properties'])
        if k is None: continue
        for r in polys_(f['geometry']):
            try:
                a=shapely.Polygon(ll2m(r[0]),[ll2m(h) for h in r[1:] if len(h)>3])
            except ValueError: continue
            if not a.is_valid:a=a.buffer(0)
            if a.area>.05:P.append(a);K.append(k)
    covered=shapely.unary_union(P)
    # tram stop platforms and tree pits are gaps in the paving survey: close them with concrete
    fp=json.load(open(W+'fp.geojson'))['features'];solid=[]
    for f in fp:
        if f['properties']['footprint_type']!='Structure': continue
        solid+=[shapely.Polygon(ll2m(r[0])).buffer(0) for r in polys_(f['geometry'])]
    gaps=covered.buffer(4,quad_segs=2).buffer(-4.05,quad_segs=2).difference(covered.buffer(.02,quad_segs=1)).difference(shapely.unary_union(solid))
    for q in gaps.geoms:
        if q.geom_type=='Polygon' and q.area>.6:P.append(q);K.append(5)
    K=np.array(K);T=STRtree(P);cells={};tot=0
    for i in range(13,18):
        for j in range(9,14):
            for a in range(4):
                for d in range(4):
                    x=(i-12)*500+a*125;y=(j-12)*500+d*125;bx=box(x,y,x+125,y+125);vs=[];ks=[];ix=[];n=0
                    for t in T.query(bx):
                        # 8 m squares so the surface follows the slope
                        q=P[t].intersection(bx)
                        if q.is_empty: continue
                        b=q.bounds;gs=[box(u,w,u+12.5,w+12.5) for u in np.arange(x+12.5*np.floor((b[0]-x)/12.5),b[2],12.5) for w in np.arange(y+12.5*np.floor((b[1]-y)/12.5),b[3],12.5)]
                        for c in shapely.intersection(q,gs):
                            for s in getattr(c,'geoms',[c]):
                                if s.geom_type!='Polygon' or s.area<.004: continue
                                s=s.simplify(.02);r=[np.array(z.coords)[:-1] for z in [s.exterior,*s.interiors]];v=np.concatenate(r)
                                if len(v)<3: continue
                                e=ec.triangulate_float64(v,np.cumsum([len(z) for z in r]).astype('u4')).reshape(-1,3)
                                vs.append(v);ks.append(np.full(len(v),K[t]));ix.append(e+n);n+=len(v)
                    if n:
                        v=np.concatenate(vs);z=gz(v[:,0],v[:,1]);cells[f'{i}_{j}_{a}_{d}']=(np.c_[v,z],np.concatenate(ks),np.concatenate(ix));tot+=len(cells[f'{i}_{j}_{a}_{d}'][2])
    print(len(cells),tot);import pickle;pickle.dump(cells,open(W+'surf.pkl','wb'))
def polys_(g): return [g['coordinates']] if g['type']=='Polygon' else g['coordinates'] if g['type']=='MultiPolygon' else []
if __name__=='__main__': main()
