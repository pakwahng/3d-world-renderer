"""Step 9. Roof and wall colours for every building part, sampled from the scan. Writes colours.npz."""
from common import *
import glob,shapely
from PIL import Image,ImageDraw
from scipy import ndimage as nd
from multiprocessing import Pool
Image.MAX_IMAGE_PIXELS=None
def parts():
    """Every surveyed roof part: rings, underside, top, structure id, year captured."""
    R=[]
    for f in json.load(open(W+'fp.geojson'))['features']:
        p=f['properties']
        if p['footprint_type'] in('Jetty','Train Platform','Tram Stop','Ramp'): continue
        for r in ([f['geometry']['coordinates']] if f['geometry']['type']=='Polygon' else f['geometry']['coordinates']):
            q=[ll2m(x) for x in r]
            if q[0][:,0].max()<X0 or q[0][:,0].min()>X0+NX or q[0][:,1].max()<Y0 or q[0][:,1].min()>Y0+NY: continue
            R.append((q,p['footprint_min_elevation'],p['footprint_max_elevation'],p['structure_id'],p['footprint_type']))
    return R
def raster(R,values,dtype='I'):
    im=Image.new(dtype,(NX,NY),0);d=ImageDraw.Draw(im)
    for k in np.argsort([r[2] or 0 for r in R]): d.polygon([tuple(v) for v in R[k][0][0]-[X0,Y0]],fill=int(values[k]))
    return np.array(im)
def one(a):
    b,ids=a;V,VT,F,M=obj(b+'.obj');P=V[F[:,:,0]];c=P.mean(1);n=np.cross(P[:,1]-P[:,0],P[:,2]-P[:,0]);ar=np.linalg.norm(n,axis=1)+1e-9;up=n[:,2]/ar
    ims=[np.asarray(Image.open(f'{b}_{m}.jpg').convert('RGB')) for m in range(M.max()+1)];uv=VT[F[:,:,1]].mean(1);col=np.zeros((len(F),3))
    for m,im in enumerate(ims):
        k=M==m;h,w=im.shape[:2];col[k]=im[np.clip(((1-uv[k,1])*h).astype(int),0,h-1),np.clip((uv[k,0]*w).astype(int),0,w-1)]
    x=(c[:,0]-X0).astype(int);y=(c[:,1]-Y0).astype(int);ok=(x>=0)&(y>=0)&(x<NX)&(y<NY);i=np.zeros(len(F),int);i[ok]=ids[y[ok],x[ok]]
    r=(i>0)&(np.abs(up)>.85);w=(i>0)&(np.abs(up)<.35)&(ar>.5);return i[r],col[r],i[w],col[w]
def main():
    R=parts();print(len(R),'parts');ids=raster(R,np.arange(1,len(R)+1));d,ix=nd.distance_transform_edt(ids==0,return_indices=True);near=np.where(d<3,ids[tuple(ix)],0)
    fs=[p[:-4] for p in sorted(glob.glob(W+'m18/*L16.obj'))]
    with Pool(4) as p: Z=p.map(one,[(f,near) for f in fs],chunksize=4)
    ri,rc,wi,wc=(np.concatenate([z[k] for z in Z]) for k in range(4))
    sid=np.array([r[3] for r in R]);u,s=np.unique(sid,return_inverse=True);roof=np.zeros((len(R),3));wall=np.zeros((len(u),3));glass=np.zeros((len(u),3))
    def groups(i,c,n,f):
        o=np.argsort(i,kind='stable');i,c=i[o],c[o];b=np.searchsorted(i,np.arange(n+1))
        for k in range(n):
            if b[k+1]-b[k]>=3: f(k,c[b[k]:b[k+1]])
    def fr(k,c): roof[k]=np.median(c,0)
    def fw(k,c):
        green=(c[:,1]>c[:,0]+6)&(c[:,1]>c[:,2]+6);c=c[~green] if (~green).sum()>3 else c;l=c.mean(1);wall[k]=c[l>=np.percentile(l,60)].mean(0);glass[k]=c[l<=np.percentile(l,25)].mean(0)
    groups(ri-1,rc,len(R),fr);groups(s[wi-1],wc,len(u),fw)
    np.savez(W+'colours.npz',roof=roof,wall=wall[s],glass=glass[s]);print('roofs',(roof.sum(1)>0).mean(),'walls',(wall.sum(1)>0).mean())
if __name__=='__main__': main()
