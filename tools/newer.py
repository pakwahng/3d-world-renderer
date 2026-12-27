"""Step 5b. Buildings in the 2023 footprints that rose after the 2018 scan. Writes newer.pkl."""
from common import *
import shapely,pickle,warnings
warnings.simplefilter('ignore')
def main():
    H=np.load(W+'dsm.npz')['H'];G=np.load(W+'ground.npz')['G'];R=[]
    for f in json.load(open(W+'fp.geojson'))['features']:
        p=f['properties']
        if p['footprint_type']!='Structure' or p['date_captured'][:4]=='2018': continue
        for r in ([f['geometry']['coordinates']] if f['geometry']['type']=='Polygon' else f['geometry']['coordinates']):
            a=shapely.Polygon(ll2m(r[0]),[ll2m(x) for x in r[1:]]);a=a if a.is_valid else a.buffer(0)
            if a.is_empty or a.area<25: continue
            for a in getattr(a,'geoms',[a]):
                c=np.array(a.exterior.coords)[:-1];X,Y=np.meshgrid(np.arange(c[:,0].min(),c[:,0].max(),2),np.arange(c[:,1].min(),c[:,1].max(),2));X=X.ravel();Y=Y.ravel();k=shapely.contains_xy(a,X,Y)
                if k.sum()<4: continue
                xi=(X[k]-X0).astype(int);yi=(Y[k]-Y0).astype(int);k=(xi>=0)&(xi<NX)&(yi>=0)&(yi<NY)
                if not k.any(): continue
                h=H[yi[k],xi[k]];g=G[yi[k],xi[k]];old=np.nanpercentile(h,60);top=p['footprint_max_elevation'];bot=p['footprint_min_elevation'];gr=float(np.median(g))
                # a tower that was already most of this height is in the scan already (church spires, re-surveyed roofs)
                if not np.isfinite(old) or top-old<7 or np.nanpercentile(h,95)-gr>.75*(top-gr): continue
                bot=min(bot,max(old,bot));bot=float(g.min()) if bot<g[0]+4 else bot
                R.append((a.simplify(.15),bot,top,gr,p['structure_id']))
    pickle.dump(R,open(W+'newer.pkl','wb'));print('newer parts',len(R),'structures',len({r[4] for r in R}))
if __name__=='__main__': main()
