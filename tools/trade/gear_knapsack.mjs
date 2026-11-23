// Budget-constrained greedy gear fit: repeatedly buy the listing with the best (gain / price), equip it for real, re-evaluate.
//   node gear_knapsack.mjs <base.xml> <out.xml> <budgetDiv> <ehpWeight> <file1.json> [file2.json ...]
// gain = ln(DPS'/DPS) + w * ln(EHP'/EHP); listings that would leave attribute requirements unmet are skipped.
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const [base, out, budgetStr, wStr, ...files] = process.argv.slice(2);
let budget = Number(budgetStr); const W = Number(wStr);
const pob = await connect();
const B = (f) => bn(f);
await pob.call("lua_load_build", { build_name: B(base) });
const num = (t, re) => { const m = t.match(re); return m ? Number(m[1].replace(/,/g, "")) : NaN; };
async function cur() {
  const o = await pob.call("lua_get_stats", { category: "offense" });
  const d = await pob.call("lua_get_stats", { category: "defense" });
  return { dps: num(o, /\nCombinedDPS: ([-0-9.e+]+)/), ehp: num(d, /\nTotalEHP: ([-0-9.e+]+)/), life: num(d, /\nLifeUnreserved: ([-0-9.e+]+)/) };
}
const seen = new Set();
let pool = [];
for (const f of files) for (const r of JSON.parse(fs.readFileSync(f, "utf8"))) {
  const k = r.text.slice(0, 300);
  if (seen.has(k) || !(r.div > 0)) continue;
  seen.add(k); pool.push(r);
}
let s = await cur();
console.log(`start: DPS ${(s.dps / 1e6).toFixed(2)}M EHP ${Math.round(s.ehp)} lifeUnreserved ${s.life}; pool ${pool.length}; budget ${budget} div`);
const bought = [];
const usedSlots = new Set();
while (true) {
  let best = null;
  for (const r of pool) {
    if (r.div > budget + 1e-9 || usedSlots.has(r.slot)) continue;
    const sim = await pob.call("lua_simulate", { slotName: r.slot, itemText: r.text });
    const req = (sim.split(/Attribute requirements not met[^\n]*\n/)[1] || "").split("\n").some((l) => /needs \d+/.test(l) && !/already unmet/.test(l));
    if (req) continue;
    const dps = num(sim, /Combined DPS: [0-9,]+ → ([0-9,]+)/) || s.dps;
    const ehp = num(sim, /Effective HP: [0-9,.]+ → ([0-9,.]+)/) || s.ehp;
    const gain = Math.log(dps / s.dps) + W * Math.log(ehp / s.ehp);
    const ratio = gain / Math.max(r.div, 0.05);
    if (gain > 0.005 && (!best || ratio > best.ratio)) best = { r, gain, ratio, dps, ehp };
  }
  if (!best) break;
  await pob.call("add_item", { item_text: best.r.text, slot_name: best.r.slot });
  budget -= best.r.div; usedSlots.add(best.r.slot);
  s = await cur();
  bought.push({ slot: best.r.slot, name: best.r.name, div: best.r.div, search: best.r.search, dpsAfter: s.dps, ehpAfter: s.ehp });
  console.log(`BUY ${best.r.slot.padEnd(11)} ${String(best.r.div).padStart(5)} div ${best.r.name.padEnd(34)} -> DPS ${(s.dps / 1e6).toFixed(2)}M EHP ${Math.round(s.ehp)} lifeU ${s.life}  (left ${budget.toFixed(2)} div)`);
}
fs.writeFileSync(out.replace(/\.xml$/, "_bought.json"), JSON.stringify(bought, null, 1));
console.log(await pob.call("lua_save_build", { build_name: B(out), overwrite: true }));
pob.close(); process.exit(0);
