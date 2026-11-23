import fs from "node:fs";
const S = JSON.parse(fs.readFileSync("client-data/3_30/Stats.json","utf8"));
const arr = Array.isArray(S) ? S : Object.values(S);
for (const e of arr) if (/lightning_damage_taken|armour.*lightning|lightning.*armour|lightning_resistance_does_not/i.test(e.Id||"")) console.log(e._index, e.Id, "local:", e.IsLocal);
