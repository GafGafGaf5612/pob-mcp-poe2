# One PoB file per character with every leveling stage as a named tree spec, item set and skill set.
#   python3 merge_guide.py <final.xml> <out.xml> "<title>=<stage.xml>" ...
# The final build stays as the last (active) set. Only items referenced by a stage's slots are copied, ids renumbered.
import re, sys

final, out, *stages = sys.argv[1:]
F = open(final).read()

def section(s, tag):
    m = re.search(r'<%s\b[^>]*>.*?</%s>' % (tag, tag), s, re.S)
    return m

def items_of(s):
    its = {}
    for m in re.finditer(r'<Item ([^>]*)>(.*?)</Item>', s, re.S):
        iid = re.search(r'\bid="(\d+)"', m.group(1)).group(1)
        its[iid] = m.group(0)
    return its

f_items = section(F, 'Items').group(0)
next_id = max(int(i) for i in items_of(F)) + 1
new_items, new_sets, new_specs, new_skillsets = [], [], [], []
set_id = 100
for k, st in enumerate(stages):
    title, path = st.split('=', 1)
    S = open(path).read()
    # tree spec
    spec = re.search(r'<Spec [^>]*>.*?</Spec>', S, re.S).group(0)
    spec = re.sub(r'\s+title="[^"]*"', '', spec, count=1)
    spec = spec.replace('<Spec ', '<Spec title="%s" ' % title, 1)
    new_specs.append(spec)
    # item set
    its = items_of(S)
    iset = re.search(r'<ItemSet [^>]*>(.*?)</ItemSet>', S, re.S).group(1)
    remap = {}
    slots = []
    for sm in re.finditer(r'<Slot [^>]*/>', iset):
        a = sm.group(0)
        iid = re.search(r'itemId="(\d+)"', a).group(1)
        if iid != '0' and iid in its:
            if iid not in remap:
                remap[iid] = str(next_id); next_id += 1
                new_items.append(re.sub(r'\bid="%s"' % iid, 'id="%s"' % remap[iid], its[iid], count=1))
            a = a.replace('itemId="%s"' % iid, 'itemId="%s"' % remap[iid])
        slots.append(a)
    set_id += 1
    new_sets.append('<ItemSet id="%d" title="%s" useSecondWeaponSet="false">\n%s\n</ItemSet>' % (set_id, title, '\n'.join(slots)))
    # skill set
    sk = re.search(r'<SkillSet [^>]*>(.*?)</SkillSet>', S, re.S).group(1)
    new_skillsets.append('<SkillSet id="%d" title="%s">%s</SkillSet>' % (set_id, title, sk))

# final sets get a title and stay active
F = re.sub(r'<Spec ', '<Spec title="Final L90" ', F, count=1) if 'title=' not in re.search(r'<Spec [^>]*>', F).group(0) else F
F = re.sub(r'(<ItemSet [^>]*?)id="1"', r'\1id="1" title="Final L90"', F, count=1)
F = re.sub(r'(<SkillSet [^>]*?)id="1"', r'\1id="1" title="Final L90"', F, count=1)
# insert stage specs before the final spec, items/sets/skillsets before the closing tags
F = F.replace('<Spec ', '\n'.join(new_specs) + '\n<Spec ', 1)
F = F.replace('</Items>', '\n'.join(new_items + new_sets) + '\n</Items>', 1)
F = F.replace('</Skills>', '\n'.join(new_skillsets) + '\n</Skills>', 1)
# active: final spec is now the last one
nspec = len(re.findall(r'<Spec ', F))
F = re.sub(r'<Tree activeSpec="\d+"', '<Tree activeSpec="%d"' % nspec, F, count=1)
open(out, 'w').write(F)
print(out, 'specs', nspec, 'item sets', len(re.findall(r'<ItemSet ', F)), 'skill sets', len(re.findall(r'<SkillSet ', F)))
