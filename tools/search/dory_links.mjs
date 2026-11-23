// Honest links: Doryani's 6L (all 6 gems) vs 5L (best 5-gem subset), sustained DPS.   node dory_links.mjs <build.xml>
import fs from "node:fs";
import { lab, num } from "../lib/gemlab.mjs";
import { bn } from "../lib/paths.mjs";
const B = bn(process.argv[2]);
const L = await lab();
const sdps = async () => { const a = await L.pob.call("lua_get_stats", { category: "all" }); const d = await L.pob.call("lua_get_stats", { category: "defense" });
  const f = await L.pob.call("export_full_stats", { filter: "Mana" }); const g = (k) => Number((f.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
  const sus = Math.min(1, g("ManaPerSecondCost") > 0 ? (g("ManaRegenRecovery") + g("ManaLeechGainRate")) / g("ManaPerSecondCost") : 1);
  return { dps: num(a, "CombinedDPS") * sus, ehp: num(d, "TotalEHP"), sus }; };
await L.pob.call("lua_load_build", { build_name: B });
await L.pob.call("add_item", { item_text: fs.readFileSync("doryani_6l.txt", "utf8"), slot_name: "Body Armour" });
const six = await sdps();
console.log(`6L: ${(six.dps / 1e6).toFixed(3)}M EHP ${Math.round(six.ehp)} sustain ${(six.sus * 100).toFixed(0)}%`);
await L.pob.call("lua_save_build", { build_name: bn(process.env.OUT || "h-8-6L.xml"), overwrite: true });
const gems = await L.groupGems(1);
let best = null;
for (let i = 2; i <= gems.length; i++) {
  await L.pob.call("lua_load_build", { build_name: B });
  await L.pob.call("remove_gem", { group_index: 1, gem_index: i });
  const s = await sdps();
  console.log(`5L without ${gems[i - 1].padEnd(26)} ${(s.dps / 1e6).toFixed(3)}M EHP ${Math.round(s.ehp)} sustain ${(s.sus * 100).toFixed(0)}%`);
  if (!best || s.dps > best.dps) { best = { ...s, i, g: gems[i - 1] }; await L.pob.call("lua_save_build", { build_name: bn("h-8-5L.xml"), overwrite: true }); }
}
console.log(`best 5L: without ${best.g} ${(best.dps / 1e6).toFixed(3)}M`);
L.pob.close(); process.exit(0);
