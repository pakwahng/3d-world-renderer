"""Step 10. The drawn city: plain buildings from the council's roof outlines, a painted ground, and the
detailed street fronts of melbourne_fronts.py placed on the walls they belong to."""
from drawn_colours import *
import gzip,struct,collections as C,mapbox_earcut as ec,pyarrow.parquet as pq,melbourne_fronts
from gone import GONE
O=W+'data/drawn/';os.makedirs(O,exist_ok=True);OX,OY=2000,-250
# the city grid near the station: u runs east along Collins Street, v runs north up Swanston Street
ANG=np.radians(21.4);CU,SU=np.cos(ANG),np.sin(ANG)
uv=lambda p:np.c_[(p[:,0]-OX)*CU+(p[:,1]-OY)*SU,-(p[:,0]-OX)*SU+(p[:,1]-OY)*CU]
xy=lambda u,v:(u*CU-v*SU,u*SU+v*CU)
AT=dict(FL=-269.9,FN=-159.3,CO=-47.7,SW=-4.7,EL=-241.8,LC=72.6,BO=188.7,RU=230.4,EX=460.2,SG=693.0,SP=-1163.5,KI=-933.2,WI=-698.8,QU=-467.7,LB=304.7,LO=416.0,LL=536.3,LT=652.5,AB=780.0,FR=905.7,TH=1038.0,BW=94.0,BX=129.5,MK=779.0,JE=782.0,BT=907.0)
# drawn by hand in landmarks.js, so left out of the plain buildings
LANDMARK={'9362':'cathedral','4817':'station',**{k:'square' for k in('6667','5928','5929','6359','6815','2338')}}
# single parts drawn by hand: the GPO clock tower, St Michael's bell tower, the Women's Centre towers,
# St James Old Cathedral, Queen Victoria Market's sheds, halls and small shops, the State Library's front block and dome, RMIT Building 1's tower, Southern Cross Station's roof and Parliament House's base (structure, top height)
TOWER={('3516',62.8),('8450',59.5),('7900',45.5),('7900',42.5),('7900',44.5),('5833',53.5),('5833',67.5),('1438',52.0),('805193',49.5),('805193',64.0)}
WHOLE={('5833',39.5),('812676',34.9),('812676',22.3),('812895',41.0),('811750',70.6),('811022',36.5),('812654',34.0),('812654',33.0),('813526',31.0),('814028',32.5),('815942',31.0),('815942',37.5),('815942',41.5),('815942',49.0)}
# roofs that lean out over the street, and the height their edge starts from
HANG={('5653',52.7):48,('5653',48.6):48}
def write(name,b): open(O+name,'wb').write(gzip.compress(b,9));print(name,os.path.getsize(O+name))
def main():
    g=np.load(W+'ground.npz');G=g['G'];col=np.load(W+'colours.npz');R=parts();n=len(R)
    gh=lambda x,y:G[np.clip((np.asarray(y)-Y0).astype(int),0,NY-1),np.clip((np.asarray(x)-X0).astype(int),0,NX-1)]
    sid=[r[3] for r in R];mid=np.array([r[0][0].mean(0) for r in R]);mu=uv(mid);near=(np.abs(mu[:,0]+285)<1210)&(np.abs(mu[:,1]-425)<905);core={sid[i] for i in np.nonzero(near)[0]};own={i:k[-4:] if -540<mu[i,0]<340 and mu[i,1]<990 else k for i,k in enumerate(sid) if k in core}
    skip={i for i in range(n) if sid[i] in GONE or own.get(i) in LANDMARK or R[i][4]!='Structure' or (own.get(i),round(float(R[i][2] or 0),1)) in TOWER and R[i][1]>=27 or (own.get(i),round(float(R[i][2] or 0),1)) in WHOLE}
    # height of the tallest thing on every half metre
    im=Image.new('I',(NX*2,NY*2),0);d=ImageDraw.Draw(im)
    for k in np.argsort([r[2] or 0 for r in R]):
        if k in skip: continue
        d.polygon([tuple(v) for v in (R[k][0][0]-[X0,Y0])*2],fill=int(R[k][2]*10)+1000)
        for h in R[k][0][1:]: d.polygon([tuple(v) for v in (h-[X0,Y0])*2],fill=0)
    T=np.array(im);top=lambda x,y:T[np.clip(((y-Y0)*2).astype(int),0,NY*2-1),np.clip(((x-X0)*2).astype(int),0,NX*2-1)]
    sids,si=np.unique(sid,return_inverse=True);Q=[];RV=[];RC=[];RI=[];B=np.zeros((len(sids),8),'u1');rng=np.random.default_rng(3)
    PAL=np.array([[196,186,166],[178,172,160],[150,128,108],[168,164,158],[206,200,188],[140,104,86],[186,176,150]])
    hs=np.zeros(len(sids));area=np.zeros(len(sids))
    for i in range(n):
        if i in skip: continue
        rings=[shapely.LinearRing(q).simplify(.12) for q in R[i][0] if len(q)>3];pg=shapely.Polygon(rings[0],rings[1:])
        if not pg.is_valid: pg=pg.buffer(0)
        for a in getattr(pg,'geoms',[pg]):
            if a.geom_type!='Polygon' or a.area<3: continue
            a=shapely.geometry.polygon.orient(a);c=np.array(a.exterior.coords);m=c.mean(0);z=float(R[i][2]);gr=float(gh(*m))
            if z-gr<2: continue
            s=si[i];hs[s]=max(hs[s],z-gr);area[s]+=a.area
            rc=col['roof'][i];rc=rc if rc.sum() else np.array([150,150,146]);rc=np.clip(rc*.75+38,0,235)
            rr=[np.array(q.coords)[:-1] for q in[a.exterior,*a.interiors]];v=np.concatenate(rr)
            eave=z;pitched=len(v)==4 and z-gr<14 and a.area<700 and R[i][0][0].shape[0]<8 and ((s*7)%10<7)
            if pitched:
                e0,e1=v[1]-v[0],v[2]-v[1];l0,l1=np.hypot(*e0),np.hypot(*e1);v=v if l0>=l1 else np.roll(v,-1,0);w=min(l0,l1);eave=z-min(2.4,w*.28)
                p,q=(v[1]+v[2])/2,(v[3]+v[0])/2;ax=(q-p)/max(np.hypot(*(q-p)),.1);hip=min(w*.35,np.hypot(*(q-p))*.3);p=p+ax*hip;q=q-ax*hip;b=len(RV)
                RV+=[[*v[0],eave],[*v[1],eave],[*p,z],[*q,z],[*v[2],eave],[*v[3],eave],[*q,z],[*p,z],[*v[1],eave],[*v[2],eave],[*p,z],[*v[3],eave],[*v[0],eave],[*q,z]]
                RI+=[b,b+1,b+2,b,b+2,b+3,b+4,b+5,b+6,b+4,b+6,b+7,b+8,b+9,b+10,b+11,b+12,b+13];tile=rc if rc[0]>rc[2]+12 else np.array([112,108,106]);RC+=[tile]*14
            else:
                b=len(RV);t=ec.triangulate_float64(v,np.cumsum([len(q) for q in rr]).astype('u4'));RV+=[[*q,z] for q in v];RI+=(t.astype(int)+b).tolist();RC+=[rc]*len(v)
            for q in [np.vstack([k,k[:1]]) for k in rr]:
                for u,w in zip(q[:-1],q[1:]):
                    L=np.hypot(*(w-u))
                    if L<.25: continue
                    o=np.array([(w-u)[1],-(w-u)[0]])/L
                    # where a taller part of the building stands on the same edge, it draws the wall
                    m=max(1,int(L));t=(np.arange(m)+.5)/m;pin=u+(w-u)*t[:,None]-o*.55
                    bare=(top(pin[:,0],pin[:,1])-1000)/10<=z+.4;cut=np.flatnonzero(np.diff(np.r_[0,bare.astype(int),0]))
                    for c0,c1 in cut.reshape(-1,2):
                        if c1-c0<m and (c1-c0)*L/m<1.5: continue
                        a_,b_=u+(w-u)*c0/m,u+(w-u)*c1/m;t=np.linspace(.08,.92,max(2,min(12,int((c1-c0)*L/m/3)+1)))[:,None];p=a_+(b_-a_)*t+o*.9
                        near=top(p[:,0],p[:,1]);gl=gh(p[:,0],p[:,1]);lo=np.where(near>0,(near-1000)/10,gl-1.).min()
                        if lo>=eave-.25: continue
                        lo=max(lo,float(gl.min())-1.,HANG.get((own.get(i),round(z,1)),-99));Q.append((*a_,*b_,lo,eave,gr,s,1 if (near>0).mean()>.5 else 0))
    for s in range(len(sids)):
        i=int(np.argmax(si==s));wc=col['wall'][i];gc=col['glass'][i]
        wc=wc if wc.sum()>90 else PAL[(s*31)%len(PAL)].astype(float);gc=gc if gc.sum()>30 else np.array([70,80,88.])
        # the scan is hazy and shaded: lift walls a little, and keep a hint of their own hue
        # blue and green walls in the scan are mostly shade, so take most of that out
        if wc[2]>wc[0] or wc[1]>wc[0]+4: wc=wc.mean()+(wc-wc.mean())*.25+[3,1,-3]
        m=wc.mean();wc=np.clip((wc-m)*1.35+m*1.12+14,40,240);m=gc.mean();gc=np.clip((gc-m)*1.2+m*.85,28,120);h=hs[s];r=(s*2654435761%997)/997;dark=wc.mean()<112
        style=(0 if h<9 else 1 if h<26 else (2 if dark else 3) if h<60 else (2 if dark or r<.45 else 4 if r<.75 else 3))
        B[s]=[*wc,*gc,style,min(255,int(h))]
    Q=np.array(Q);RV=np.array(RV);RC=np.array(RC);print('walls',len(Q),'roof triangles',len(RI)//3,'buildings',len(sids))
    Q[:,[0,2]]-=OX;Q[:,[1,3]]-=OY;RV[:,0]-=OX;RV[:,1]-=OY
    # ---- street fronts ----
    P=[(uv(r[0][0]),r[2]) for i,r in enumerate(R) if i in own and r[4]=='Structure' and sid[i] not in GONE];out=[]
    # every wall as (along, across, along, across, height), for streets running each way
    E=[np.array([(a[x],a[1-x],b_[x],b_[1-x],t or 0) for q,t in P for a,b_ in zip(q[:-1],q[1:])]) for x in(0,1)]
    for f in melbourne_fronts.A:
        s,sd=f['side'].split('_');ax=0 if sd in 'NS' else 1;dr=1 if sd in 'NE' else -1;at=AT.get(s,0);zs=[z for _,z0,z1,_ in f['courses'] for z in (z0,z1) if z is not None]
        zref=(min(zs)+max(zs))/2 if f.get('setback') else max(12,min(max(zs)-4,min(zs)+5));off=[]
        for u in np.linspace(f['a'],f['b'],9)[1:-1]:
            e=E[ax];e=e[(e[:,4]>=zref-(2 if f.get('setback') else 0))&((e[:,0]-u)*(e[:,2]-u)<0)];k=(e[:,1]+(e[:,3]-e[:,1])*(u-e[:,0])/(e[:,2]-e[:,0])-at)*dr;k=k[(k>2)&(k<45)];best=k.min() if len(k) else 99
            if best<99: off.append(best)
        if not off and 'line' not in f: print('no wall for',f['side'],f['a'],f['b']);continue
        v=at+dr*float(np.median(off)) if off else 0;va,vb=f.get('line',(v,v));flip=(ax==0 and dr<0) or (ax==1 and dr>0)
        # left end as seen from the street
        l,r=(f['b'],f['a']) if flip else (f['a'],f['b']);vl,vr=(vb,va) if flip else (va,vb);p=xy(l,vl) if ax==0 else xy(vl,l);q=xy(r,vr) if ax==0 else xy(vr,r)
        n_=xy(0,-dr) if ax==0 else xy(-dr,0);gs=[float(gh(p[0]+(q[0]-p[0])*t+n_[0]*2+OX,p[1]+(q[1]-p[1])*t+n_[1]*2+OY)) for t in np.linspace(0,1,5)]
        e=dict(p=[round(x,2) for x in p],q=[round(x,2) for x in q],g=[round(x,2) for x in gs],c=f['c'],k=[[k,z0,z1,o] for k,z0,z1,o in f['courses']]);e.update({k:f[k] for k in('roof','banner','blade') if k in f})
        if flip and 'banner' in f: W_=f['b']-f['a'];e['banner']=[f['banner'][0],*[(f['b']-y,f['b']-x) for x,y in f['banner'][1:]]]
        elif 'banner' in f: e['banner']=[f['banner'][0],*[(x-f['a'],y-f['a']) for x,y in f['banner'][1:]]]
        out.append(e)
    # plain walls that stand just in front of a detailed front step back behind it
    moved=0
    for e in out:
        p,q=np.array(e['p']),np.array(e['q']);L=np.hypot(*(q-p));t=(q-p)/L;n_=np.array([t[1],-t[0]]);z0=min(k[1] if k[1] is not None else -9 for k in e['k']);z1=max(k[2] for k in e['k'])
        a,b_=Q[:,0:2]-p,Q[:,2:4]-p;ta,tb,da,db=a@t,b_@t,a@n_,b_@n_;ov=np.minimum(np.maximum(ta,tb),L)-np.maximum(np.minimum(ta,tb),0)
        m=(ov>.6*np.abs(tb-ta))&(ov>.3)&(np.maximum(da,db)>-.04)&(np.maximum(da,db)<3)&(np.minimum(da,db)>-3)&(Q[:,4]<z1)&(Q[:,5]>z0+1)&(np.abs(tb-ta)>.8*np.hypot(*(b_-a).T))
        Q[m,0:2]-=n_*(da[m]+.06)[:,None];Q[m,2:4]-=n_*(db[m]+.06)[:,None];moved+=m.sum()
    print('walls set back',moved)
    # a front taller than what the survey has behind it gets a block of its own, so it never stands like a billboard
    extra=[]
    for e in out:
        p,q=np.array(e['p']),np.array(e['q']);L=np.hypot(*(q-p));t=(q-p)/L;n_=np.array([-t[1],t[0]]);z=max(k[2] for k in e['k'] if k[0]!='gable')-.4
        if 'roof' in e or L<4: continue
        m=p+t*np.linspace(.12,.88,7)[:,None]*L;hb=max(np.median((top(m[:,0]+n_[0]*k+OX,m[:,1]+n_[1]*k+OY)-1000)/10) for k in(1.5,3))
        if not (2.5<z-hb<45 and hb>5): continue
        d=min(9,L*.8);c=[p+n_*.1,q+n_*.1,q+n_*d,p+n_*d];mid=(p+q)/2+n_*4;s_=int(Q[np.argmin(np.hypot((Q[:,0]+Q[:,2])/2-mid[0],(Q[:,1]+Q[:,3])/2-mid[1])),7]);g0=e['g'][2]
        for i_ in(1,2,3): extra.append((*c[i_],*c[(i_+1)%4],hb-.5,z,g0,s_,0))
        b=len(RV);RV=np.vstack([RV,[[*k,z] for k in c]]);RC=np.vstack([RC,[[158,156,150]]*4]);RI+=[b,b+1,b+2,b,b+2,b+3]
    Q=np.vstack([Q,extra]);print('blocks behind tall fronts',len(extra)//3)
    o=np.lexsort((np.floor(Q[:,1]/500),np.floor(Q[:,0]/500)));Q=Q[o]
    write('buildings.bin',struct.pack('<IIII',len(Q),len(RV),len(RI),len(sids))+np.round(Q[:,:7]*20).astype('<i4').T.tobytes()+Q[:,7].astype('<u4').tobytes()+Q[:,8].astype('<u4').tobytes()+np.round(RV*20).astype('<i4').T.tobytes()+np.array(RI,'<u4').tobytes()+B.tobytes()+RC.astype('u1').tobytes())
    marks={}
    for i in own:
        if own[i] in LANDMARK and R[i][4]=='Structure':
            q=np.array(shapely.LinearRing(uv(R[i][0][0])).simplify(.4).coords)[:-1];q=q if shapely.LinearRing(q).is_ccw else q[::-1]
            marks.setdefault(LANDMARK[own[i]],[]).append([round(float(R[i][1] or 0),1),round(float(R[i][2]),1),np.round(q,1).tolist()])
    json.dump(dict(fronts=out,marks=marks,grid=21.4),open(O+'fronts.json','w'),separators=(',',':'));print('fronts',len(out),os.path.getsize(O+'fronts.json'))
    # ---- ground ----
    st=10;xs=np.arange(X0,X0+NX+1,st);ys=np.arange(Y0,Y0+NY+1,st);low=nd.minimum_filter(G,13);X,Y=np.meshgrid(xs,ys);z=np.minimum(gh(X,Y),low[np.clip(Y-Y0,0,NY-1),np.clip(X-X0,0,NX-1)])-.35
    wat=[]
    for r in pq.read_table(W+'raw/water.parquet',columns=['geometry','class','subtype']).to_pylist():
        s=shapely.from_wkb(r['geometry'])
        if r['class'] in('swimming_pool','fountain'): continue
        for p in getattr(s,'geoms',[s]):
            if p.geom_type=='Polygon': wat.append(p)
    k=2;im=Image.new('L',(NX*k,NY*k),0);d=ImageDraw.Draw(im);tr=lambda c,dx=0,dy=0:[tuple(t) for t in (ll2m(np.array(c)[:,:2])+[dx,dy]-[X0,Y0])*k]
    for r in pq.read_table(W+'raw/land_use.parquet',columns=['geometry','class','subtype']).to_pylist():
        s=shapely.from_wkb(r['geometry']);v=3 if r['subtype'] in('park','recreation','golf','cemetery') or r['class'] in('grass','park','garden','pitch','nature_reserve') else 7 if r['class'] in('railway','construction') else 0
        if not v: continue
        if r['class']=='pitch': v=6
        for p in getattr(s,'geoms',[s]):
            if p.geom_type=='Polygon' and len(p.exterior.coords)>3: d.polygon(tr(p.exterior.coords,-.6,-1.3),fill=v)
    # Federation Square's sandstone plaza
    pz=np.array([(8,-326),(57,-322),(80,-330),(84,-352),(115,-354),(158,-357),(130,-386),(124,-396),(92,-397),(88,-420),(58,-419),(57,-400),(42,-386),(24,-392),(22,-410),(12,-408)],float);px,py=xy(pz[:,0],pz[:,1]);d.polygon([tuple(t) for t in (np.c_[px+OX,py+OY]-[X0,Y0])*k],fill=8)
    KIND={'Road Carriageway':1,'Road Arterial':1,'Road Tram Formation':2,'Road Channel':1,'Road Kerb':4,'Road Median':4,'Road Footway':4,'Road Nature Strip':3}
    for f in sorted(json.load(open(W+'rs.geojson'))['features'],key=lambda f:-float(f['properties']['area'] or 0)):
        v=KIND.get(f['properties']['type'])
        if not v: continue
        gm=f['geometry']
        for p in ([gm['coordinates']] if gm['type']=='Polygon' else gm['coordinates']):
            if len(p[0])>3: d.polygon(tr(p[0]),fill=v)
    wm=Image.new('L',(NX,NY),0);dw=ImageDraw.Draw(wm)
    for p in wat:
        d.polygon(tr(p.exterior.coords,-.6,-1.3),fill=5);dw.polygon([(a/k,b_/k) for a,b_ in tr(p.exterior.coords,-.6,-1.3)],fill=1)
        for h in p.interiors: d.polygon(tr(h.coords,-.6,-1.3),fill=0);dw.polygon([(a/k,b_/k) for a,b_ in tr(h.coords,-.6,-1.3)],fill=0)
    pal=np.array([[176,174,167],[92,95,99],[150,148,142],[128,150,92],[166,164,158],[86,118,128],[116,146,84],[140,132,120],[200,160,128]],'u1');K=np.array(im);img=Image.fromarray(pal[K][::-1]).resize((4096,3686),Image.BOX);img.save(O+'ground.webp',quality=86,method=6)
    # under water the ground sinks out of sight and a flat sheet takes over
    wt=np.array(wm)>0;level=float(np.median(G[wt]));wet=nd.binary_dilation(wt,iterations=7)[np.clip(Y-Y0,0,NY-1),np.clip(X-X0,0,NX-1)];zz=np.where(wet&(z<level+3),np.minimum(z,level-.2),z)
    write('ground.bin',struct.pack('<IIff',len(xs),len(ys),X0-OX,Y0-OY)+np.round(zz*20).astype('<i2').tobytes());print('water level',level,'ground.webp',os.path.getsize(O+'ground.webp'))
    V=[];I=[]
    for p in wat:
        s=shapely.Polygon(ll2m(np.array(p.exterior.coords)[:,:2])+[-.6,-1.3],[ll2m(np.array(h.coords)[:,:2])+[-.6,-1.3] for h in p.interiors]).buffer(0).intersection(shapely.box(X0,Y0,X0+NX,Y0+NY))
        for a in getattr(s,'geoms',[s]):
            if a.geom_type!='Polygon' or a.area<200: continue
            a=a.simplify(.4);rr=[np.array(q.coords)[:-1] for q in[a.exterior,*a.interiors]];v=np.concatenate(rr);c=v.mean(0);zw=float(np.percentile(gh(v[:,0],v[:,1]),15));zw=level+.15 if abs(zw-level)<3 else zw
            t=ec.triangulate_float64(v,np.cumsum([len(q) for q in rr]).astype('u4'));I+=(t.astype(int)+len(V)).tolist();V+=[[x-OX,zw,-(y-OY)] for x,y in v]
    write('water.bin',struct.pack('<II',len(V),len(I))+np.array(V,'<f4').tobytes()+np.array(I,'<u4').tobytes())
def trees():
    # every surveyed tree: x, y, ground, height, spread, trunk, kind
    T=np.load(W+'trees.npz')['T'].astype('f8');T[:,0]-=OX;T[:,1]-=OY;write('trees.bin',np.round(T,2).astype('<f4').tobytes())
if __name__=='__main__': main();trees()
