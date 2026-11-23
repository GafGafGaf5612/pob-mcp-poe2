# Stub rares (Camp Crown / Camp Grip / Camp Stride) must use a base the character can wear: the highest Evasion base of the slot with
# level requirement <= the stage level (PoB Data/Bases). The stage level is read from the stub's "+N to maximum Life" (= level, cap 90).
#   python3 fix_bases.py <file.xml> ...      (rewrites the files in place; prints changes)
import sys, re, os
B = os.path.expanduser('~/Library/Application Support/PathOfBuildingMac/src/Data/Bases/')
def tiers(fn, typ):
    s = open(B + fn).read(); out = []
    for m in re.finditer(r'itemBases\["([^"]+)"\] = \{(.*?)\n\}', s, re.S):
        b = m.group(2)
        if f'type = "{typ}"' not in b or 'subType = "Evasion"' not in b or 'not_for_sale' in b: continue
        r = re.search(r'req = \{([^}]*)\}', b); lv = re.search(r'level = (\d+)', r.group(1)) if r else None
        dx = re.search(r'dex = (\d+)', r.group(1)) if r else None
        out.append((int(lv.group(1)) if lv else 1, m.group(1), int(dx.group(1)) if dx else 0))
    return sorted(out)
T = {'Camp Crown': tiers('helmet.lua', 'Helmet'), 'Camp Grip': tiers('gloves.lua', 'Gloves'), 'Camp Stride': tiers('boots.lua', 'Boots')}
MAXDEX = int(next((a.split('=')[1] for a in sys.argv if a.startswith('--dex=')), '9999'))
sys.argv = [a for a in sys.argv if not a.startswith('--dex=')]
def pick(name, L): return max([t for t in T[name] if t[0] <= L and t[2] <= MAXDEX], default=T[name][0])[1]
if __name__ == '__main__' and sys.argv[1] == '--show':
    for k, v in T.items(): print(k, v)
    sys.exit()
for f in sys.argv[1:]:
    x = open(f).read(); n = 0
    def fix(m):
        global n
        body = m.group(2)
        h = re.search(r'Rarity: RARE\n(Camp Crown|Camp Grip|Camp Stride)\n([^\n]+)\n', body)
        if not h: return m.group(0)
        life = re.search(r'\+(\d+) to maximum Life', body); L = int(life.group(1)) if life else 1
        nb = pick(h.group(1), L)
        if nb == h.group(2): return m.group(0)
        n += 1
        body = body.replace(h.group(0), f'Rarity: RARE\n{h.group(1)}\n{nb}\n', 1)
        body = re.sub(r'\n(Evasion|Armour|Energy Shield|Ward): \d+', '', body)
        return m.group(1) + body + m.group(3)
    x = re.sub(r'(<Item id="\d+"[^>]*>)(.*?)(</Item>)', fix, x, flags=re.S)
    if n: open(f, 'w').write(x)
    print(f'{f}: {n} заглушек исправлено')
