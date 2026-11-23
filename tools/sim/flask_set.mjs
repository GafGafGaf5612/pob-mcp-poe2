// Final flask set (one evasion suffix only: PoB merges identical magic-flask mods, CalcPerform.lua:1733-1766).
//   node flask_set.mjs <in.xml> <out.xml>
import { connect } from "../lib/pobmcp.mjs";
import { num } from "../lib/gemlab.mjs";
import { bn } from "../lib/paths.mjs";
const [inF, outF] = process.argv.slice(2);
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(inF) });
const set = {
  2: "Rarity: MAGIC\nDoctor's Diamond Flask of the Ibex\n--------\nItem Level: 85\n--------\n23% chance to gain a Flask Charge when you deal a Critical Strike\n53% increased Evasion Rating during Effect",
  3: "Rarity: MAGIC\nSpecialist's Silver Flask\n--------\nItem Level: 85\n--------\n28% chance to gain a Flask Charge when you deal a Critical Strike",
  4: "Rarity: MAGIC\nSpecialist's Jade Flask\n--------\nItem Level: 85\n--------\n28% chance to gain a Flask Charge when you deal a Critical Strike",
  5: "Rarity: MAGIC\nSpecialist's Quicksilver Flask\n--------\nItem Level: 85\n--------\n28% chance to gain a Flask Charge when you deal a Critical Strike",
};
for (const [n, t] of Object.entries(set)) { await pob.call("add_item", { item_text: t, slot_name: `Flask ${n}` }); await pob.call("toggle_flask", { flask_number: Number(n), active: true }); }
await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true });
await pob.call("lua_load_build", { build_name: bn(outF) });
const a = await pob.call("lua_get_stats", { category: "all" });
console.log(`DPS ${(num(a, "CombinedDPS") / 1e6).toFixed(3)}M EHP ${Math.round(num(a, "TotalEHP"))}`);
for (const n of [2, 3, 4, 5]) { const s = await pob.call("lua_simulate", { toggleFlask: n }); console.log(`flask ${n} off:`, (s.match(/Combined DPS: [^\n]+/) || ["DPS unchanged"])[0], "|", (s.match(/Effective HP: [^\n]+/) || ["EHP unchanged"])[0]); }
pob.close(); process.exit(0);
