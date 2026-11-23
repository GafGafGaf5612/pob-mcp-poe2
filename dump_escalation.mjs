import fs from "node:fs";
const t = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/Data/Skills/act_int.lua","utf8");
for (const key of ["LightningTendrilsOfEscalation","LightningTendrils","LightningTendrilsOfEccentricity"]) {
  const i = t.indexOf('skills["'+key+'"]');
  console.log("=== "+key+" @ "+i);
  if (i<0) continue;
  const seg = t.slice(i, i+2600);
  console.log(seg.split("\n").filter(l=>/name =|description|skillTypes|statMap|baseMods|baseFlags|qualityStats|constantStats|levels|\[20\]|\[21\]|more|stage|escalat|repeat|hitTime|channel/i.test(l)).map(s=>s.trim()).join("\n").slice(0,1800));
}
