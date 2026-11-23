import fs from "node:fs";
const Bo = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/Data/Uniques/boots.lua","utf8");
const i = Bo.indexOf("Ralakesh's Impatience");
console.log(Bo.slice(i, i+1100));
