"""Step 4. Bare-earth ground, smooth street heights and a building mask."""
from common import *
from PIL import Image,ImageDraw
from scipy import ndimage as nd
Z=np.load(W+'dsm.npz');H=Z['H'];L=Z['L']
def polys(g): return [g['coordinates']] if g['type']=='Polygon' else g['coordinates'] if g['type']=='MultiPolygon' else []
def draw(im,g,v,grow=0):
    d=ImageDraw.Draw(im)
    for p in polys(g):
        r=[tuple(q) for q in ll2m(p[0])-[X0,Y0]-.5]
        if len(r)<3: continue
        d.polygon(r,fill=v,outline=v if grow else None)
        for h in p[1:]:
            q=[tuple(q) for q in ll2m(h)-[X0,Y0]-.5]
            if len(q)>2: d.polygon(q,fill=0)
new=lambda:Image.new('L',(NX,NY),0)
fp=json.load(open(W+'fp.geojson'))['features'];rs=json.load(open(W+'rs.geojson'))['features']
B=new();br=new()
for f in fp:
    p=f['properties']
    if p['footprint_type']=='Bridge': draw(br,f['geometry'],1,1);continue
    if p['footprint_type']=='Structure' and (p['structure_extrusion'] or 0)>2.2: draw(B,f['geometry'],1)
B=np.array(B)>0;br=np.array(br)>0
KIND={'Road Carriageway':1,'Road Arterial':1,'Road Tram Formation':2,'Road Channel':3,'Road Kerb':4,'Road Median':5,'Road Footway':6,'Road Nature Strip':7}
S=new()
for f in sorted(rs,key=lambda f:-float(f['properties']['area'] or 0)):
    k=KIND.get(f['properties']['type'])
    if k: draw(S,f['geometry'],k,1)
for f in fp:
    if f['properties']['footprint_type'] in('Tram Stop','Ramp'): draw(S,f['geometry'],5,1)
S=np.array(S)
# bare-earth: low percentile of non-building surface in a 40 m window, at 4 m cells
free=np.isfinite(H)&~nd.binary_dilation(B,iterations=2)
h=np.where(free,H,np.nan).reshape(NY//4,4,NX//4,4).transpose(0,2,1,3).reshape(NY//4,NX//4,16)
import warnings;warnings.simplefilter('ignore')
c=np.nanpercentile(h,20,axis=2)
big=np.where(np.isfinite(c),c,1e4)
def pct(a,r,q):  # percentile over window ignoring 1e4
    from numpy.lib.stride_tricks import sliding_window_view as sw
    p=np.pad(a,r,constant_values=1e4);w=sw(p,(2*r+1,2*r+1)).reshape(a.shape+(-1,));w=np.sort(w,2);n=(w<9e3).sum(2);i=np.clip((n*q).astype(int),0,w.shape[2]-1)
    return np.where(n>3,np.take_along_axis(w,i[...,None],2)[...,0],np.nan)
e=pct(big,5,.2)
ix=nd.distance_transform_edt(~np.isfinite(e),return_distances=False,return_indices=True);e=e[tuple(ix)]
e=nd.gaussian_filter(e,3)
D=nd.zoom(e,4,order=1)[:NY,:NX]
# street surface: local low percentile of the scan inside the road reserve
m=(S>0)&np.isfinite(H)&~nd.binary_dilation(B,iterations=1)
core=nd.binary_erosion(np.isin(S,[1,2,3]),iterations=1)
use=(core|((S>0)&m))&np.isfinite(H)&(br|(H<D+2.5))&(H>D-4)
g=np.where(use,H,np.nan).reshape(NY//2,2,NX//2,2).transpose(0,2,1,3).reshape(NY//2,NX//2,4);g=np.nanmin(g,2)
g=np.where(np.isfinite(g),g,1e4);q=pct(g,3,.3);ok=np.isfinite(q)
w=nd.gaussian_filter(ok.astype('f4'),2.2);z=nd.gaussian_filter(np.where(ok,q,0).astype('f4'),2.2)/np.maximum(w,1e-6)
R=nd.zoom(np.where(w>.02,z,np.nan),2,order=1)[:NY,:NX]
R=np.where(np.isfinite(R),R,D)
# footpaths sit level with the road beside them, whatever the scan smeared up the shopfronts
dist,ix=nd.distance_transform_edt(~(np.isin(S,[1,2,3])),return_indices=True);side=nd.gaussian_filter(R[tuple(ix)],1.5)
R=np.where((dist>0)&(dist<9)&~br,np.clip(R,side-.35,side+.25),R)
G=D.copy();a=nd.gaussian_filter((S>0).astype('f4'),2);a=np.maximum(a,(S>0));G=D*(1-a)+R*a
np.savez(W+'ground.npz',G=G.astype('f4'),D=D.astype('f4'),S=S,B=B,br=br)
print('road-DEM',np.nanpercentile((G-D)[S>0],[1,10,50,90,99]))
v=np.clip((G+3)*5,0,255).astype('u1');Image.fromarray(v[::-3,::3]).save(W+'g.png')
pal=np.array([[30,30,30],[90,90,95],[200,120,60],[150,150,150],[250,250,250],[60,160,60],[180,180,220],[90,200,90]],'u1');o=pal[S];o[B&(S==0)]=[90,60,60];Image.fromarray(o[::-3,::3]).save(W+'k.png')
