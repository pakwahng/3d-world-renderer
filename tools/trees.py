"""Step 5a. Work out where each surveyed tree stands, how tall it is and how far its crown spreads.

Writes trees.npz: one row per tree, and a raster of the crowns that tidy.py clears from the scan."""
from common import *
from scipy import ndimage as nd
from scipy.spatial import cKDTree
PALM={'Phoenix','Washingtonia','Livistona','Syagrus','Trachycarpus','Butia','Archontophoenix'}
GUM={'Corymbia','Eucalyptus','Angophora','Casuarina','Allocasuarina','Melaleuca','Acacia','Lophostemon','Tristaniopsis','Callistemon'}
DARK={'Araucaria','Ficus','Syzygium','Cupressus','Pinus','Cedrus','Magnolia','Waterhousea','Agathis','Hesperocyparis'}
def kind(t):
    g=t.get('genus') or ''
    return 1 if g in GUM else 2 if g in DARK else 3 if g in PALM else 0
def main():
    H=np.load(W+'dsm.npz')['H'];g=np.load(W+'ground.npz');G,B,br,S=g['G'],g['B'],g['br'],g['S']
    T=json.load(open(W+'trees.json'));P=ll2m([[float(t['longitude']),float(t['latitude'])] for t in T])
    yr=np.array([int(str(t.get('year_planted') or 1990)[:4]) if str(t.get('year_planted') or 1990)[:4].isdigit() else 1990 for t in T])
    dbh=np.array([float(t.get('diameter_breast_height') or 0) for t in T]);kd=np.array([kind(t) for t in T])
    ok=(P[:,0]>X0+20)&(P[:,0]<X0+NX-20)&(P[:,1]>Y0+20)&(P[:,1]<Y0+NY-20)
    P,yr,dbh,kd=P[ok],yr[ok],dbh[ok],kd[ok]
    h=np.where(np.isfinite(H),H,G)-G
    canopy=(h>2.4)&(h<34)&~nd.binary_dilation(B,iterations=1)&~br
    r,c=np.nonzero(canopy);d,i=cKDTree(P).query(np.c_[c+X0+.5,r+Y0+.5],distance_upper_bound=11)
    m=d<11;r,c,d,i=r[m],c[m],d[m],i[m];n=len(P)
    # a crown is the block of canopy nearest its tree that is actually joined to it
    lab=np.full(H.shape,-1,'i4');lab[r,c]=i
    keep=np.zeros(n,bool);top=np.zeros(n);rad=np.zeros(n);crown=np.zeros(H.shape,bool)
    o=np.argsort(i,kind='stable');r,c,d,i=r[o],c[o],d[o],i[o];st=np.searchsorted(i,np.arange(n+1))
    for k in range(n):
        a,b=st[k],st[k+1]
        if b-a<4 or d[a:b].min()>2.6: continue
        v=h[r[a:b],c[a:b]];keep[k]=True;top[k]=np.percentile(v,93);rad[k]=np.sqrt((b-a)/np.pi)
        crown[r[a:b],c[a:b]]=True
    # trees planted since the scan start small
    young=~keep&(yr>=2017)&~B[(P[:,1]-Y0).astype(int),(P[:,0]-X0).astype(int)]
    top[young]=3.2+np.minimum(2026-yr[young],9)*.35;rad[young]=1.1+np.minimum(2026-yr[young],9)*.1
    rad=np.clip(rad,1.1,8.5);top=np.clip(top,3,30)
    z=G[(P[:,1]-Y0).astype(int),(P[:,0]-X0).astype(int)];k=keep|young
    dbh=np.where(dbh>0,dbh/200,.05+.012*top)
    np.savez(W+'trees.npz',T=np.c_[P,z,top,rad,np.clip(dbh,.06,.6),kd][k],crown=crown)
    print('trees',k.sum(),'of',n,'grown',keep.sum(),'young',young.sum(),'crown ha',crown.sum()/1e4,'median top/rad',np.median(top[keep]),np.median(rad[keep]),np.bincount(kd[k]))
if __name__=='__main__': main()
