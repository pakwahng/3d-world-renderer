"""Cut one scan tile into cells, repack its texture, clear cars off the street and compress it."""
from common import *
import struct,io,subprocess,re
from PIL import Image
from scipy import ndimage as nd
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
Image.MAX_IMAGE_PIXELS=None
_g=None
def gd():
    global _g
    if _g is None:
        g=np.load(W+'ground.npz');S=g['S'];near=nd.binary_closing(S>0,iterations=4)&~nd.binary_dilation(g['B'],iterations=2)&~(g['br']);C=((S>0)|near)&~nd.binary_dilation(g['B'],iterations=1)
        cap=np.where(np.isin(S,[1,2,3,5]),5.5,3.0).astype('f4');_g=(g['G'],C,cap)
    return _g
OX,OY=2000,-250   # city centre in mesh frame (published frame = mesh - this)
def pack(w,h,size):
    o=np.argsort(-h,kind='stable');x=y=row=0;px=np.zeros(len(w),int);py=px.copy()
    for i in o:
        if x+w[i]>size: x=0;y+=row;row=0
        if row==0: row=h[i]
        if y+h[i]>size or w[i]>size: return None
        px[i]=x;py[i]=y;x+=w[i]
    return px,py
def glb(path,P,UV,I,jpg):
    P=P.astype('<f4');UV=UV.astype('<f4');I=I.astype('<u4')
    parts=[P.tobytes(),UV.tobytes(),I.tobytes(),jpg];bv=[];o=0;blob=b''
    for d in parts:
        bv.append({'buffer':0,'byteOffset':o,'byteLength':len(d)});d+=b'\0'*(-len(d)%4);blob+=d;o+=len(d)
    j={'asset':{'version':'2.0'},'extensionsUsed':['KHR_materials_unlit'],'scene':0,'scenes':[{'nodes':[0]}],'nodes':[{'mesh':0}],
     'meshes':[{'primitives':[{'attributes':{'POSITION':0,'TEXCOORD_0':1},'indices':2,'material':0}]}],
     'materials':[{'pbrMetallicRoughness':{'baseColorTexture':{'index':0},'metallicFactor':0},'extensions':{'KHR_materials_unlit':{}},'doubleSided':True}],
     'textures':[{'source':0}],'images':[{'bufferView':3,'mimeType':'image/jpeg'}],
     'accessors':[{'bufferView':0,'componentType':5126,'count':len(P),'type':'VEC3','min':P.min(0).tolist(),'max':P.max(0).tolist()},{'bufferView':1,'componentType':5126,'count':len(UV),'type':'VEC2'},{'bufferView':2,'componentType':5125,'count':I.size,'type':'SCALAR'}],
     'bufferViews':bv,'buffers':[{'byteLength':len(blob)}]}
    js=json.dumps(j).encode();js+=b' '*(-len(js)%4)
    open(path,'wb').write(struct.pack('<III',0x46546C67,2,28+len(js)+len(blob))+struct.pack('<II',len(js),0x4E4F534A)+js+struct.pack('<II',len(blob),0x004E4942)+blob)
def tile(i,j,l,n,size,q,clear,extra=()):
    b=f'{W}m18/Tile_+{i:03d}_+{j:03d}_L{l}';V,VT,F,M=obj(b+'.obj');ims=[Image.open(f'{b}_{m}.jpg').convert('RGB') for m in range(M.max()+1)];SZ=np.array([m.size for m in ims])
    if clear:
        G,C,cap=gd();x=np.clip(np.floor(V[:,0]-X0).astype(int),0,NX-1);y=np.clip(np.floor(V[:,1]-Y0).astype(int),0,NY-1)
        g=G[y,x];h=V[:,2]-g;c=cap[y,x];hi=h>c;a=C[y,x]&~hi&(h>-4);out=~a&~hi
        f=F[:,:,0];A=a[f].any(1);kill=A&~out[f].any(1);F=F[~kill];M=M[~kill];V[a,2]=np.minimum(V[a,2],g[a]-.12)
        # drop scraps the clearing leaves behind (poles, half cars); buildings are never small, low and on a street
        _,wl=np.unique(np.round(V*50).astype(np.int64),axis=0,return_inverse=True);wl=wl.ravel();f=wl[F[:,:,0]];n_=wl.max()+1
        e=np.r_[f[:,:2],f[:,1:]];_,lab=connected_components(coo_matrix((np.ones(len(e)),(e[:,0],e[:,1])),shape=(n_,n_)),directed=False)
        vl=lab[wl];nl=lab.max()+1;mn=np.full((nl,3),1e9);mx=-mn;np.minimum.at(mn,vl,V);np.maximum.at(mx,vl,V)
        on=np.zeros(nl,bool);on[vl[C[y,x]]]=True;ht=np.full(nl,-1e9);np.maximum.at(ht,vl,h)
        scrap=on&((mx-mn)[:,:2].max(1)<8)&(ht<9)
        ok=~scrap[vl[F[:,0,0]]];F=F[ok];M=M[ok];print(i,j,'scraps',int(scrap.sum()),'of',nl,flush=True)
    ox,oy=(i-12)*500,(j-12)*500;ctr=V[F[:,:,0]].mean(1);s=500/n
    cx=np.clip(((ctr[:,0]-ox)/s).astype(int),0,n-1);cy=np.clip(((ctr[:,1]-oy)/s).astype(int),0,n-1);res=[]
    for a in range(n):
        for d in range(n):
            q_=(cx==a)&(cy==d);f=F[q_]
            if len(f)<4: continue
            ut,ti=np.unique(f[:,:,1]+M[q_][:,None]*len(VT),return_inverse=True);ti=ti.reshape(-1,3);us=SZ[ut//len(VT)];uv=VT[ut%len(VT)]*us*[1,-1]+us*[0,1]
            e=np.r_[ti[:,:2],ti[:,1:]];_,cc=connected_components(coo_matrix((np.ones(len(e)),(e[:,0],e[:,1])),shape=(len(ut),)*2),directed=False);nc=cc.max()+1
            lo=np.full((nc,2),1e9);up=np.full((nc,2),-1e9);np.minimum.at(lo,cc,uv);np.maximum.at(up,cc,uv)
            sheet=np.zeros(nc,int);sheet[cc]=ut//len(VT);lo=np.maximum(np.floor(lo)-1,0);up=np.minimum(np.ceil(up)+1,SZ[sheet]);wh=np.maximum(up-lo,1)
            wt=np.ones(nc)
            if clear:
                # sharper where people walk: roofs and high floors give up texture to the street front
                fc=cc[ti[:,0]];T3=V[f[:,:,0]];nm_=np.cross(T3[:,1]-T3[:,0],T3[:,2]-T3[:,0]);ar=np.linalg.norm(nm_,axis=1)+1e-9
                hh=T3[:,:,2].mean(1)-G[np.clip((T3[:,0,1]-Y0).astype(int),0,NY-1),np.clip((T3[:,0,0]-X0).astype(int),0,NX-1)]
                A_=np.bincount(fc,ar,nc);hc=np.bincount(fc,ar*hh,nc)/A_;uc=np.bincount(fc,np.abs(nm_[:,2]),nc)/A_
                wt=np.where((hc>10)&(uc>.7),.5,np.where(hc>40,.55,np.where(hc>22,.75,1.)))
            k=min(1.6,np.sqrt(size*size/((wh*wt[:,None])**1).prod(1).sum()));pad=2
            while True:
                ks=np.minimum(1,k*wt)[:,None];w=np.maximum(np.ceil(wh*ks),1).astype(int)+2*pad;r=pack(w[:,0],w[:,1],size)
                if r: break
                k*=.96
            px,py=r;at=Image.new('RGB',(size,size),(110,110,108));sc=(w-2*pad)/wh
            for c in range(nc):
                p=pad/sc[c];box=(max(0,lo[c,0]-p[0]),max(0,lo[c,1]-p[1]),min(SZ[sheet[c],0],up[c,0]+p[0]),min(SZ[sheet[c],1],up[c,1]+p[1]))
                at.paste(ims[sheet[c]].resize((int(w[c,0]),int(w[c,1])),Image.BILINEAR if ks[c,0]>.8 else Image.BOX,box=box),(int(px[c]),int(py[c])))
            uv2=((uv-lo[cc])*sc[cc]+np.c_[px,py][cc]+pad)/size
            key=f[:,:,0].ravel()*(len(ut)+1)+ti.ravel();uk,first,inv=np.unique(key,return_index=True,return_inverse=True)
            P=V[f[:,:,0].ravel()[first]]-[OX,OY,0];P=np.c_[P[:,0],P[:,2],-P[:,1]];U=uv2[ti.ravel()[first]]
            bio=io.BytesIO();at.save(bio,'JPEG',quality=95,subsampling=0);nm=f'{l}_{i}_{j}_{a}_{d}';src=f'{W}glb/{nm}.glb';dst=f'{W}out/{nm}.glb'
            glb(src,P,U,inv.reshape(-1,3),bio.getvalue())
            subprocess.run([W+'gp/gltfpack','-i',src,'-o',dst,'-cc','-tc','-tq',str(q),'-tj','1',*extra],check=True,stdout=subprocess.DEVNULL);os.remove(src)
            res.append(dict(f=nm,l=l,i=i,j=j,a=a,d=d,k=round(float(k),3),tri=len(f),b=os.path.getsize(dst),min=P.min(0).round(1).tolist(),max=P.max(0).round(1).tolist()))
    return res
if __name__=='__main__':
    import time
    for q in (6,8):
        for a in ((16,10,20,4,2048,q,True),(16,10,18,2,2048,q,False)):
            t=time.time();r=tile(*a);print(a,round(time.time()-t),'s',sum(x['b'] for x in r)/1e6,'MB',[x['k'] for x in r][:8],flush=True)
