// Final checklist per build: resistances, life, attributes, mana pool and sustain (cost/s vs regen + leech).
//   node checklist.mjs <build.xml> ...
import { connect } from "../lib/pobmcp.mjs";
import { num } from "../lib/gemlab.mjs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
for (const b of process.argv.slice(2)) {
  await pob.call("lua_load_build", { build_name: bn(b) });
  const a = await pob.call("lua_get_stats", { category: "all" });
  const f = (await pob.call("export_full_stats", { filter: "Mana" })) + (await pob.call("export_full_stats", { filter: "Life" }));
  const g = (k) => Number((f.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
  const sim = await pob.call("lua_simulate", { toggleFlask: 1 });
  const req = (sim.split("Attribute requirements not met")[1] || "").split("\n").filter((l) => /needs/.test(l)).map((l) => l.trim().replace(/ — already unmet before this change/, "")).join("; ");
  const net = g("ManaRegenRecovery") + g("ManaLeechGainRate") - g("ManaPerSecondCost");
  const lnet = g("LifeRegenRecovery") + g("LifeLeechGainRate") - g("LifePerSecondCost");
  console.log(`${b.padEnd(24)} DPS ${(num(a, "CombinedDPS") / 1e6).toFixed(2)}M Total ${(num(a, "TotalDPS") / 1e6).toFixed(2)}M EHP ${Math.round(num(await pob.call("lua_get_stats", { category: "defense" }), "TotalEHP"))} life ${num(a, "Life")} | res F${num(a, "FireResist")} C${num(a, "ColdResist")} L${num(a, "LightningResist")} Ch${num(a, "ChaosResist")} supp ${num(a, "SpellSuppressionChance")}% | mana unres ${g("ManaUnreserved")} cost ${g("ManaCost")} net ${net.toFixed(0)}/s | life cost ${g("LifePerSecondCost").toFixed(0)}/s net ${lnet.toFixed(0)}/s | attrs: ${req || "OK"}`);
}
pob.close(); process.exit(0);
