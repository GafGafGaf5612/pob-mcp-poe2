import fs from "node:fs";
const t = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/Data/ModExplicit.lua","utf8");
const lines = t.split("\n");
for (let i=0;i<lines.length;i++) {
  const l = lines[i];
  if (/"#% increased Lightning Damage"|"#% increased Spell Damage"|"#% increased Cast Speed"/.test(l) && /weightKey/.test(l)) {
    const wk = (l.match(/weightKey = \{([^}]*)\}/)||[])[1];
    console.log(l.slice(0,120).replace(/\[\"[^\"]*\"\] = \{.*$/,""), "| weightKey:", wk);
  }
}
