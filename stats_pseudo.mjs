import fs from "node:fs";
const S = JSON.parse(fs.readFileSync("E:/pobmcp/tools/data/trade_stats.json","utf8")).result;
const g = S.find(x=>x.id==="pseudo");
for (const e of g.entries) if (/life|resistance|cast|spell|mana/i.test(e.text)) console.log(e.id, "|", e.text);
