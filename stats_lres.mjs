import fs from "node:fs";
const S = JSON.parse(fs.readFileSync("E:/pobmcp/tools/data/trade_stats.json","utf8")).result;
for (const g of S) for (const e of g.entries) if (/to Lightning Resistance$/i.test(e.text)) console.log(g.id, e.id, "|", e.text);
