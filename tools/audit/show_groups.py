# Socket groups per slot vs the equipped item's sockets (active item set / skill set).  python3 show_groups.py <build.xml>
import sys, re
x = open(sys.argv[1]).read()
items = {m.group(1): m.group(2) for m in re.finditer(r'<Item id="(\d+)"[^>]*>(.*?)</Item>', x, re.S)}
act = (re.search(r'<Items [^>]*activeItemSet="(\d+)"', x) or [None, '1'])[1]
aset = next((b for i, b in re.findall(r'<ItemSet [^>]*id="(\d+)"[^>]*>(.*?)</ItemSet>', x, re.S) if i == act), x)
eq = {}
for s in re.findall(r'<Slot [^>]*>', aset):
    a = dict(re.findall(r'(\w+)="([^"]*)"', s))
    if a.get('itemId', '0') != '0': eq[a['name']] = items.get(a['itemId'], '')
ss = (re.search(r'<Skills [^>]*activeSkillSet="(\d+)"', x) or [None, '1'])[1]
sk = next((b for i, b in re.findall(r'<SkillSet [^>]*id="(\d+)"[^>]*>(.*?)</SkillSet>', x, re.S) if i == ss), x)
for m in re.finditer(r'<Skill ([^>]*)>(.*?)</Skill>', sk, re.S):
    a = dict(re.findall(r'(\w+)="([^"]*)"', m.group(1)))
    if a.get('enabled') != 'true': continue
    gems = [g[1] for g in re.findall(r'enabled="(\w+)"[^>]*nameSpec="([^"]*)"', m.group(2)) if g[0] == 'true']
    print(f"{a.get('slot','-'):12} {a.get('label','')[:28]:28} {len(gems)} {gems}")
for s in ['Helmet', 'Gloves', 'Boots', 'Weapon 1', 'Weapon 2', 'Body Armour']:
    t = eq.get(s, ''); so = re.search(r'Sockets: ([^\n]*)', t)
    print('  ', s, (t.strip().split('\n')[1:3] if t else '-'), so.group(1) if so else 'нет строки Sockets')
