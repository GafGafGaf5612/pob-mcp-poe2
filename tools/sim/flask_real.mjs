// Realistic flask set: crit-charge prefix (Surgeon's / Doctor's) instead of Alchemist's, so the flasks sustain themselves on a boss.
// Reports each flask's DPS share (simulate toggle) and its uptime = min(1, p * critsPerSec / (chargesUsed / duration)).
//   node flask_real.mjs <in.xml> <out.xml> <critChargeChance%> [suffixEvasion%=53]
import { connect } from "../lib/pobmcp.mjs";
import { num } from "../lib/gemlab.mjs";
import { bn } from "../lib/paths.mjs";
const [inF, outF, pStr, evStr = "53"] = process.argv.slice(2);
const P = Number(pStr) / 100;
const affix = P >= 0.31 ? "Surgeon's" : P >= 0.26 ? "Specialist's" : "Doctor's";
const BASES = { "Diamond Flask": [20, 6], "Silver Flask": [40, 6], "Jade Flask": [30, 6], "Quicksilver Flask": [30, 6] }; // chargesUsed, duration (Data/Bases/flask.lua)
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(inF) });
let slot = 2;
for (const base of Object.keys(BASES)) {
  const t = `Rarity: MAGIC\n${affix} ${base} of the Ibex\n--------\nItem Level: 85\n--------\n${Math.round(P * 100)}% chance to gain a Flask Charge when you deal a Critical Strike\n${evStr}% increased Evasion Rating during Effect`;
  const r = await pob.call("add_item", { item_text: t, slot_name: `Flask ${slot}` });
  if (!/✅/.test(r)) console.log("!!", r.slice(0, 120));
  await pob.call("toggle_flask", { flask_number: slot, active: true });
  slot++;
}
await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true });
await pob.call("lua_load_build", { build_name: bn(outF) }); // toggle_flask does not refresh lua stats until reload
const a = await pob.call("lua_get_stats", { category: "all" });
const f = await pob.call("export_full_stats", { filter: "Speed" });
const aps = num(a, "Speed");
const proj = 5; // Barrage Support: 1 + 4 sequential projectiles, every one a crit at 100% crit chance
const crits = aps * proj * Math.min(1, num(a, "CritChance") / 100);
console.log(`DPS ${(num(a, "CombinedDPS") / 1e6).toFixed(3)}M EHP ${Math.round(num(a, "TotalEHP"))} | ${aps.toFixed(2)} attacks/s x ${proj} projectiles -> ${crits.toFixed(1)} crits/s`);
slot = 2;
for (const [base, [used, dur]] of Object.entries(BASES)) {
  const s = await pob.call("lua_simulate", { toggleFlask: slot });
  const m = s.match(/Combined DPS: ([\d,]+) → ([\d,]+)/);
  const share = m ? 1 - Number(m[2].replace(/,/g, "")) / Number(m[1].replace(/,/g, "")) : 0;
  const up = Math.min(1, (P * crits) / (used / dur));
  console.log(`  Flask ${slot} ${base.padEnd(18)} DPS share ${(share * 100).toFixed(1)}%  uptime ${(up * 100).toFixed(0)}%  (needs ${(used / dur).toFixed(1)} charges/s, gets ${(P * crits).toFixed(1)})`);
  slot++;
}
pob.close(); process.exit(0);
