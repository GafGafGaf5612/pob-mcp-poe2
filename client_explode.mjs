import fs from "node:fs";
const S = JSON.parse(fs.readFileSync("client-data/3_30/Stats.json","utf8"));
const arr = Array.isArray(S) ? S : Object.values(S);
const ex = arr.filter(x => /explode/i.test(x.Id || ""));
console.log("explode stats:", ex.length);
for (const e of ex) console.log(e._index, e.Id, "local:", e.IsLocal);
console.log("--- lightning explode ---");
for (const e of ex) if (/lightning/i.test(e.Id)) console.log(e);
