import fs from "node:fs";
const S = JSON.parse(fs.readFileSync("client-data/3_30/Stats.json","utf8"));
console.log("type", Array.isArray(S) ? "array" : typeof S, Array.isArray(S) ? S.length : Object.keys(S).length);
const arr = Array.isArray(S) ? S : Object.values(S);
const hit = arr.filter(x => JSON.stringify(x).toLowerCase().includes("non_lightning") || JSON.stringify(x).toLowerCase().includes("nonlightning"));
console.log("non-lightning stats:", hit.length);
for (const h of hit.slice(0,10)) console.log(JSON.stringify(h).slice(0,500));
