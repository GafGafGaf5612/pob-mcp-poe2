# Flasks, pantheon and masteries of a PoB build file: python3 show_flasks.py <build.xml>
import sys, re
x = open(sys.argv[1]).read()
items = {m.group(1): m.group(2) for m in re.finditer(r'<Item id="(\d+)"[^>]*>(.*?)</Item>', x, re.S)}
act = re.search(r'<Items [^>]*activeItemSet="(\d+)"', x)
sets = re.findall(r'<ItemSet [^>]*id="(\d+)"[^>]*>(.*?)</ItemSet>', x, re.S)
body = dict(sets).get(act.group(1) if act else '1', sets[0][1] if sets else x)
for s in re.findall(r'<Slot [^>]*>', body):
    a = dict(re.findall(r'(\w+)="([^"]*)"', s))
    if not a.get('name', '').startswith('Flask'): continue
    t = items.get(a.get('itemId'), '')
    ls = [l.strip() for l in t.split('\n') if l.strip() and not re.match(r'(Unique ID|Item Level|Quality|LevelReq|Implicits|Prefix|Suffix|Rarity|\{)', l.strip())]
    act_ = a.get('active', '')
    print(a['name'], 'id', a.get('itemId'), 'active', act_, '|', ' | '.join(ls[:7]))
print('config pantheon/bandit:', re.findall(r'<Input name="(pantheon\w+|bandit)" string="([^"]*)"', x))
