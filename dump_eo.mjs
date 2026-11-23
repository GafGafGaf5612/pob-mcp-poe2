import fs from "node:fs";
const t = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/TreeData/3_30/tree.lua","utf8");
const i = t.indexOf('"Elemental Overload"');
console.log(t.slice(i-60, i+420));
const j = t.indexOf('"Mind Over Matter"');
console.log(t.slice(j-60, j+420));
