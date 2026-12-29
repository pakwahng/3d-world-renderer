"""Step 4b. Level the few places where the scan misread the ground: tree tops taken for a hill, a building
site's pit, and steps in the road. Each is filled smoothly from the good ground around it."""
from common import *
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve
A=np.radians(21.4);CU,SU=np.cos(A),np.sin(A)
# box on the city grid (u east, v north), the stretches of street inside it that are wrong, and whether only the street is touched
SPOTS=[((500,684,-26,122),[(515,594,-26,122),(502,680,-14,66)],False), # Little Collins Street beside the Melbourne Club's garden
       ((-1140,-1030,470,560),[(-1104,-1063,470,560)],False), # Little Lonsdale Street near Spencer Street
       ((16,84,-168,-151),[(28,72,-168,-151)],True),      # Flinders Lane east of Swanston Street
       ((-152,-90,529,545),[(-138,-103,529,545)],True),  # Little Lonsdale Street behind the State Library
       ((24,80,880,940),[(28,76,894.5,922)],False)] # Franklin Street beside the City Baths, under the old work shed
def fill(G,S,box,bad,street):
    u0,u1,v0,v1=box;q=np.array([(u*CU-v*SU,u*SU+v*CU) for u in(u0,u1) for v in(v0,v1)])+[2000-X0,-250-Y0]
    c0,r0=np.floor(q.min(0)).astype(int)-2;c1,r1=np.ceil(q.max(0)).astype(int)+2
    y,x=np.mgrid[r0:r1,c0:c1];x=x+.5+X0-2000;y=y+.5+Y0+250;u,v=x*CU+y*SU,-x*SU+y*CU
    s=S[r0:r1,c0:c1]>0;z=G[r0:r1,c0:c1];box=(u>u0)&(u<u1)&(v>v0)&(v<v1);wrong=np.any([(u>a)&(u<b)&(v>c)&(v<d) for a,b,c,d in bad],0)
    area=s if street else np.ones_like(s);todo=box&area&(wrong if street else (~s|wrong))
    if not street: todo&=(u>u0+2)&(u<u1-2)&(v>v0+2)&(v<v1-2)&~(s&((v<box_street(v0)[1])|(v>box_street(v1)[0])))
    n=np.full(z.shape,-1);n[todo]=np.arange(todo.sum());I=[];J=[];V=[];rhs=np.zeros(todo.sum());deg=np.zeros(todo.sum())
    for dy,dx in((0,1),(0,-1),(1,0),(-1,0)):
        m=np.roll(n,(-dy,-dx),(0,1));a=np.roll(area,(-dy,-dx),(0,1));w=np.roll(z,(-dy,-dx),(0,1));ok=todo&a;deg[n[ok]]+=1
        t=ok&(m>=0);I+=n[t].tolist();J+=m[t].tolist();V+=[-1.]*int(t.sum());t=ok&(m<0);rhs[n[t]]+=w[t]
    k=len(rhs);deg=np.maximum(deg,1e-9);z[todo]=spsolve(coo_matrix((V+deg.tolist(),(I+list(range(k)),J+list(range(k)))),shape=(k,k)).tocsc(),rhs)
def box_street(v): return v+14,v-14   # the main streets along the edges of a box stay as they are
if __name__=='__main__':
    g=dict(np.load(W+'ground.npz'));old=g['G'].copy()
    for s in SPOTS: fill(g['G'],g['S'],*s)
    np.savez(W+'ground.npz',**g);d=abs(g['G']-old);print('levelled',int((d>.05).sum()),'square metres, by up to',round(float(d.max()),1))
