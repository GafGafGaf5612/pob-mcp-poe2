import fs from "node:fs";
const M = JSON.parse(fs.readFileSync("tools/data/mast330.json","utf8"));
const arr = Array.isArray(M)?M:Object.values(M);
for (const m of arr) {
  const s = JSON.stringify(m);
  if (/Level of all Lightning|Lightning Skill Gems|Lightning Damage|Shock Effect|Cast Speed/i.test(s) && /Lightning|Spell|Cast/i.test(s)) {
    const name = m.name || m.id || "?";
    const stats = (m.stats||m.effect||[]).join ? (m.stats||[]).join(" / ") : JSON.stringify(m.stats||m.effect||"");
    console.log(name, "|", String(stats).slice(0,200));
  }
}
