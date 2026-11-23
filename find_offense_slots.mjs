import fs from "node:fs";
const dir = "E:/pob-mcp/PathOfBuilding/src/Data/";
for (const f of fs.readdirSync(dir)) {
  if (!/^Mod.*\.lua$/.test(f)) continue;
  const t = fs.readFileSync(dir+f,"utf8").split("\n");
  for (const l of t) {
    if (/"(increased Spell Damage|increased Elemental Damage|increased Cast Speed)"/.test(l) && /weightKey/.test(l)) {
      const wk = (l.match(/weightKey = \{([^}]*)\}/)||[])[1]||"";
      if (/helmet|gloves|boots|ring|amulet|belt|body/.test(wk)) console.log(f, "|", wk.trim(), "|", (l.match(/"(increased[^"]*)"/)||[])[1]);
    }
  }
}
