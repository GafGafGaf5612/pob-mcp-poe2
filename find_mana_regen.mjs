import fs from "node:fs";
const S = JSON.parse(fs.readFileSync("tools/data/trade_stats.json","utf8")).result;
for (const g of S) for (const e of g.entries) if (/Mana Regeneration Rate/i.test(e.text) && g.id==="explicit") console.log(g.id, e.id, "|", e.text);
