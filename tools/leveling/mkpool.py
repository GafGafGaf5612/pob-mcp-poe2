# Gem pools per class and stage from gem_avail.json (earliest quest/vendor offer incl. Lilly Roth in act 3).
import json,re,sys
import os as _os
DATA = lambda n: _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', 'data', n)
sys.path.insert(0, _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', 'lib'))
from freshness import verify  # external snapshot: warns when old
verify('gem_avail.json')
A=json.load(open(DATA('gem_avail.json')))
EXCL=re.compile(r'Trap|Mine|Totem|Ballista|Minion|Cast on|Cast when|Cast while|Trigger|Melee|Ancestral|Mirage|Momentum|Full Life|Close Combat|Fist of War|^Rage|Awakened|Greater|Empower|Enlighten|Enhance|Blasphemy|Generosity|Arrogance|Bloodlust|Spellslinger|Mark On Hit|Behead|Pulverise|Shockwave|Multistrike|Kinetic Instability|Summon|Manaforged|Hallow|Devour|Flamewood|Sacrifice|Blessing|Eternal Blessing|Divine Blessing|Infernal Legion|Predator|Feeding Frenzy|Meat Shield|Elemental Army|Barrage Support|Swift Assembly|Living Lightning|Fresh Meat|Sacred Wisps|Arrow Nova|Chance to Flee|Knockback|Stun$|Blind' )
UTIL=["Precision","Clarity","Vitality","Sniper's Mark","Assassin's Mark","Herald of Ice","Herald of Thunder","Herald of Ash","Anger","Wrath","Hatred","Haste","Grace","Determination","Discipline","Zealotry","Purity of Elements","Purity of Lightning","Despair","Elemental Weakness","Conductivity","Frostbite","Flammability","Punishment","Vulnerability","Enfeeble","Temporal Chains","Dread Banner","Malevolence"]
def pool(cls,act,L,extra=()):
  sup=[];util=[]
  for n,d in A[cls].items():
    if d['act']>act or d['lvl']>L: continue
    nn=n.replace(' Support','')
    if d['support'] and not EXCL.search(nn): sup.append(nn)
    if nn in UTIL: util.append(nn)
  for e in extra:
    if e in A[cls] and A[cls][e]['act']<=act and A[cls][e]['lvl']<=L: sup.append(e.replace(' Support',''))
  return sorted(set(sup)),sorted(set(util))
if __name__=='__main__':
  cls,act,L=sys.argv[1],int(sys.argv[2]),int(sys.argv[3])
  s,u=pool(cls,act,L); print(len(s),s); print(u)
