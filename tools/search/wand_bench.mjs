// Wand skill bench under the honest config.
//   stage 1: every wand attack with the same 5 generic supports;  stage 2: greedy 5 supports for the top N skills.
//   node wand_bench.mjs <build.xml> <group> <topN>
import fs from "node:fs";
import { lab } from "../lib/gemlab.mjs";
import { bn } from "../lib/paths.mjs";
const [build, gStr, topStr = "5"] = process.argv.slice(2);
const G = Number(gStr);
const B = bn(build);
const SKILLS = ["Kinetic Bolt", "Kinetic Bolt of Fragmentation", "Kinetic Blast", "Kinetic Blast of Clustering", "Kinetic Fusillade",
  "Kinetic Fusillade of Detonation", "Kinetic Rain", "Kinetic Rain of Impact", "Kinetic Anomaly", "Power Siphon", "Power Siphon of the Archmage",
  "Barrage", "Barrage of Volley Fire", "Frenzy", "Elemental Hit", "Elemental Hit of the Spectrum"];
const GENERIC = ["Elemental Damage with Attacks", "Increased Critical Strikes", "Increased Critical Damage", "Added Lightning Damage", "Vicious Projectiles"];
const CANDS = ["Vicious Projectiles", "Elemental Damage with Attacks", "Increased Critical Strikes", "Increased Critical Damage", "Trinity",
  "Barrage Support", "Greater Multiple Projectiles", "Lesser Multiple Projectiles", "Slower Projectiles", "Added Lightning Damage", "Added Cold Damage",
  "Added Fire Damage", "Physical to Lightning", "Elemental Focus", "Lightning Penetration", "Cold Penetration", "Hypothermia", "Impale", "Brutality",
  "Faster Attacks", "Inspiration", "Power Charge On Critical", "Culling Strike", "Void Manipulation", "Overcharge", "Prismatic Burst", "Chain", "Fork",
  "Pierce", "Returning Projectiles", "Volley", "Combustion", "Kinetic Instability", "Feeding Frenzy", "Concentrated Effect", "Increased Area of Effect",
  "Close Combat", "Nightblade", "Unbound Ailments", "Ice Bite", "Innervate", "Swift Affliction", "Deadly Ailments", "Mark On Hit"];
// supports that create their own condition (config is switched on only while linked)
const GRANTS = { "Power Charge On Critical": [["usePowerCharges", true], ["conditionGainedPowerChargeRecently", true]] };
const L = await lab();
async function applyGrants(chosen) {
  const all = { usePowerCharges: false, conditionGainedPowerChargeRecently: false };
  for (const c of chosen) for (const [k, v] of GRANTS[c] || []) all[k] = v;
  for (const [k, v] of Object.entries(all)) await L.pob.call("set_config", { config_name: k, value: v });
}
const st1 = [];
for (const sk of SKILLS) {
  await L.pob.call("lua_load_build", { build_name: B });
  const r = await L.setGroup(G, [sk, ...GENERIC]);
  const s = await L.stats();
  st1.push({ skill: sk, combined: s.combined, total: s.total, err: r === "ok" ? undefined : r });
  console.log(`S1 ${sk.padEnd(34)} Combined ${(s.combined / 1e6).toFixed(3)}M Total ${(s.total / 1e6).toFixed(3)}M ${r === "ok" ? "" : r.slice(0, 70)}`);
}
st1.sort((a, b) => (b.combined || 0) - (a.combined || 0));
fs.writeFileSync("wand_bench_stage1.json", JSON.stringify(st1, null, 1));
const final = [];
for (const { skill } of st1.slice(0, Number(topStr))) {
  await L.pob.call("lua_load_build", { build_name: B });
  await L.setGroup(G, [skill]);
  const chosen = [];
  for (let slot = 0; slot < 5; slot++) {
    let best = null;
    for (const c of CANDS.filter((c) => !chosen.includes(c))) {
      const a = await L.pob.call("add_gem", { group_index: G, gem_name: c, level: 20, quality: 20 });
      if (/error|not found|unknown|cannot/i.test(a)) continue;
      await applyGrants([...chosen, c]);
      const s = await L.stats();
      const gems = await L.groupGems(G);
      if (gems.length > chosen.length + 1) await L.pob.call("remove_gem", { group_index: G, gem_index: gems.length });
      if (!best || s.combined > best.v) best = { c, v: s.combined };
    }
    if (!best) break;
    chosen.push(best.c);
    await L.pob.call("add_gem", { group_index: G, gem_name: best.c, level: 20, quality: 20 });
  }
  await applyGrants(chosen);
  const s = await L.stats();
  final.push({ skill, supports: chosen, combined: s.combined, total: s.total });
  console.log(`S2 ${skill.padEnd(34)} Combined ${(s.combined / 1e6).toFixed(3)}M Total ${(s.total / 1e6).toFixed(3)}M <- ${chosen.join(", ")}`);
  fs.writeFileSync("wand_bench_stage2.json", JSON.stringify(final, null, 1));
}
L.pob.close(); process.exit(0);
