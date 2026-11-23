# Empty "Weapon 2" when "Weapon 1" holds a staff (PoB's add_item does not clear the offhand for two-handers).
import re,sys,html
STAVES=re.compile(r'\n(Gnarled Branch|Primitive Staff|Long Staff|Royal Staff|Crescent Staff|Woodful Staff|Quarterstaff|Highborn Staff|Moon Staff|Primordial Staff|Lathi|Imperial Staff|Eclipse Staff|Iron Staff|Coiled Staff|Vile Staff|Military Staff|Serpentine Staff|Foul Staff|Ezomyte Staff|Maelstrom Staff|Judgement Staff|\w+ Staff|\w+ Rod)\n')
for f in sys.argv[1:]:
  s=open(f).read()
  m=re.search(r'<Slot [^>]*name="Weapon 1"[^>]*/>',s) or re.search(r'<Slot [^>]*itemId="(\d+)"[^>]*name="Weapon 1"',s)
  slot=re.search(r'<Slot ([^>]*)name="Weapon 1"([^>]*)/>',s)
  iid=re.search(r'itemId="(\d+)"',slot.group(0)).group(1)
  it=re.search(r'<Item id="%s"[^>]*>(.*?)</Item>'%iid,s,re.S)
  txt=html.unescape(it.group(1)) if it else ''
  if STAVES.search('\n'+txt):
    s2=re.sub(r'(<Slot [^>]*?)itemId="\d+"([^>]*name="Weapon 2"/>)',r'\1itemId="0"\2',s)
    s2=re.sub(r'(<Slot [^>]*name="Weapon 2"[^>]*?)itemId="\d+"',r'\1itemId="0"',s2)
    if s2!=s: open(f,'w').write(s2); print(f,'offhand cleared')
    else: print(f,'staff, offhand already empty')
  else: print(f,'no staff')
