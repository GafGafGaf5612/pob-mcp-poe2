# Add immunity suffixes to flasks of a build (writes a new file in this folder).
#   python3 imm_variant.py <in.xml> <out.xml> "Granite Flask=bleed" "Ruby Flask=ignite" "Life Flask=bleedR" ...
# Suffixes (highest tier for item level >= 80; PoB Data/ModFlask.lua:216-250):
#   bleed  of the Iguana   (35-39)% less Duration, Immunity to Bleeding and Corrupted Blood during Effect   (utility flask)
#   freeze of the Penguin  (35-39)% less Duration, Immunity to Freeze and Chill during Effect                (utility)
#   ignite of the Starfish (35-39)% less Duration, Immunity to Ignite during Effect, Removes Burning on use   (utility)
#   shock  of the Eel      (35-39)% less Duration, Immunity to Shock during Effect                          (utility)
#   bleedR of Assuaging    Grants Immunity to Bleeding / Corrupted Blood for 16 s if used while ...          (life / mana flask)
#   freezeR of Thawing, igniteR of Quenching, shockR of the Dielectric (life / mana flask, reactive, 16 s)
# Campaign tiers (item level 4-8): of the Lizard / Deer / Urchin / Conger (45-49% less Duration); of Sealing / Convection / Damping /
# Earthing (6-8 s) — pass "...=bleed:low" etc.
import sys, re
SUF = {
  'bleed': ('of the Iguana', ['37% less Duration', 'Immunity to Bleeding and Corrupted Blood during Effect']),
  'freeze': ('of the Penguin', ['37% less Duration', 'Immunity to Freeze and Chill during Effect']),
  'ignite': ('of the Starfish', ['37% less Duration', 'Immunity to Ignite during Effect', 'Removes Burning on use']),
  'shock': ('of the Eel', ['37% less Duration', 'Immunity to Shock during Effect']),
  'bleedR': ('of Assuaging', ['Grants Immunity to Bleeding for 16 seconds if used while Bleeding', 'Grants Immunity to Corrupted Blood for 16 seconds if used while affected by Corrupted Blood']),
  'freezeR': ('of Thawing', ['Grants Immunity to Chill for 16 seconds if used while Chilled', 'Grants Immunity to Freeze for 16 seconds if used while Frozen']),
  'igniteR': ('of Quenching', ['Grants Immunity to Ignite for 16 seconds if used while Ignited', 'Removes all Burning when used']),
  'shockR': ('of the Dielectric', ['Grants Immunity to Shock for 16 seconds if used while Shocked']),
  'bleed:low': ('of the Lizard', ['47% less Duration', 'Immunity to Bleeding and Corrupted Blood during Effect']),
  'freeze:low': ('of the Deer', ['47% less Duration', 'Immunity to Freeze and Chill during Effect']),
  'ignite:low': ('of the Urchin', ['47% less Duration', 'Immunity to Ignite during Effect', 'Removes Burning on use']),
  'shock:low': ('of the Conger', ['47% less Duration', 'Immunity to Shock during Effect']),
  'bleedR:low': ('of Sealing', ['Grants Immunity to Bleeding for 7 seconds if used while Bleeding', 'Grants Immunity to Corrupted Blood for 7 seconds if used while affected by Corrupted Blood']),
}
inF, outF, *ops = sys.argv[1:]
x = open(inF).read()
# equipped flasks of the active item set: "Flask N=key" targets that slot; "<base name>=key" the equipped flask with that base
act = (re.search(r'<Items [^>]*activeItemSet="(\d+)"', x) or [None, '1'])[1]
aset = next((b for i, b in re.findall(r'<ItemSet [^>]*id="(\d+)"[^>]*>(.*?)</ItemSet>', x, re.S) if i == act), x)
slots = {}
for s_ in re.findall(r'<Slot [^>]*>', aset):
    a = dict(re.findall(r'(\w+)="([^"]*)"', s_))
    if a.get('name', '').startswith('Flask') and a.get('itemId', '0') != '0': slots[a['name']] = a['itemId']
for op in ops:
    base, key = op.split('=')
    name, lines = SUF[key]
    done = False
    def fix(m):
        global done
        body = m.group(2)
        iid = re.search(r'id="(\d+)"', m.group(1)).group(1)
        hdr = re.search(r'Rarity: (\w+)\n([^\n]+)\n', body)
        if base.startswith('Flask '):
            if slots.get(base) != iid: return m.group(0)
        elif iid not in slots.values(): return m.group(0)
        if done or not hdr or (not base.startswith('Flask ') and base not in hdr.group(2)) or hdr.group(1) not in ('NORMAL', 'MAGIC'): return m.group(0)
        title = re.sub(r' of [A-Z][\w\' ]+$', '', hdr.group(2))  # drop an existing suffix (magic flask: one suffix)
        old_suffix_lines = []
        if title != hdr.group(2):
            old_suffix_lines = ['Immunity', 'Grants Immunity', 'Removes', 'less Duration', 'during Effect', 'Evasion Rating during', 'chance to Avoid']
        body2 = body.replace(hdr.group(0), f'Rarity: MAGIC\n{title} {name}\n', 1)
        out = []
        for l in body2.split('\n'):
            if old_suffix_lines and any(s in l for s in old_suffix_lines) and not l.strip().startswith('<'): continue
            out.append(l)
        body2 = '\n'.join(out)
        body2 = re.sub(r'(Implicits: \d+\n)', lambda mm: mm.group(1) + '\n'.join(lines) + '\n', body2, count=1)
        done = True
        return m.group(1) + body2 + m.group(3)
    x = re.sub(r'(<Item id="\d+"[^>]*>)(.*?)(</Item>)', fix, x, flags=re.S)
    print(('ok  ' if done else 'NOT FOUND ') + op)
open(outF, 'w').write(x)
