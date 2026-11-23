import fs from "node:fs";
const S = JSON.parse(fs.readFileSync("tools/data/trade_stats.json","utf8")).result;
const g = S.find(x=>x.id==="implicit");
for (const e of g.entries) if (/Cast Speed|Lightning Damage|Elemental Resistances|Area Damage|Critical Strike Chance|Spell Damage/i.test(e.text)) console.log(e.id, "|", e.text);
