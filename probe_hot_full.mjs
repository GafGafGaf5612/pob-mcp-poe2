import fs from "node:fs";
const t = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/Data/Skills/act_int.lua","utf8");
const i = t.indexOf('skills["HeraldOfThunder"]');
const seg = t.slice(i, i+7000);
console.log(seg.split("\n").slice(0,95).join("\n"));
