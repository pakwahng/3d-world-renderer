"""Step 7. Street files, rails, tree trunks, newer buildings, names, walls."""
from tile import *
import shapely,gzip,glob,pickle,re,collections as C,mapbox_earcut as ec,pyarrow.parquet as pq
from street_surface import gz
from PIL import ImageDraw
O=W+'data/';os.makedirs(O+'street',exist_ok=True)
g=np.load(W+'ground.npz');G,S,B=g['G'],g['S'],g['B'];H=np.load(W+'dsm.npz')['H']
def pub(p,z=None): return np.c_[p[:,0]-OX,p[:,1]-OY]
rd=lambda a,k=1:np.round(np.asarray(a,float),k).tolist()
osm=lambda a:ll2m(a)+[-.6,-1.3]
# 1 street cells
n=0
for k,(v,kd,ix) in pickle.load(open(W+'surf.pkl','rb')).items():
    i,j,a,d=map(int,k.split('_'));x=(i-12)*500+a*125;y=(j-12)*500+d*125;z0=float(v[:,2].min())
    key=np.c_[np.clip(np.round((v[:,0]-x)*500),0,65535),np.clip(np.round((v[:,1]-y)*500),0,65535),np.round((v[:,2]-z0)*100),kd].astype(np.int64)
    u,inv=np.unique(key,axis=0,return_inverse=True);inv=inv.ravel()[ix].astype('<u4')
    b=struct.pack('<IIf',len(u),inv.size,z0)+u[:,:3].astype('<u2').tobytes()+u[:,3].astype('u1').tobytes();b+=b'\0'*(-len(b)%4)
    b+=inv.tobytes();open(O+f'street/{k}.bin','wb').write(b);n+=len(b)
print('street MB',n/1e6)
# 2 walk/drive ground and walls, over the 18-tile area
x0,y0,w,h=0,-2000,4000,3500
q=G[y0-Y0:y0-Y0+h,x0-X0:x0-X0+w].reshape(h//2,2,w//2,2).mean((1,3));q=np.round(q*20).astype('<i2');dq=q.copy();dq[:,1:]=q[:,1:]-q[:,:-1]
open(O+'ground.bin','wb').write(gzip.compress(dq.tobytes(),9))
im=Image.new('L',(NX,NY),0);D=ImageDraw.Draw(im)
for r in pq.read_table(W+'raw/water.parquet',columns=['geometry','class','subtype','level']).to_pylist():
    if r['class'] in('swimming_pool','fountain'): continue
    s=shapely.from_wkb(r['geometry'])
    for p in getattr(s,'geoms',[s]):
        if p.geom_type=='Polygon':
            D.polygon([tuple(z) for z in osm(np.array(p.exterior.coords))-[X0,Y0]],fill=1)
            for t in p.interiors: D.polygon([tuple(z) for z in osm(np.array(t.coords))-[X0,Y0]],fill=0)
wt=np.array(im)>0
bl=(B|wt)&~np.isin(S,[1,2,3,4,6]);bl|=nd.binary_opening(~np.isfinite(H),iterations=3);bl=nd.binary_opening(bl,iterations=1)
# off the street, anything still standing in the scan is solid too
import tidy
_,cleared,crown,_=tidy.rasters();bl|=nd.binary_opening((np.where(np.isfinite(H),H,G)-G>2)&~cleared&~crown&~g['br'],iterations=1)
for x,y in np.load(W+'trees.npz')['T'][:,:2]:
    r,c=int(y-Y0),int(x-X0)
    if S[r,c] not in(1,2,3): bl[r,c]=True  # trunks, but never on the carriageway
# work sheds that are no longer there, and their edges
from drawn_colours import parts
from gone import GONE,OPEN
M=[Image.new('1',(NX,NY)) for _ in 'ab']
for r in parts():
    if r[4]=='Structure': ImageDraw.Draw(M[r[3] in GONE|OPEN]).polygon([tuple(p) for p in r[0][0]-[X0,Y0]],fill=1)
bl&=~(nd.binary_dilation(np.array(M[1]),iterations=3)&~np.array(M[0]))
bl=bl[y0-Y0:y0-Y0+h,x0-X0:x0-X0+w]
open(O+'walls.bin','wb').write(gzip.compress(np.packbits(bl,axis=1,bitorder='little').tobytes(),9))
print('ground',os.path.getsize(O+'ground.bin'),'walls',os.path.getsize(O+'walls.bin'))
# 3 named streets and tram rails
roads=[];rails=[]
keep={'primary','secondary','tertiary','residential','unclassified','living_street','pedestrian','trunk','motorway','service'}
for r in pq.read_table(W+'raw/segment.parquet',columns=['geometry','class','subtype','names','road_flags','rail_flags']).to_pylist():
    s=shapely.from_wkb(r['geometry']);
    if s.geom_type!='LineString': continue
    p=osm(np.array(s.coords));nm=(r['names'] or {}).get('primary');fl={v for f in (r['road_flags'] or r['rail_flags'] or []) for v in f['values']}
    if r['subtype']=='rail' and r['class']=='tram' and 'is_tunnel' not in fl: rails.append(rd(pub(p)))
    if r['subtype']=='road' and r['class'] in keep and nm and 'is_tunnel' not in fl:
        p=np.array(shapely.LineString(p).simplify(.7).coords);roads.append([nm,r['class'],rd(pub(p)),0 if any('link' in f for f in fl) else 1])
json.dump({'roads':roads},open(O+'roads.json','w'),separators=(',',':'))
print('roads',len(roads),'rails',len(rails),C.Counter(r[1] for r in roads))
# rails draped as two strips per track, only over the detailed area
P=[];I=[]
for r in rails:
    p=np.array(r);L=shapely.LineString(p)
    if L.length<3: continue
    t=np.arange(0,L.length,4);t=np.r_[t,L.length];c=np.array([L.interpolate(v).coords[0] for v in t]);dv=np.gradient(c,axis=0);dv/=np.maximum(np.hypot(*dv.T),1e-6)[:,None];nr=np.c_[-dv[:,1],dv[:,0]]
    mx,my=c[:,0]+OX,c[:,1]+OY;ok=(mx>520)&(mx<2980)&(my>-1480)&(my<980)
    for o in(-.7175,.7175):
        for m in range(len(c)-1):
            if not(ok[m] and ok[m+1]): continue
            b=len(P)
            for e,s_ in((m,-.04),(m,.04),(m+1,-.04),(m+1,.04)):P.append(c[e]+nr[e]*(o+s_))
            I+=[b,b+1,b+2,b+2,b+1,b+3]
P=np.array(P);z=gz(P[:,0]+OX,P[:,1]+OY)+.025
def mesh(path,P3,I,extra=None):
    b=struct.pack('<II',len(P3),len(I))+np.c_[P3[:,0],P3[:,2],-P3[:,1]].astype('<f4').tobytes()+np.asarray(I,'<u4').tobytes()+(b'' if extra is None else extra.tobytes());open(path,'wb').write(gzip.compress(b,9));print(path,len(P3),os.path.getsize(path))
mesh(O+'rails.bin',np.c_[P,z],I)
# 4 trees over the detailed area, with the size of crown the scan saw
T=np.load(W+'trees.npz')['T'];T=T[(T[:,0]>500)&(T[:,0]<3000)&(T[:,1]>-1500)&(T[:,1]<1000)];T[:,0]-=OX;T[:,1]-=OY
open(O+'trees.bin','wb').write(gzip.compress(np.round(T,2).astype('<f4').tobytes(),9));print('trees',len(T))
# 5 buildings that rose after the scan
P=[];I=[];K=[]
for a,bot,top,gr,sid in pickle.load(open(W+'newer.pkl','rb')):
    rr=[np.array(z.coords)[:-1] for z in[a.exterior,*a.interiors]];v=np.concatenate(rr);e=ec.triangulate_float64(v,np.cumsum([len(z) for z in rr]).astype('u4'));b=len(P);s_=int(sid)%251
    P+=[[*q,top] for q in v];I+=(e.reshape(-1,3)+b).ravel().tolist();K+=[(s_,0)]*len(v)
    for z in rr:
        for m in range(len(z)):
            b=len(P);u,w_=z[m],z[(m+1)%len(z)];P+=[[*u,bot],[*w_,bot],[*u,top],[*w_,top]];I+=[b,b+1,b+2,b+2,b+1,b+3];K+=[(s_,min(255,int(top-gr)))]*4
P=np.array(P,float);P[:,0]-=OX;P[:,1]-=OY;mesh(O+'newer.bin',P,I,np.array(K,'u1'))
# 6 labels: tall named buildings
L={}
for r in pq.read_table(W+'raw/building.parquet',columns=['geometry','names','height']).to_pylist():
    nm=(r['names'] or {}).get('primary')
    if not nm: continue
    s=shapely.from_wkb(r['geometry']);c=osm([[s.centroid.x,s.centroid.y]])[0];x,y=int(c[0]-X0),int(c[1]-Y0)
    if not(4<x<NX-4 and 4<y<NY-4): continue
    t=np.nanmax(H[y-4:y+5,x-4:x+5]) if np.isfinite(H[y-4:y+5,x-4:x+5]).any() else 0;ht=max(t-G[y,x],0)
    L[nm]=[nm,round(c[0]-OX),round(c[1]-OY),round(float(max(t,(r['height'] or 0)+G[y,x] if (r['height'] or 0)>60 else 0))),round(float(max(ht,r['height'] or 0)))]
L=sorted(L.values(),key=lambda l:-l[4]);print(len(L),L[:15]);json.dump(L[:900],open(O+'buildings.json','w'),separators=(',',':'),ensure_ascii=False)
# 7 shopfronts, awnings and floor: cameras in the air never saw under awnings, so the scan has holes and smears there
from scipy.spatial import cKDTree
A=[]
for f in json.load(open(W+'fp.geojson'))['features']:
    p=f['properties']
    if p['footprint_type']!='Structure' or (p['structure_extrusion'] or 0)<3.6: continue
    for r in ([f['geometry']['coordinates']] if f['geometry']['type']=='Polygon' else f['geometry']['coordinates']):
        c=ll2m(r[0]);m=c.mean(0)
        if not(500<m[0]<3000 and -1500<m[1]<1000): continue
        gr=G[int(m[1]-Y0),int(m[0]-X0)]
        if (p['footprint_min_elevation'] or 0)>gr+6: continue
        a=shapely.Polygon(c);A.append(a if a.is_valid else a.buffer(0))
WA,WB=tidy.walls()[:2];acc=np.zeros((len(WA),4))
for f in glob.glob(W+'meta/walls_*.npz'): z=np.load(f);acc[z['i']]+=z['c']
k=acc[:,3]>3;wc=acc[k,:3]/acc[k,3:];wt_=cKDTree((WA[k]+WB[k])/2);print('coloured walls',k.sum())
crown=np.load(W+'trees.npz')['crown'];hh=np.where(np.isfinite(H),H,G)-G;pick=lambda R,p:R[np.clip((p[:,1]-Y0).astype(int),0,NY-1),np.clip((p[:,0]-X0).astype(int),0,NX-1)]
P=[];I=[];K=[];AP=[];AI=[];AK=[];steps=np.array([.8,1.4,2.,2.6,3.2]);rng=np.random.default_rng(4);runs=0;length=0
PAL=np.array([[38,42,45],[222,216,200],[46,72,62],[92,34,38],[36,52,84],[150,148,142],[176,120,52],[240,238,232]])
def quad(P,I,K,pts,k): b=len(P);P+=pts;K+=k;I+=[b,b+1,b+2,b+2,b+1,b+3]
U=shapely.unary_union(A).simplify(.25)
for a in U.geoms:
    if a.area<20: continue
    a=shapely.geometry.polygon.orient(a)
    for z in [a.exterior,*a.interiors]:
        z=np.array(z.coords)
        for u,w_ in zip(z[:-1],z[1:]):
            L_=np.hypot(*(w_-u))
            if L_<.4: continue
            e=(w_-u)/L_;o=np.array([e[1],-e[0]]);n_=max(1,int(round(L_/3)));t=np.linspace(0,1,n_+1);q=u+(w_-u)*t[:,None];mid=(q[1:]+q[:-1])/2
            zz=gz(q[:,0]+o[0],q[:,1]+o[1]);d_,ci=wt_.query((u+w_)/2);tone=wc[ci] if d_<max(6,L_/2) else np.array([128,126,120.]);tone=np.clip(tone*1.05+8,40,235).astype(int)
            hs=np.stack([pick(hh,mid+o*s_) for s_ in steps],1);pave=np.stack([~np.isin(pick(S,mid+o*s_),[0,1,2,3])&~pick(crown,mid+o*s_) for s_ in steps],1)
            in_=(hs>2.9)&(hs<6.4)&pave;on=in_[:,1]&in_[:,2]&pave.any(1)
            if n_>=3: on=nd.binary_closing(np.pad(on,2,mode='edge'))[2:-2]
            level=np.where(on,np.median(np.where((hs>2.9)&(hs<6.4),hs,np.nan)[:,1:4],axis=1),np.nan);level=np.where(on&~np.isfinite(level),np.nanmedian(level) if np.isfinite(level).any() else 3.6,level)
            # runs of one awning: same height, at least 3 m long
            m=0
            while m<n_:
                if not on[m]: m+=1;continue
                r=m
                while r+1<n_ and on[r+1] and abs(level[r+1]-level[m:r+1].mean())<.7 and r-m<7: r+=1
                if (r-m+1)*L_/n_<2.6: on[m:r+1]=False;m=r+1;continue
                g0=float(max(zz[m:r+2]));top=float(np.clip(np.median(level[m:r+1]),3.3,5.2))+float(zz[m:r+2].mean());top=max(top,g0+3);dep=float(np.clip(np.median(in_[m:r+1].sum(1))*.6+.5,1.5,3.4))
                while dep>1.2 and np.isin(pick(S,mid[m:r+1]+o*(dep+.4)),[1,2,3]).any(): dep-=.3
                level[m:r+1]=top-.32;c=PAL[rng.integers(len(PAL))];c=(np.clip(c+rng.integers(-10,10),0,255)).tolist();x,y=q[m],q[r+1];X_,Y_=x+o*dep,y+o*dep;lo=top-.32
                up=[[*x,top+.12],[*y,top+.12],[*X_,top],[*Y_,top]];un=[[*x,lo],[*y,lo],[*X_,lo],[*Y_,lo]];g_=[int(v*.45+82) for v in c]
                quad(AP,AI,AK,up,[g_+[0]]*4);quad(AP,AI,AK,un,[[205,203,196,1]]*4);quad(AP,AI,AK,[un[2],un[3],up[2],up[3]],[c+[2]]*4)
                quad(AP,AI,AK,[un[0],un[2],up[0],up[2]],[c+[3]]*4);quad(AP,AI,AK,[un[1],un[3],up[1],up[3]],[c+[3]]*4)
                runs+=1;length+=(r-m+1)*L_/n_;m=r+1
            for m in range(n_):
                if on[m]: off=.05;foot=-.4;t0=t1=float(level[m])
                else: off=-.4;foot=-.4;t0=zz[m]+4.3;t1=zz[m+1]+4.3
                x,y=q[m]+o*off,q[m+1]+o*off;hgt=lambda v:int(np.clip(v*25,0,255))
                quad(P,I,K,[[*x,zz[m]+foot],[*y,zz[m+1]+foot],[*x,t0],[*y,t1]],[[*tone,0],[*tone,0],[*tone,hgt(t0-zz[m]-foot)],[*tone,hgt(t1-zz[m+1]-foot)]])
P=np.array(P)-[OX,OY,0];mesh(O+'fronts.bin',P,I,np.array(K,'u1'));AP=np.array(AP)-[OX,OY,0];mesh(O+'awnings.bin',AP,AI,np.array(AK,'u1'));print('awnings',runs,'metres',round(length))
s_=10;xs=np.arange(500,3000+s_,s_);ys=np.arange(-1500,1000+s_,s_);X,Y=np.meshgrid(xs,ys);z=gz(X.ravel().astype(float),Y.ravel().astype(float))
low=nd.minimum_filter(G,13);z=np.minimum(z,low[np.clip((Y.ravel()-Y0).astype(int),0,NY-1),np.clip((X.ravel()-X0).astype(int),0,NX-1)])-.35
z=z-3*nd.binary_dilation(wt,iterations=14)[np.clip((Y.ravel()-Y0).astype(int),0,NY-1),np.clip((X.ravel()-X0).astype(int),0,NX-1)]  # never above the river
nx=len(xs);i=(np.arange(len(ys)-1)[:,None]*nx+np.arange(nx-1)).ravel()
mesh(O+'floor.bin',np.c_[X.ravel()-OX,Y.ravel()-OY,np.round(z,1)],np.c_[i,i+1,i+nx,i+nx,i+1,i+nx+1].ravel())
