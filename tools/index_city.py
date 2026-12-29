"""Step 11. Copy the results into cities/<id> and write tiles.json and city.json."""
from tile import *
import glob,shutil
D='cities/melbourne/';os.makedirs(D,exist_ok=True)
# only what the viewer loads; the rest of data/ is working material for the later steps
shutil.copytree(W+'data',D,dirs_exist_ok=True,ignore=lambda d,n:[x for x in n if os.path.abspath(d)==os.path.abspath(W+'data') and x in('newer.bin','fronts.bin','floor.bin','trees.bin')])
json.dump({'street':sorted(os.path.basename(p)[:-4] for p in glob.glob(D+'street/*.bin'))},open(D+'tiles.json','w'),separators=(',',':'))
def at(lat,lon): p=ll2m([[lon,lat]])[0]; return round(p[0]-OX),round(-(p[1]-OY))
# from = compass bearing of the camera as seen from the place
P=[('The city from the river',-37.8160,144.9655,165,950,430,60),('Flinders Street Station',-37.8181,144.9668,130,230,110,15),('Federation Square',-37.8179,144.9689,200,240,130,10),('Arts Centre spire',-37.8213,144.9684,60,330,150,50),('Eureka Tower',-37.8216,144.9645,50,520,260,150),('Bourke Street Mall',-37.8138,144.9640,110,260,150,10),('State Library Victoria',-37.8098,144.9652,245,210,100,10),('Queen Victoria Market',-37.8072,144.9567,170,420,230,0),('Parliament House',-37.8111,144.9736,250,230,100,10),('Royal Exhibition Building',-37.8047,144.9717,180,260,110,15),('Melbourne Cricket Ground',-37.8200,144.9834,240,420,230,10),('Shrine of Remembrance',-37.8305,144.9734,350,300,120,10),('Southern Cross Station',-37.8183,144.9525,130,380,210,10),('Docklands Stadium',-37.8165,144.9475,150,430,230,15)]
pl=[]
for n,la,lo,f,b,h,u in P: x,z=at(la,lo); pl.append(dict(name=n,x=x,z=z,**{'from':f},back=b,high=h,up=u))
street={'Flinders Street Station':(-37.81755,144.96655,100),'Federation Square':(-37.8172,144.9686,250),'Bourke Street Mall':(-37.81375,144.9643,70),'State Library Victoria':(-37.81008,144.96424,69),'Parliament House':(-37.8112,144.9720,70),'The city from the river':(-37.8186,144.9680,340),'Arts Centre spire':(-37.8213,144.9691,340)}
for p in pl:
    if p['name'] in street: a=street[p['name']];p['street']=[*at(*a[:2]),a[2]]
# places and settings for the suburbs are kept from the file as it stands
old=json.load(open(D+'city.json')) if os.path.exists(D+'city.json') else {}
pl+=[p for p in old.get('places',[]) if p['name'] not in {q['name'] for q in pl}]
json.dump(dict(suburbs=old.get('suburbs'),name='Melbourne',region='Victoria, Australia',ground=dict(west=-2000,south=-1750,width=4000,height=3500,step=2,streets=[-1490,-1240,990,1240]),start=pl[0],places=pl),open(D+'city.json','w'),indent=1)
print(sum(os.path.getsize(p) for p in glob.glob(D+'**/*',recursive=True) if os.path.isfile(p))/1e6,'MB')
