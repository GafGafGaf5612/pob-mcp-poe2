import fs from "node:fs";
const S = JSON.parse(fs.readFileSync("client-data/3_30/Stats.json","utf8"));
const arr = Array.isArray(S) ? S : Object.values(S);
for (const e of arr) if (/herald_of_thunder/i.test(e.Id||"")) console.log(e._index, e.Id);
