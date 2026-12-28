"""Builds places.json (search list) and houses.json (street numbers) from three Overpass downloads.
p1: named things in and around Prishtina, p2: towns, malls, hospitals of all Kosovo, p3: addr:street + addr:housenumber in Prishtina.
Usage: python3 build_places.py p1.json p2.json p3.json OUT_DIR   (data (c) OpenStreetMap contributors, ODbL)"""
import json, math, sys
from collections import defaultdict
load = lambda f: json.load(open(f))['elements']
p1, p2, p3 = map(load, sys.argv[1:4]); out = sys.argv[4]
pos = lambda e: (e['lat'], e['lon']) if 'lat' in e else (e['center']['lat'], e['center']['lon'])
dist = lambda a, b: math.hypot((a[0]-b[0])*111195, (a[1]-b[1])*81800)
name = lambda t: (t.get('name:sq') or t['name']).strip()
AREA = ('suburb', 'neighbourhood', 'quarter', 'village', 'town', 'city')
near = [(pos(e), name(e['tags'])) for e in p1+p2 if e['tags'].get('place') in AREA]
def area(p, own):
    best = min((d, n) for d, n in ((dist(p, q), n) for q, n in near) if n != own)
    return best[1] if best[0] < 6000 else ''
SKIP = {'bus_stop','cycleway','footway','path','steps','construction','proposed','traffic_signals','crossing','platform','street_lamp','milestone'}
BIG = {'hospital','university','bus_station','courthouse','townhall','marketplace','police','school','college'}
def weight(t):
    if t.get('place') in ('city','town'): return 5
    if t.get('aeroway') == 'aerodrome' or t.get('shop') == 'mall' or t.get('railway') == 'station': return 5
    if t.get('place'): return 4
    if t.get('amenity') in BIG or t.get('tourism') in ('hotel','museum') or t.get('leisure') in ('park','stadium'): return 3
    if t.get('highway'): return 3
    return 1
items, streets, seen = [], defaultdict(list), []
for e in p2+p1:
    t = e['tags']; p = pos(e); n = name(t)
    if t.get('highway') in SKIP or t.get('public_transport') or t.get('amenity') in ('shelter','atm','bicycle_rental','parking') or t.get('aeroway') == 'helipad' or t.get('railway') in ('rail','platform','abandoned','disused') or len(n) < 2: continue
    alias = ' '.join({t[k] for k in ('name','name:en','alt_name','old_name','short_name','official_name','loc_name') if k in t and t[k] != n})
    (streets[n].append((p, alias)) if 'highway' in t and e['type'] == 'way' else items.append([n, weight(t), p, alias]))
for n, ps in streets.items():                       # one entry per street and town, at its middle piece
    groups = []
    for p, a in ps:
        g = next((g for g in groups if any(dist(p, q) < 900 for q, _ in g)), None)
        g.append((p, a)) if g else groups.append([(p, a)])
    for g in groups:
        c = (sum(p[0] for p, _ in g)/len(g), sum(p[1] for p, _ in g)/len(g))
        items.append([n, 3, min((p for p, _ in g), key=lambda p: dist(p, c)), max((a for _, a in g), key=len)])
towns = {(name(e['tags']), pos(e)) for e in p1+p2 if e['tags'].get('place') in ('city', 'town')}
items.sort(key=lambda i: -i[1]); byname = defaultdict(list); res = []; areas = {}
for n, w, p, a in items:
    if any(dist(p, q) < 250 for q in byname[n.lower()]): continue
    byname[n.lower()].append(p); ar = '' if (n, p) in towns else area(p, n)
    res.append([n, w, round(p[0], 5), round(p[1], 5), areas.setdefault(ar, len(areas))] + ([a] if a else []))
houses = defaultdict(list)
for e in p3:
    t = e['tags']; p = pos(e); s = t['addr:street']; num = t['addr:housenumber']
    if not any(h[0] == num for h in houses[s]): houses[s].append([num, round(p[0], 5), round(p[1], 5)])
dump = lambda o, f: open(f'{out}/{f}', 'w').write(json.dumps(o, ensure_ascii=False, separators=(',', ':')))
dump({'areas': list(areas), 'items': res}, 'places.json'); dump(houses, 'houses.json')
print(len(res), 'places', len(houses), 'streets with numbers', sum(map(len, houses.values())), 'houses')
