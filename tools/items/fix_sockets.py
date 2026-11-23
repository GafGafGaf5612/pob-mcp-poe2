# Move socket groups out of over-filled slots into equipped items with free sockets (active item / skill set).
# A group that needs links (an active gem + supports) goes only where a free linked group is large enough; groups of
# separate active gems (auras, heralds, marks, movement without supports) need free sockets only. Order: Gloves, Weapon 1, Weapon 2, Boots, Helmet.
#   python3 fix_sockets.py <in.xml> <out.xml>
import sys, re
inF, outF = sys.argv[1:3]
x = open(inF).read()
items = {m.group(1): m.group(2) for m in re.finditer(r'<Item id="(\d+)"[^>]*>(.*?)</Item>', x, re.S)}
act = (re.search(r'<Items [^>]*activeItemSet="(\d+)"', x) or [None, '1'])[1]
aset = next((b for i, b in re.findall(r'<ItemSet [^>]*id="(\d+)"[^>]*>(.*?)</ItemSet>', x, re.S) if i == act), x)
sockets, links = {}, {}
for s in re.findall(r'<Slot [^>]*>', aset):
    a = dict(re.findall(r'(\w+)="([^"]*)"', s))
    if a.get('itemId', '0') == '0' or a['name'].startswith('Flask'): continue
    so = re.search(r'Sockets: ([^\n]*)', items.get(a['itemId'], ''))
    if so: groups = so.group(1).strip().split(' '); sockets[a['name']] = sum(len(gp.split('-')) for gp in groups); links[a['name']] = sorted((len(gp.split('-')) for gp in groups), reverse=True)
ss = (re.search(r'<Skills [^>]*activeSkillSet="(\d+)"', x) or [None, '1'])[1]
skm = next((m for m in re.finditer(r'<SkillSet [^>]*id="(\d+)"[^>]*>(.*?)</SkillSet>', x, re.S) if m.group(1) == ss), None)
body = skm.group(2) if skm else x
SUP = re.compile(r'Support|^(Faster Attacks|Faster Casting|Spell Echo|Greater Multiple Projectiles|Multiple Projectiles|Arcane Surge|Pierce|Volley|Archmage|Inspiration|Concentrated Effect|Added \w+ Damage|Increased \w+ \w*|Elemental Focus|Controlled Destruction|Lightning Penetration|Intensify|Barrage|Chain|Fork|Power Charge On Critical|Infused Channelling|Elemental Damage with Attacks|Vicious Projectiles|Swift Affliction|Culling Strike)$')
groups = []
for m in re.finditer(r'<Skill ([^>]*)>(.*?)</Skill>', body, re.S):
    a = dict(re.findall(r'(\w+)="([^"]*)"', m.group(1)))
    if a.get('enabled') != 'true': continue
    gems = [g[1] for g in re.findall(r'enabled="(\w+)"[^>]*nameSpec="([^"]*)"', m.group(2)) if g[0] == 'true']
    groups.append(dict(tag=m.group(1), slot=a.get('slot', ''), label=a.get('label', ''), n=len(gems), linked=any(SUP.search(g) for g in gems)))
used = {}
for gr in groups: used[gr['slot']] = used.get(gr['slot'], 0) + gr['n']
moves = []
for slot in list(sockets):
    over = used.get(slot, 0) - sockets[slot]
    if over <= 0: continue
    for gr in sorted([g for g in groups if g['slot'] == slot and not re.match(r'(Main|Clear)', g['label'])], key=lambda g: (g['linked'], g['n'])):
        if over <= 0: break
        for dst in ['Gloves', 'Weapon 1', 'Weapon 2', 'Boots', 'Helmet']:
            if dst == slot or dst not in sockets: continue
            free = sockets[dst] - used.get(dst, 0)
            if free < gr['n']: continue
            if gr['linked'] and (used.get(dst, 0) > 0 or links[dst][0] < gr['n']): continue
            used[slot] -= gr['n']; used[dst] = used.get(dst, 0) + gr['n']; over -= gr['n']
            moves.append((gr, dst)); break
for gr, dst in moves:
    new = re.sub(r'slot="[^"]*"', f'slot="{dst}"', gr['tag'])
    x = x.replace('<Skill ' + gr['tag'] + '>', '<Skill ' + new + '>', 1)
    print(f'  {gr["label"] or "(без названия)"} ({gr["n"]}): {gr["slot"]} -> {dst}')
bad = [s for s in sockets if used.get(s, 0) > sockets[s]]
print(f'{inF}: перенесено {len(moves)}' + (f'; всё ещё переполнено: {bad}' if bad else ''))
open(outF, 'w').write(x)
