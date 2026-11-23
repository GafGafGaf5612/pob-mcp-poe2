import fs from "node:fs";
const U = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/Data/Uniques/amulet.lua","utf8");
for (const n of ["Ashes of the Stars","Badge of the Brotherhood","Original Sin"]) {
  const i = U.indexOf(n);
  console.log("=== "+n+" @ "+i);
  if (i>=0) console.log(U.slice(i, i+700));
}
const Bo = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/Data/Uniques/boots.lua","utf8");
const i = Bo.indexOf("Ralakesh's Impatience");
console.log("=== Ralakesh @ "+i); if(i>=0) console.log(Bo.slice(i,i+600));
