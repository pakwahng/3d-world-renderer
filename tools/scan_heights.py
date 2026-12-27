"""Step 3. Highest and lowest surface of the scan on a 1 m grid."""
from common import *
from multiprocessing import Pool
import glob,re
def one(p):
    V,_,F,_m=obj(p); T=V[F[:,:,0]]; m=re.search(r'\+(\d+)_\+(\d+)',p); ox=(int(m[1])-12)*500;oy=(int(m[2])-12)*500
    A=T[:,1]-T[:,0];B=T[:,2]-T[:,0];a=np.abs(A[:,0]*B[:,1]-A[:,1]*B[:,0])/2
    n=np.clip(np.ceil(a*3).astype(int),1,4000); r=np.random.default_rng(1)
    k=np.repeat(np.arange(len(T)),n); u=r.random((len(k),2)); s=u.sum(1)>1; u[s]=1-u[s]
    P=T[k,0]+u[:,:1]*(T[k,1]-T[k,0])+u[:,1:]*(T[k,2]-T[k,0]); P=np.r_[P,V]
    x=np.floor(P[:,0]-ox).astype(int);y=np.floor(P[:,1]-oy).astype(int);g=(x>=0)&(x<500)&(y>=0)&(y<500)
    hi=np.full((500,500),-999.,'f4');lo=np.full((500,500),999.,'f4');np.maximum.at(hi,(y[g],x[g]),P[g,2]);np.minimum.at(lo,(y[g],x[g]),P[g,2]);return ox,oy,hi,lo
if __name__=='__main__':
    H=np.full((NY,NX),np.nan,'f4');L=H.copy()
    with Pool(4) as p:
        for ox,oy,hi,lo in p.imap_unordered(one,glob.glob(W+'m18/*_L18.obj')):
            hi[hi<-900]=np.nan;lo[lo>900]=np.nan
            H[oy-Y0:oy-Y0+500,ox-X0:ox-X0+500]=hi;L[oy-Y0:oy-Y0+500,ox-X0:ox-X0+500]=lo
    np.savez(W+'dsm.npz',H=H,L=L);print(np.isfinite(H).mean(),np.nanpercentile(H,[1,50,99,100]))
