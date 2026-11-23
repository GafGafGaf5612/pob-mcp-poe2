# Cost in passive points from a build's tree to the nearest node with each immunity / avoidance stat (BFS over the 3.30 tree).
#   python3 reach.py <build.xml> [maxCost=8]
import sys, json, re, collections
import os as _os
DATA = lambda n: _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', 'data', n)
sys.path.insert(0, _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', 'lib'))
from freshness import verify  # stale shared data must not be used silently
verify('tree330_stats.json')
T = json.load(open(DATA('tree330_stats.json')))
x = open(sys.argv[1]).read(); MAX = int(sys.argv[2]) if len(sys.argv) > 2 else 8
spec = re.findall(r'<Spec [^>]*>', x)
act = re.search(r'<Tree [^>]*activeSpec="(\d+)"', x); i = int(act.group(1)) - 1 if act else 0
s = spec[i]; nodes = set(re.search(r'nodes="([^"]*)"', s).group(1).split(','))
me = dict(p.split(',') for p in re.findall(r'\{(\d+,\d+)\}', re.search(r'masteryEffects="([^"]*)"', s).group(1) if re.search(r'masteryEffects="([^"]*)"', s) else ''))
WANT = [
  ('CB immune (Protection Mastery)', lambda n, e: e and 'Corrupted Blood cannot be inflicted' in e),
  ('Reflect +50% all (Protection Mastery)', lambda n, e: e and 'Prevent +50% of Reflected Damage' in e),
  ('Reflect +60% elemental (Elemental Mastery)', lambda n, e: e and 'Reflected Elemental' in e),
  ('Reflect +60% physical (Physical Mastery)', lambda n, e: e and 'Reflected Physical' in e),
  ('Bleed immune if helmet Armour>Evasion', lambda n, e: e and 'Immune to Bleeding if Equipped Helmet' in e),
  ('Suppressed spells no ele ailments', lambda n, e: e and 'Suppressed Spell Damage cannot inflict' in e),
  ('Avoid bleed 30% (mastery/notable)', lambda n, e: 'Avoid Bleeding' in (e or ' | '.join(n['stats']))),
  ('Freeze: Antifreeze/Hibernator/avoid', lambda n, e: not e and re.search(r'Avoid being Frozen|cannot be Frozen', ' | '.join(n['stats']))),
  ('Shock: Insulated/Capacitor/avoid', lambda n, e: not e and re.search(r'Avoid being Shocked|cannot be Shocked|Effect of Shock on you', ' | '.join(n['stats']))),
  ('Ignite: Non-Flammable/Fire Attunement', lambda n, e: not e and re.search(r'Avoid being Ignited|cannot be Ignited|Ignite Duration on you', ' | '.join(n['stats']))),
  ('Spell suppression', lambda n, e: re.search(r'chance to Suppress Spell Damage', e or ' | '.join(n['stats']))),
]
# BFS distance (new nodes) from the allocated set over normal nodes (no ascendancy, masteries are leaves)
dist = {n: 0 for n in nodes if n in T}; prev = {}
dq = collections.deque(dist)
while dq:
    u = dq.popleft()
    if T[u]['mastery'] and u not in nodes: continue
    for v in T[u]['adj']:
        if v not in T or T[v]['asc'] or v in dist: continue
        if T[v]['mastery'] and not (T[u]['notable'] and u in nodes or T[u]['notable']): continue
        if T[v]['name'].endswith('Jewel Socket') and False: continue
        if 'start' in T[v] and T[v].get('start') is not None: continue
        dist[v] = dist[u] + 1; prev[v] = u; dq.append(v)
def path(v, ids=False):
    p = []
    while v in prev: p.append(v if ids else T[v]['name']); v = prev[v]
    return list(reversed(p))
print('allocated', len(nodes), 'masteries', {T[k]['name']: next((e['stats'] for e in T[k]['me'] if str(e['effect']) == v), v) for k, v in me.items() if k in T})
for label, f in WANT:
    best = []
    for k, n in T.items():
        if k not in dist or dist[k] > MAX or n['asc']: continue
        if n['mastery']:
            for e in n['me']:
                if f(n, e['stats']): best.append((dist[k] if k not in nodes else (0 if me.get(k) == str(e['effect']) else 0.5), n['name'], e['stats'][:70], k))
        elif f(n, None): best.append((dist[k], n['name'], ' | '.join(n['stats'])[:90], k))
    best.sort()
    print(f'\n{label}:')
    for d, nm, st, k in best[:3]: print(f'   {d} pts  {nm} [{k}]  {st}  via {" > ".join(path(k)[-6:])}  ids {",".join(path(k, True))}')
