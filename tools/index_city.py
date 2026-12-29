"""Step 11. Copy the results into cities/<id> and write tiles.json and city.json."""
from tile import *
import glob,shutil
D='cities/melbourne/';os.makedirs(D+'mesh',exist_ok=True)
T=[]
for p in sorted(glob.glob(W+'meta/*.json')):
    for t in json.load(open(p)):
        r=lambda a:[int(np.floor(v)) for v in a]; T.append([t['f'],t['l'],r(t['min']),[int(np.ceil(v)) for v in t['max']]])
        s=W+f"out/{t['f']}.glb";d=D+f"mesh/{t['f']}.glb"
        if not os.path.exists(d) or os.path.getsize(d)!=os.path.getsize(s): shutil.copy(s,d)
shutil.copytree(W+'data',D,dirs_exist_ok=True)
json.dump({'tiles':T,'street':sorted(os.path.basename(p)[:-4] for p in glob.glob(D+'street/*.bin'))},open(D+'tiles.json','w'),separators=(',',':'))
def at(lat,lon): p=ll2m([[lon,lat]])[0]; return round(p[0]-OX),round(-(p[1]-OY))
# from = compass bearing of the camera as seen from the place
P=[('The city from the river',-37.8160,144.9655,165,950,430,60),('Flinders Street Station',-37.8181,144.9668,130,230,110,15),('Federation Square',-37.8179,144.9689,200,240,130,10),('Arts Centre spire',-37.8213,144.9684,60,330,150,50),('Eureka Tower',-37.8216,144.9645,50,520,260,150),('Bourke Street Mall',-37.8138,144.9640,110,260,150,10),('State Library Victoria',-37.8098,144.9652,245,210,100,10),('Queen Victoria Market',-37.8072,144.9567,170,420,230,0),('Parliament House',-37.8111,144.9736,250,230,100,10),('Royal Exhibition Building',-37.8047,144.9717,180,260,110,15),('Melbourne Cricket Ground',-37.8200,144.9834,240,420,230,10),('Shrine of Remembrance',-37.8305,144.9734,350,300,120,10),('Southern Cross Station',-37.8183,144.9525,130,380,210,10),('Docklands Stadium',-37.8165,144.9475,150,430,230,15)]
pl=[]
for n,la,lo,f,b,h,u in P: x,z=at(la,lo); pl.append(dict(name=n,x=x,z=z,**{'from':f},back=b,high=h,up=u))
street={'Flinders Street Station':(-37.81755,144.96655,100),'Federation Square':(-37.8172,144.9686,250),'Bourke Street Mall':(-37.81375,144.9643,70),'State Library Victoria':(-37.8100,144.9640,340),'Parliament House':(-37.8112,144.9720,70),'The city from the river':(-37.8186,144.9680,340),'Arts Centre spire':(-37.8213,144.9691,340)}
for p in pl:
    if p['name'] in street: a=street[p['name']];p['street']=[*at(*a[:2]),a[2]]
json.dump(dict(name='Melbourne',region='Victoria, Australia',drawn=True,ground=dict(west=-2000,south=-1750,width=4000,height=3500,step=2,streets=[-1490,-1240,990,1240]),start=pl[0],places=pl),open(D+'city.json','w'),indent=1)
print(len(T),sum(os.path.getsize(p) for p in glob.glob(D+'**/*',recursive=True) if os.path.isfile(p))/1e6,'MB')
