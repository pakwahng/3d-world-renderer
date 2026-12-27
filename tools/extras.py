"""Step 7. Street files, rails, tree trunks, newer buildings, names, walls."""
from tile import *
import shapely,gzip,pickle,re,collections as C,mapbox_earcut as ec,pyarrow.parquet as pq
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
bl=(B|wt)&~np.isin(S,[1,2,3,4,6]);bl|=nd.binary_opening(~np.isfinite(H),iterations=3);bl=nd.binary_opening(bl,iterations=1);bl=bl[y0-Y0:y0-Y0+h,x0-X0:x0-X0+w]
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
    b=struct.pack('<II',len(P3),len(I))+np.c_[P3[:,0],P3[:,2],-P3[:,1]].astype('<f4').tobytes()+np.asarray(I,'<u4').tobytes();open(path,'wb').write(gzip.compress(b,9));print(path,len(P3),os.path.getsize(path))
mesh(O+'rails.bin',np.c_[P,z],I)
# 4 trunks for surveyed trees whose canopy is in the scan
T=[]
for t in json.load(open(W+'trees.json')):
    try: yr=int(str(t.get('year_planted') or 1990)[:4])
    except ValueError: yr=1990
    if yr>2013: continue
    p=ll2m([[float(t['longitude']),float(t['latitude'])]])[0];x,y=int(p[0]-X0),int(p[1]-Y0)
    if not(520<p[0]<2980 and -1480<p[1]<980): continue
    top=np.nanmax(H[y-1:y+2,x-1:x+2]);gr=G[y,x]
    if top-gr<3.2 or top-gr>32: continue
    T.append([round(p[0]-OX,1),round(p[1]-OY,1),round(float(gr),1),round(min(.45,max(.09,float(t.get('diameter_breast_height') or 25)/200)),2)])
json.dump(T,open(O+'trunks.json','w'),separators=(',',':'));print('trunks',len(T))
# 5 buildings that rose after the scan
P=[];I=[];N=[];cnt=C.Counter()
for f in json.load(open(W+'fp.geojson'))['features']:
    p=f['properties']
    if p['footprint_type']!='Structure' or p['date_captured'][:4]=='2018': continue
    for r in ([f['geometry']['coordinates']] if f['geometry']['type']=='Polygon' else f['geometry']['coordinates']):
        a=shapely.Polygon(ll2m(r[0]),[ll2m(x) for x in r[1:]]);a=a if a.is_valid else a.buffer(0)
        if a.is_empty or a.area<25: continue
        for a in getattr(a,'geoms',[a]):
            c=np.array(a.exterior.coords)[:-1];xs=np.arange(c[:,0].min(),c[:,0].max(),2);ys=np.arange(c[:,1].min(),c[:,1].max(),2);X,Y=np.meshgrid(xs,ys);X=X.ravel();Y=Y.ravel();k=shapely.contains_xy(a,X,Y)
            if k.sum()<4: continue
            xi=(X[k]-X0).astype(int);yi=(Y[k]-Y0).astype(int);k=(xi>=0)&(xi<NX)&(yi>=0)&(yi<NY)
            if not k.any(): continue
            old=np.nanpercentile(H[yi[k],xi[k]],60);top=p['footprint_max_elevation'];bot=p['footprint_min_elevation']
            gr_=float(np.median(G[yi[k],xi[k]]));p95=np.nanpercentile(H[yi[k],xi[k]],95)
            # a tower that was already most of this height is in the scan already (church spires, re-surveyed roofs)
            if not np.isfinite(old) or top-old<7 or p95-gr_>.75*(top-gr_): continue
            cnt[p['structure_id']]=max(cnt[p['structure_id']],top-G[yi[k][0],xi[k][0]])
            bot=min(bot,max(old,bot)) ;bot=float(G[yi[k],xi[k]].min()) if bot<G[yi[k][0],xi[k][0]]+4 else bot
            a=a.simplify(.15);rr=[np.array(z.coords)[:-1] for z in[a.exterior,*a.interiors]];v=np.concatenate(rr);e=ec.triangulate_float64(v,np.cumsum([len(z) for z in rr]).astype('u4'));b=len(P)
            P+=[[*q,top] for q in v];I+=(e.reshape(-1,3)+b).ravel().tolist()
            for z in rr:
                for m in range(len(z)):
                    b=len(P);u,w_=z[m],z[(m+1)%len(z)];P+=[[*u,bot],[*w_,bot],[*u,top],[*w_,top]];I+=[b,b+1,b+2,b+2,b+1,b+3]
P=np.array(P,float);P[:,0]-=OX;P[:,1]-=OY;mesh(O+'newer.bin',P,I);print('newer structures',len(cnt),sorted(cnt.values())[-12:])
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
# 7 shopfronts and floor behind the scan: cameras in the air never saw under awnings, so the scan has holes there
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
U=shapely.unary_union(A).buffer(-.55).simplify(.25);P=[];I=[]
for a in U.geoms:
    if a.area<20: continue
    for z in [a.exterior,*a.interiors]:
        z=np.array(z.coords)
        for u,w_ in zip(z[:-1],z[1:]):
            L_=np.hypot(*(w_-u));k=max(1,int(np.ceil(L_/12)));t=np.linspace(0,1,k+1)[:,None];q=u+(w_-u)*t;zz=gz(q[:,0],q[:,1])
            for m in range(k):
                b=len(P)
                P+=[[*q[m],zz[m]-.4],[*q[m+1],zz[m+1]-.4],[*q[m],zz[m]+4.3],[*q[m+1],zz[m+1]+4.3]];I+=[b,b+1,b+2,b+2,b+1,b+3]
P=np.array(P)-[OX,OY,0];mesh(O+'fronts.bin',P,I)
s_=10;xs=np.arange(500,3000+s_,s_);ys=np.arange(-1500,1000+s_,s_);X,Y=np.meshgrid(xs,ys);z=gz(X.ravel().astype(float),Y.ravel().astype(float))
low=nd.minimum_filter(G,13);z=np.minimum(z,low[np.clip((Y.ravel()-Y0).astype(int),0,NY-1),np.clip((X.ravel()-X0).astype(int),0,NX-1)])-.35
z=z-3*nd.binary_dilation(wt,iterations=14)[np.clip((Y.ravel()-Y0).astype(int),0,NY-1),np.clip((X.ravel()-X0).astype(int),0,NX-1)]  # never above the river
nx=len(xs);i=(np.arange(len(ys)-1)[:,None]*nx+np.arange(nx-1)).ravel()
mesh(O+'floor.bin',np.c_[X.ravel()-OX,Y.ravel()-OY,np.round(z,1)],np.c_[i,i+1,i+nx,i+nx,i+1,i+nx+1].ravel())
