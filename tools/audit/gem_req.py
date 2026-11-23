# Attribute requirement of every enabled gem in a build (PoB CalcTools.lua:179):
#   req = round((20 + (levelReq - 3) * 3) * (multi / 100) ^ 0.9 * (0.5 if support else 0.7))
#   python3 gem_req.py <build.xml> [Str=..] [Dex=..] [Int=..]   -> gems above the given attribute values and the max level that fits
import sys, re, json
import os as _os
DATA = lambda n: _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', 'data', n)
sys.path.insert(0, _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', 'lib'))
from freshness import verify, POB_SRC  # stale shared data must not be used silently
verify('gemlevels.json')
SRC = str(POB_SRC / 'Data/Gems.lua')
g = open(SRC).read()
meta = {}
for m in re.finditer(r'\["(Metadata/Items/Gems/[^"]+)"\] = \{(.*?)\n\t\},', g, re.S):
    b = m.group(2)
    nm = re.search(r'name = "([^"]+)"', b); 
    meta[m.group(1)] = dict(name=nm.group(1) if nm else '?', support='tags = {' in b and 'support = true' in b,
        Str=int(re.search(r'reqStr = (\d+)', b).group(1)), Dex=int(re.search(r'reqDex = (\d+)', b).group(1)), Int=int(re.search(r'reqInt = (\d+)', b).group(1)))
GL = json.load(open(DATA('gemlevels.json')))
f, *lim = sys.argv[1:]
have = {k: int(v) for k, v in (a.split('=') for a in lim)}
x = open(f).read()
def req(lr, multi, sup): return 0 if multi == 0 else round((20 + (lr - 3) * 3) * (multi / 100) ** 0.9 * (0.5 if sup else 0.7))
for gm in re.findall(r'<Gem [^>]*>', x):
    a = dict(re.findall(r'(\w+)="([^"]*)"', gm))
    if a.get('enabled') != 'true': continue
    gid = a['gemId']; 
    if gid not in meta: continue
    M = meta[gid]; nm = a['nameSpec']; sup = gid.split('/')[-1].startswith('SupportGem')
    lv = int(a['level']); levels = GL.get(nm) or GL.get(nm + ' Support') or {}
    lr = levels.get(str(lv), lv)
    r = {k: req(lr, M[k], sup) for k in ('Str', 'Dex', 'Int')}
    bad = [k for k in r if k in have and r[k] > have[k]]
    if bad:
        fit = max([int(L) for L, q in levels.items() if all(req(q, M[k], sup) <= have[k] for k in bad)] or [0])
        print(f'{nm} ур.{lv}: требует ' + ', '.join(f'{k} {r[k]}' for k in bad) + f' -> максимум ур.{fit}')
