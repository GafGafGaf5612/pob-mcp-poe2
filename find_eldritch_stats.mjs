import fs from "node:fs";
const S = JSON.parse(fs.readFileSync("tools/data/trade_stats.json","utf8")).result;
const pats = [/increased Cast Speed/,/Damage Penetrates #% Lightning Resistance/,/Unnerve Enemies/,/Suppress Spell Damage/,/increased Action Speed/,/Armour from Equipped Helmet and Gloves/];
for (const g of S) for (const e of g.entries) if (g.id==="implicit" && pats.some(p=>p.test(e.text))) console.log(g.id, e.id, "|", e.text);
