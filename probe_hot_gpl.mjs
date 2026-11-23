import fs from "node:fs";
const P = JSON.parse(fs.readFileSync("client-data/3_30/GrantedEffectsPerLevel.json","utf8"));
const arr = Array.isArray(P)?P:Object.values(P);
const hits = arr.filter(x=>x.GrantedEffect===4089 || x.GrantedEffectId==="HeraldOfThunder");
console.log("entries", hits.length);
console.log(JSON.stringify(hits[19]||hits[0], null, 1));
