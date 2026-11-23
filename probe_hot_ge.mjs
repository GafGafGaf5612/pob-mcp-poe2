import fs from "node:fs";
const G = JSON.parse(fs.readFileSync("client-data/3_30/GrantedEffects.json","utf8"));
const arr = Array.isArray(G) ? G : Object.values(G);
for (const e of arr) if (/heraldofthunder/i.test(e.Id||"") || /HeraldOfThunder/i.test(e.Id||"")) console.log(JSON.stringify(e).slice(0,500));
