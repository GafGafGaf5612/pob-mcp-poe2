import fs from "node:fs";
const W = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/Data/Uniques/weapon.lua","utf8");
const i = W.indexOf("The Annihilating Light");
console.log(W.slice(i, i+900));
