# Lower gem levels to the highest level whose attribute requirement the build meets.
#   python3 gem_fit.py <in.xml> <out.xml> Str=123 [Dex=..] [Int=..] [only=GemA,GemB]
import sys, re, json
import os as _os
DATA = lambda n: _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', 'data', n)
sys.argv, args = sys.argv[:1], sys.argv[1:]
inF, outF, *rest = args
have = {k: int(v) for k, v in (a.split('=') for a in rest if not a.startswith('only='))}
only = next((a[5:].split(',') for a in rest if a.startswith('only=')), None)
exec(open(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', 'audit', 'gem_req.py')).read().split('f, *lim = sys.argv[1:]')[0])  # meta, GL
def req(lr, multi, sup): return 0 if multi == 0 else round((20 + (lr - 3) * 3) * (multi / 100) ** 0.9 * (0.5 if sup else 0.7))
x = open(inF).read()
def fix(m):
    gm = m.group(0); a = dict(re.findall(r'(\w+)="([^"]*)"', gm))
    gid, nm = a.get('gemId'), a.get('nameSpec')
    if gid not in meta or (only and nm not in only): return gm
    M = meta[gid]; sup = gid.split('/')[-1].startswith('SupportGem'); levels = GL.get(nm) or GL.get(nm + ' Support') or {}
    lv = int(a['level']); lr = levels.get(str(lv), lv)
    bad = [k for k in have if req(lr, M[k], sup) > have[k]]
    if not bad: return gm
    fit = max([int(L) for L, q in levels.items() if all(req(q, M[k], sup) <= have[k] for k in have)] or [1])
    print(f'{nm}: {lv} -> {fit}')
    return re.sub(r'level="\d+"', f'level="{fit}"', gm)
x = re.sub(r'<Gem [^>]*>', fix, x)
open(outF, 'w').write(x)
