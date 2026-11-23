// Greedy lever search: each lever swaps real listings / adds a gem group; every step re-measures all remaining levers
// on the current build and commits the best (gain / max(cost, 0.02 div)), gain = ln DPS + w ln EHP. Same-slot levers replace.
//   node lever_search.mjs <in.xml> <out.xml> <levers.json> [budgetDiv=1] [w=0.5]
// lever: {label, slot?, cost, item?: text, group?: {slot, gem, level, quality}, config?: {k: v}}
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { num } from "../lib/gemlab.mjs";
import { bn } from "../lib/paths.mjs";
const [inF, outF, lf, bStr = "1", wStr = "0.5"] = process.argv.slice(2);
const W = Number(wStr); let budget = Number(bStr);
const levers = JSON.parse(fs.readFileSync(lf, "utf8"));
const pob = await connect();
const tmp = bn("_lever_cur.xml");
await pob.call("lua_load_build", { build_name: bn(inF) });
await pob.call("lua_save_build", { build_name: tmp, overwrite: true });
const st = async () => {
  const a = await pob.call("lua_get_stats", { category: "all" }); const d = await pob.call("lua_get_stats", { category: "defense" });
  const f = (await pob.call("export_full_stats", { filter: "Mana" })) + (await pob.call("export_full_stats", { filter: "Life" })) + (await pob.call("export_full_stats", { filter: "CullingDPS" }));
  const g = (k) => Number((f.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
  const mc = g("ManaPerSecondCost"), lc = g("LifePerSecondCost");
  const sus = Math.min(1, mc > 0 ? (g("ManaRegenRecovery") + g("ManaLeechGainRate")) / mc : 1, lc > 0 ? (g("LifeRegenRecovery") + g("LifeLeechGainRate")) / lc : 1);
  const raw = num(a, "CombinedDPS") - (process.env.REAL ? g("CullingDPS") : 0); // REAL=1: without Culling Strike equivalent
  // SUSTAIN=1: DPS x share of casts mana/life pay for (PoB does not check); otherwise a cast must at least be payable once
  return { dps: process.env.SUSTAIN ? raw * sus : raw, raw, sus, ehp: num(d, "TotalEHP"), pay: process.env.SUSTAIN ? true : g("ManaCostPayablePool") >= g("ManaCost") };
};
async function apply(l) {
  if (l.item) await pob.call("add_item", { item_text: l.item, slot_name: l.slot });
  if (l.group) {
    await pob.call("create_socket_group", { label: l.label, slot: l.group.slot, enabled: true });
    const g = [...(await pob.call("get_skill_setup", { main_only: false })).matchAll(/\*\*Group (\d+)/g)].length;
    await pob.call("add_gem", { group_index: g, gem_name: l.group.gem, level: l.group.level ?? 20, quality: l.group.quality ?? 0 });
    await pob.call("set_main_skill", { group_index: "main" });
  }
  for (const [k, v] of Object.entries(l.config || {})) await pob.call("set_config", { config_name: k, value: v });
}
let cur = await st();
console.log(`start DPS ${(cur.dps / 1e6).toFixed(3)}M EHP ${Math.round(cur.ehp)} budget ${budget} div`);
const taken = {}; const log = [];
while (true) {
  let best = null;
  for (const l of levers) {
    if (l.done) continue;
    const refund = l.slot && taken[l.slot] ? taken[l.slot].cost : 0;
    const dc = l.cost - refund;
    if (dc > budget + 1e-9) continue;
    await pob.call("lua_load_build", { build_name: tmp });
    await apply(l);
    const s = await st();
    if (!s.pay) continue;
    const gain = Math.log(s.dps / cur.dps) + W * Math.log(s.ehp / cur.ehp);
    const ratio = gain / Math.max(dc, 0.02);
    if (gain > 0.005 && (!best || ratio > best.ratio)) best = { l, gain, ratio, s, dc };
  }
  if (!best) break;
  await pob.call("lua_load_build", { build_name: tmp });
  await apply(best.l);
  await pob.call("lua_save_build", { build_name: tmp, overwrite: true });
  best.l.done = true;
  if (best.l.slot && taken[best.l.slot]) taken[best.l.slot].done = true;
  if (best.l.slot) taken[best.l.slot] = best.l;
  budget -= best.dc; cur = best.s;
  log.push({ label: best.l.label, cost: best.l.cost, dps: cur.dps, ehp: cur.ehp });
  console.log(`+ ${best.l.label.padEnd(40)} ${best.l.cost.toFixed(3)} div -> DPS ${(cur.dps / 1e6).toFixed(3)}M (sustain ${Math.round((cur.sus ?? 1) * 100)}%) EHP ${Math.round(cur.ehp)} (left ${budget.toFixed(2)})`);
}
await pob.call("lua_load_build", { build_name: tmp }); // the committed state, not the last probe
await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true });
fs.writeFileSync(outF.replace(/\.xml$/, "_levers.json"), JSON.stringify(log, null, 1));
pob.close(); process.exit(0);
