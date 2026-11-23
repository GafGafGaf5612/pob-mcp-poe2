import fs from "node:fs";
const J = JSON.parse(fs.readFileSync("tools/data/trade_filters.json","utf8"));
for (const g of J.result) for (const f of g.filters) if (/link|socket/i.test(f.id)) console.log(g.id, f.id, JSON.stringify(f).slice(0,300));
