import fs from "node:fs";
const M = JSON.parse(fs.readFileSync("tools/data/mast330.json","utf8"));
const arr = Array.isArray(M)?M:Object.values(M);
console.log("count", arr.length);
console.log(JSON.stringify(arr[0],null,1).slice(0,600));
const hits = arr.filter(m=>JSON.stringify(m).includes("Lightning Skill Gems") || JSON.stringify(m).includes("Level of all Lightning"));
for (const m of hits) console.log(JSON.stringify(m).slice(0,500));
