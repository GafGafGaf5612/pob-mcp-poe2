# Mechanic mining: active skills whose own stats contain multiplicative scalers. Output: mine_skills.json + printed digest.
import re, json, glob, os
def _pob_src():
    try:
        cfg = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '.mcp.json'), encoding='utf-8'))
        p = (cfg.get('mcpServers', {}).get('pob', {}).get('env', {}) or {}).get('POB_PATH')
    except Exception:
        p = None
    return os.path.expanduser(os.environ.get('POB_PATH') or p or '~/Library/Application Support/PathOfBuildingMac/src')
SRC = _pob_src()
PAT = re.compile(r'per_\d+_(strength|dexterity|intelligence|str|dex|int)|per_(strength|dexterity|intelligence)|double_damage|triple_damage|'
                 r'spell_damage_modifiers_apply_to_attack|_final_per_|more_per|per_frenzy|per_power|per_endurance|per_rage|per_\d+_rage|'
                 r'number_of_.*_allowed|repeat|overlap|per_stage|max_stages|per_projectile|per_chain|per_enemy|per_mine|per_trap|per_totem|'
                 r'gain_.*_as_extra|as_extra_|_per_\d+%?_(maximum_)?(life|mana|energy_shield|evasion|armour)|_per_\d+_(life|mana)', re.I)
out = []
for f in sorted(glob.glob(os.path.join(SRC, 'Data', 'Skills', 'act_*.lua'))):
    txt = open(f, encoding='utf-8').read()
    for m in re.finditer(r'^skills\["([^"]+)"\] = \{(.*?)^\}', txt, re.S | re.M):
        sid, body = m.group(1), m.group(2)
        name = (re.search(r'^\tname = "([^"]+)"', body, re.M) or [None, sid])[1]
        if re.search(r'^\thidden = true', body, re.M): continue
        types = re.findall(r'SkillType\.(\w+)\] = true', (re.search(r'skillTypes = \{(.*?)\}', body, re.S) or [None, ''])[1])
        weap = re.findall(r'\["([^"]+)"\] = true', (re.search(r'weaponTypes = \{(.*?)\}', body, re.S) or [None, ''])[1])
        stats = set(re.findall(r'"([a-z0-9_+%]+)"', ' '.join(re.findall(r'(?:constantStats|stats|qualityStats) = \{(.*?)\n\t\}', body, re.S))))
        hits = sorted(s for s in stats if PAT.search(s))
        if hits: out.append({'id': sid, 'name': name, 'file': os.path.basename(f), 'types': types, 'weapons': weap, 'hits': hits})
json.dump(out, open('mine_skills.json', 'w'), indent=1)
for o in out:
    if any(k in o['types'] for k in ['Triggered']) and 'Spell' not in o['types']: pass
    print(f"{o['name'][:38]:38} {','.join(t for t in o['types'] if t in ('Attack','Spell','Minion','Totem','Trap','Mine','DamageOverTime','Projectile','Melee','Brand','Channel'))[:34]:34} | {'; '.join(o['hits'])[:150]}")
print(len(out))
