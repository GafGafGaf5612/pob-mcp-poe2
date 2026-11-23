import fs from "node:fs";
const M = JSON.parse(fs.readFileSync("tools/data/mast330.json","utf8"));
for (const m of M) {
  if (m.name==="Lightning Mastery") for (const e of m.effects) console.log(e.effect, "|", e.stats);
}
console.log("=== Caster Mastery");
for (const m of M) {
  if (m.name==="Caster Mastery") for (const e of m.effects) console.log(e.effect, "|", e.stats);
}
