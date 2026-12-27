"""Shared paths, projection and OBJ reading. Working files live in $CITY_WORK (default ./work)."""
import numpy as np, json, os, re
W=os.path.join(os.environ.get('CITY_WORK','work'),'')
# mesh frame: MGA55 metres minus (319000, 5813000)
from pyproj import Transformer
_t=Transformer.from_crs(4283,28355,always_xy=True)
def ll2m(a):
    a=np.asarray(a,float); x,y=_t.transform(a[:,0],a[:,1]); return np.c_[x-319000,y-5813000]
X0,Y0,NX,NY=-500,-2500,5000,4500   # 1 m raster
def obj(p):
    b=open(p,'rb').read()
    i=b.index(b'\nvt '); v0=b.index(b'\nv ')+1
    f0=b.index(b'\nf ')
    V=np.array(b[v0:i].replace(b'v ',b'').split(),dtype=np.float64).reshape(-1,3)
    VT=np.array(b[i+1:f0].replace(b'vt ',b'').split(b'\nusemtl')[0].split(b'\ng')[0].split(),dtype=np.float32).reshape(-1,2)
    # dense tiles have several texture sheets, each with its own run of faces
    Fs=[];M=[];sheet=0
    for run in re.split(rb'\nusemtl [^\n]*',b[f0+1:]):
        run=b'\n'.join(l for l in run.split(b'\n') if l[:2]==b'f ')
        if not run: continue
        if b'/' in run[:60]: Fs.append(np.array(run.replace(b'f ',b'').replace(b'/',b' ').split(),dtype=np.int64).reshape(-1,3,2)-1);M.append(np.full(len(Fs[-1]),sheet));sheet+=1
    F=np.concatenate(Fs);return V,VT,F,np.concatenate(M)
