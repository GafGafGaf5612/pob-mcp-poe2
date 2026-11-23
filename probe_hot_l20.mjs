import fs from "node:fs";
const t = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/Data/Skills/act_int.lua","utf8");
const i = t.indexOf('skills["HeraldOfThunder"]');
const seg = t.slice(i, i+12000);
const lines = seg.split("\n");
const idx = lines.findIndex(l=>/^\s*\[20\] =/.test(l));
console.log(lines.slice(idx-2, idx+3).join("\n"));
