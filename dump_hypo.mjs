import fs from "node:fs";
const dir = "E:/pob-mcp/PathOfBuilding/src/Data/Skills/";
for (const f of fs.readdirSync(dir)) {
  if (!/^sup_/.test(f)) continue;
  const t = fs.readFileSync(dir+f,"utf8");
  const i = t.indexOf('"Hypothermia"');
  if (i>=0) {
    console.log("file", f, "@", i);
    const seg = t.slice(i, i+1200);
    console.log(seg.split("\n").filter(l=>/statMap|chill|Chill|more|MORE|Condition|description|levels/.test(l)).map(s=>s.trim()).join("\n").slice(0,900));
  }
}
