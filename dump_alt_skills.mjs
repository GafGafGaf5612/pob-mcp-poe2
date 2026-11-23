import fs from "node:fs";
const t = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/Data/Skills/act_int.lua","utf8");
for (const nm of ["Lightning Tendrils of Escalation","Lightning Tendrils of Eccentricity","Crackling Lance of Disintegration"]) {
  const i = t.indexOf('name = "'+nm+'"');
  console.log("=== "+nm+" @ "+i);
  if (i<0) continue;
  const start = t.lastIndexOf('skills["', i);
  console.log("key:", t.slice(start, t.indexOf('"]', start)+2));
  const seg = t.slice(i, i+2200);
  console.log(seg.split("\n").filter(l=>/description|skillTypes|baseMods|baseFlags|qualityStats|constantStats|levels|\[20\]|\[21\]|more|stage|escalat|repeat|hitTime|interval|final/i.test(l)).map(s=>s.trim()).join("\n").slice(0,1600));
}
