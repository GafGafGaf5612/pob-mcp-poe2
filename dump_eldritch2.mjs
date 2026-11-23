import fs from "node:fs";
const t = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/Data/ModEldritch.lua","utf8");
const lines = t.split("\n");
for (const l of lines) {
  if (!/Cast Speed|Lightning Damage|Spell Damage|maximum Life|Mana Reservation|Spell Suppression|Armour and Energy Shield|Movement Speed|Elemental Resistances/.test(l)) continue;
  if (!/type = "(Exarch|Eater)"/.test(l)) continue;
  const wk = (l.match(/weightKey = \{([^}]*)\}/)||[])[1]||"";
  if (!/helmet|gloves|boots/.test(wk)) continue;
  const type=(l.match(/type = "(Exarch|Eater)"/)||[])[1];
  const text=(l.match(/type = "(?:Exarch|Eater)", affix = "", "([^"]*)"/)||[])[1]||"";
  console.log(type.padEnd(6),"|",wk.replace(/"/g,"").replace(/no_tier_\d_eldritch_implicit,/,"").trim().padEnd(40),"|",text);
}
