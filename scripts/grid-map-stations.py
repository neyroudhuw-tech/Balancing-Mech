# Refreshes the stations and boundaries in app/grid-map.json from data/ and Elexon's unit list. The outline, line routes and
# substations in it stay as they are: they came from Overture Maps (OpenStreetMap data, ODbL).
# Run: python3 scripts/grid-map-stations.py
import collections, csv, json, os, re, urllib.request
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','')
R=ROOT+'data/';O=ROOT+'app/grid-map.json'
d=json.load(open(O))
key=lambda n:re.sub(r'[-_]?\d+[A-Z]?$','',str(n)) or n
ref=json.loads(urllib.request.urlopen('https://data.elexon.co.uk/bmrs/api/v1/reference/bmunits/all',timeout=60).read())
F={'CCGT':'gas','OCGT':'gas','NUCLEAR':'nuclear','WIND':'wind','BIOMASS':'biomass','NPSHYD':'hydro','PS':'ps','COAL':'coal','OIL':'oil'}
nm={}
fu=collections.defaultdict(collections.Counter)
for r in ref:
    f=F.get(r.get('fuelType') or '')
    if r.get('bmUnitName'):nm.setdefault(key(r['nationalGridBmUnit']),r['bmUnitName'].title())
    if f:fu[key(r['nationalGridBmUnit'])][f]+=1
own=collections.defaultdict(list)
for r in csv.DictReader(open(R+'owners.csv')):
    if not r['effective_to'] and r['owner_group'] not in own[r['station_key']]:own[r['station_key']].append(r['owner_group'])
batt={r['station_key'] for r in csv.DictReader(open(R+'batteries.csv'))}
st={}
for r in csv.DictReader(open(R+'locations.csv')):
    k=r['station_key'];st[k]=[(r['name'] or nm.get(k) or k).replace('Crauchan','Cruachan'),float(r['lat']),float(r['lon']),fu[k].most_common(1)[0][0] if k in fu else 'batt' if k in batt else 'other',r['basis'][0],own.get(k,[])]
json.dump(dict(land=d['land'],near=d['near'],L=d['L'],S=d['S'],cfg=json.load(open(R+'config.json'))['bounds'],st=st),open(O,'w'),separators=(',',':'),ensure_ascii=False)
print(len(st), "stations")
