import fs from "node:fs";
const M = Object.values(JSON.parse(fs.readFileSync("tools/data/mast330.json","utf8")));
for (const m of M) {
  if (m.name==="Lightning Mastery" || m.name==="Caster Mastery") { console.log("== "+m.name); for (const e of m.effects) console.log(e.effect, "|", e.stats); }
}
