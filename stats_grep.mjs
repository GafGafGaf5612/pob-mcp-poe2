import fs from "node:fs";
const S = JSON.parse(fs.readFileSync("E:/pobmcp/tools/data/trade_stats.json","utf8")).result;
const want = ["pseudo_total_life","pseudo_fire_resistance","pseudo_cold_resistance","pseudo_chaos_resistance","pseudo_cast_speed","pseudo_spell_damage","pseudo_lightning_damage"];
for (const g of S) for (const e of g.entries) if (want.includes(e.id)) console.log(g.id, e.id, e.text);
console.log("--- cast/spell/lightning spell-related ---");
for (const g of S) for (const e of g.entries) if (/cast_speed|spell_damage|lightning_damage/i.test(e.id) && /cast|spell|lightning/i.test(e.text)) console.log(g.id, e.id, e.text);
