import fs from "node:fs";
const S = JSON.parse(fs.readFileSync("tools/data/trade_stats.json","utf8")).result;
for (const g of S) for (const e of g.entries) {
  if (/Socketed (AoE|Area|Duration|Projectile|Support) Gems|Level of Socketed Gems|increased Cast Speed.*corrupt/i.test(e.text)) console.log(g.id, e.id, "|", e.text);
}
