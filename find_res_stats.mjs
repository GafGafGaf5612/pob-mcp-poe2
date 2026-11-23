import fs from "node:fs";
const S = JSON.parse(fs.readFileSync("tools/data/trade_stats.json","utf8")).result;
for (const g of S) for (const e of g.entries) if (/to (Fire|Cold|Lightning|Chaos) Resistance$/.test(e.text) && /^(explicit|implicit|pseudo)$/.test(g.id)) console.log(g.id, e.id, "|", e.text);
console.log("=== power charge");
for (const g of S) for (const e of g.entries) if (/maximum Power Charge|Power Charge/i.test(e.text)) console.log(g.id, e.id, "|", e.text);
