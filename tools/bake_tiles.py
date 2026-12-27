"""Step 6. Bake every tile at the levels of detail the viewer streams. Safe to stop and resume."""
import tile,json,glob,re,os
W=tile.W
from multiprocessing import Pool
def go(a):
    p=f'{W}meta/{a[2]}_{a[0]}_{a[1]}.json'
    if not os.path.exists(p):
        r=tile.tile(*a);json.dump(r,open(p,'w'))
    return a[:3]
if __name__=='__main__':
    [os.makedirs(W+d,exist_ok=True) for d in ('meta','glb','out')]
    c=lambda i,j:abs(i-15)+abs(j-11)
    T=sorted((int(m[1]),int(m[2])) for m in (re.search(r'\+(\d+)_\+(\d+)_L16.obj',p) for p in glob.glob(W+'m18/*L16.obj')))
    T.sort(key=lambda t:c(*t))
    J=[(i,j,16,1,1024,6,False) for i,j in T]+[(i,j,20,4,2048,7,True) for i,j in T if 13<=i<=17 and 9<=j<=13]+[(i,j,18,2,2048,6,False) for i,j in T if 12<=i<=19 and 8<=j<=14]
    J=[x for x in J if x[2]==20 and x[:2] in ((15,11),(15,10),(16,10),(16,11))]+[x for x in J if x[2]==18]+[x for x in J if x[2]==16]+[x for x in J if x[2]==20 and x[:2] not in ((15,11),(15,10),(16,10),(16,11))]
    print(len(J))
    with Pool(4) as p:
        for k,a in enumerate(p.imap_unordered(go,J)): print(k,a,flush=True)
