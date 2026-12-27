"""Straighten a street-level scan tile against the council's building footprints.

Aerial scans sag: walls ripple by a metre or so and trees, awnings and cars melt into them. Here every
wall vertex is moved on to the nearest surveyed wall line, anything left standing over the street is
removed (paving, awnings and trees are drawn again from survey data) and tree crowns are taken out."""
from common import *
import shapely,pickle
from PIL import Image,ImageDraw
from scipy import ndimage as nd
_w=None
def walls():
    """Every wall of every surveyed building part: ends, foot, top, and the outward normal."""
    global _w
    if _w is None:
        A=[];Bb=[];T=[];O=[];polys=[]
        for f in json.load(open(W+'fp.geojson'))['features']:
            p=f['properties']
            if p['footprint_type']!='Structure' or (p['footprint_extrusion'] or 0)<2.5: continue
            for r in ([f['geometry']['coordinates']] if f['geometry']['type']=='Polygon' else f['geometry']['coordinates']):
                rings=[ll2m(q) for q in r];polys.append((rings,p['footprint_min_elevation'],p['footprint_max_elevation']))
                for q in rings:
                    A.append(q[:-1]);Bb.append(q[1:]);T.append(np.tile([p['footprint_min_elevation'],p['footprint_max_elevation']],(len(q)-1,1)))
        A,Bb,T=map(np.concatenate,(A,Bb,T));k=np.hypot(*(Bb-A).T)>.3;A,Bb,T=A[k],Bb[k],T[k]
        _w=(A,Bb,T,shapely.STRtree(shapely.linestrings(np.stack([A,Bb],1))),polys)
    return _w
def mask(x0,y0,n,res,rings_=None):
    """Building mask at `res` cells a metre for one tile."""
    im=Image.new('L',(n*res,n*res),0);d=ImageDraw.Draw(im)
    for rings,lo,hi in rings_ or walls()[4]:
        q=rings[0]
        if q[:,0].max()<x0 or q[:,0].min()>x0+n or q[:,1].max()<y0 or q[:,1].min()>y0+n: continue
        d.polygon([tuple(v) for v in (q-[x0,y0])*res],fill=1)
    return np.array(im)>0
_r=None
def rasters():
    global _r
    if _r is None:
        g=np.load(W+'ground.npz');S=g['S'];st=(S>0)|(nd.binary_closing(S>0,iterations=4)&~nd.binary_dilation(g['B'],iterations=1))
        H=np.load(W+'dsm.npz')['H'];leaf=np.load(W+'trees.npz')['crown'];up=np.where(np.isfinite(H),H,g['G'])-g['G']
        # buildings in the scan that were pulled down before the footprints were drawn: keep the scan whole there
        solid=(up>7)&~nd.binary_dilation(leaf,iterations=1)&~g['B'];solid=nd.binary_propagation(nd.binary_erosion(solid,iterations=4),mask=solid)
        st&=~nd.binary_dilation(solid,iterations=2)
        crown=nd.binary_dilation(leaf,iterations=2)&~g['br']
        _r=(g['G'],st&~nd.binary_dilation(g['br'],iterations=1),crown,nd.binary_dilation(leaf,iterations=6))
    return _r
def at(R,x,y): return R[np.clip((y-Y0).astype(int),0,NY-1),np.clip((x-X0).astype(int),0,NX-1)]
REACH=2.2
def tidy(V,F,M,i,j,slope=.7):
    G,street,crown,shade=rasters();A,Bb,T,tree,_=walls();V=V.copy();f=F[:,:,0]
    # work on welded vertices so seams move together
    _,first,wl=np.unique(np.round(V*100).astype(np.int64),axis=0,return_index=True,return_inverse=True);wl=wl.ravel();P=V[first].copy();fw=wl[f]
    e=P[fw];nm=np.cross(e[:,1]-e[:,0],e[:,2]-e[:,0]);ar=np.linalg.norm(nm,axis=1)+1e-9;up=np.abs(nm[:,2])/ar
    N=len(P);wa=np.bincount(fw.ravel(),np.repeat(ar,3),N);wh=np.bincount(fw.ravel(),np.repeat(ar*(up<.62),3),N)/np.maximum(wa,1e-9)
    pt=shapely.points(P[:,:2]);pi,wi=tree.query(pt,'dwithin',REACH)
    a=A[wi];d=Bb[wi]-a;L=np.hypot(*d.T);t=np.clip(((P[pi,:2]-a)*d).sum(1)/L**2,0,1);q=a+d*t[:,None];off=P[pi,:2]-q;dist=np.hypot(*off.T)
    z=P[pi,2];good=(z<T[wi,1]+1.5)&(z>T[wi,0]-6)
    # prefer walls that reach this height, then the nearest
    cost=dist+np.where(good,0,50)-.3*np.minimum(1,(T[wi,1]-z).clip(0)/4);o=np.lexsort((cost,pi));u,s=np.unique(pi[o],return_index=True);b=o[s];ok=good[b]
    b=b[ok];v=pi[b];side=np.sign(d[b,0]*off[b,1]-d[b,1]*off[b,0])*dist[b]
    # signed distance outside the wall
    k=wh[v]>.3;v,b,side=v[k],b[k],side[k]
    hr=6;bm=mask((i-12)*500-10,(j-12)*500-10,520,hr);X=lambda p:bm[np.clip(((p[:,1]-(j-12)*500+10)*hr).astype(int),0,520*hr-1),np.clip(((p[:,0]-(i-12)*500+10)*hr).astype(int),0,520*hr-1)]
    sd=np.where(X(P[v]),-1,1)*dist[b];n_=len(A);w=wi[b]
    # how far this whole wall sits from its survey line; only the ripple about that gets the height correction
    oo=np.argsort(w,kind='stable');uw,su=np.unique(w[oo],return_index=True);med=np.zeros(n_)
    for x,idx in zip(uw,np.split(sd[oo],su[1:])): med[x]=np.median(idx)
    P[v,:2]=q[b];P[v,2]-=slope*np.clip(sd-med[w],-1.5,1.5)*np.clip((P[v,2]-at(G,*P[v,:2].T)-5)/5,0,1)
    V=P[wl];wallof=np.full(N,-1);wallof[v]=w
    # upper floors that lean out over the footpath are real; only loose things further out go
    far=np.full(N,9.);pj,wj=tree.query(shapely.points(P[:,:2]),'dwithin',4.5);far[pj]=0
    c=V[f].mean(1);h=c[:,2]-at(G,c[:,0],c[:,1])
    near=nd.binary_dilation(bm,iterations=2);bm=near;out=~X(c)
    # where a newer building stands, what the scan shows is the old one or the building site
    nw=mask((i-12)*500-10,(j-12)*500-10,520,hr,[([np.array(r[0].exterior.coords)],r[1],r[2]) for r in pickle.load(open(W+'newer.pkl','rb'))]);nw=nd.binary_dilation(nw,iterations=3)
    gone=nw[np.clip(((c[:,1]-(j-12)*500+10)*hr).astype(int),0,520*hr-1),np.clip(((c[:,0]-(i-12)*500+10)*hr).astype(int),0,520*hr-1)]&(h>-2)
    lean=(h>7)&(far[fw]==0).all(1)&~at(shade,c[:,0],c[:,1])
    kill=out&at(street,c[:,0],c[:,1])&(h<34)&~lean
    # and nothing may reach from a wall out across the footpath
    loose=X(V)==0;loose&=at(street,V[:,0],V[:,1]);loose&=V[:,2]-at(G,V[:,0],V[:,1])<34
    tall=(V[:,2]-at(G,V[:,0],V[:,1])>1.2)|(wallof[wl]>=0);kill|=loose[f].any(1)&tall[f].any(1)&~lean;kill|=gone
    cr=at(crown,c[:,0],c[:,1])&out&(h>.8)&~kill&(h<34)
    # off the street there is no paving to show under a crown, so its picture is laid flat as leaf litter
    lay=np.zeros(N,bool);lay[fw[cr].ravel()]=True;lay&=wallof<0
    lv=lay[wl];g=at(G,V[:,0],V[:,1]);V[lv,2]=g[lv]+.004*np.clip(V[lv,2]-g[lv],0,30)
    # paving covers whatever still pokes in from the kerb
    low=loose&(wallof[wl]<0)&(V[:,2]-g<1.5);V[low,2]=np.minimum(V[low,2],g[low]-.3)
    e=V[f];big=np.linalg.norm(np.cross(e[:,1]-e[:,0],e[:,2]-e[:,0]),axis=1)>1e-5
    keep=~kill&big
    return V,F[keep],M[keep],wallof[wl]
