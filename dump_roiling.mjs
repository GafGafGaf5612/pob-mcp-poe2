import fs from "node:fs";
const t = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/TreeData/3_30/tree.lua","utf8");
const i = t.indexOf('"Roiling Tempest"');
console.log(t.slice(i-80, i+500));
