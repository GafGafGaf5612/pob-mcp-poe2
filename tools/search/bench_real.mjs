// Greedy 5-support search under the realistic config; condition-granting supports switch their condition on.
//   node bench_real.mjs <build.xml> <group> <topN>
import fs from "node:fs";
import { lab } from "../lib/gemlab.mjs";
import { bn } from "../lib/paths.mjs";
const [build, gStr, topStr = "20"] = process.argv.slice(2);
const G = Number(gStr);
const skills = JSON.parse(fs.readFileSync("bench_stage1.json", "utf8")).slice(0, Number(topStr)).map((x) => x.skill);
const CANDS = ["Melee Physical Damage", "Brutality", "Pulverise", "Impale", "Volatility", "Multistrike", "Melee Splash", "Concentrated Effect",
  "Increased Critical Damage", "Increased Critical Strikes", "Elemental Damage with Attacks", "Ruthless", "Shockwave", "Void Shockwave", "Fist of War", "Ancestral Call",
  "Inspiration", "Trauma", "Rage", "Bloodlust", "Cruelty", "Deadly Ailments", "Faster Attacks", "Behead", "Chance to Bleed", "Maim", "Fortify", "Infused Channelling", "Trinity"];
// conditions a support creates on its own (config switched on while it is linked)
const GRANTS = { Rage: [["multiplierRage", 40]], Fortify: [["buffFortification", true]], "Chance to Bleed": [["conditionEnemyBleeding", true], ["conditionCausedBleedingRecently", true]] };
const L = await lab();
const B = bn(build);
async function applyGrants(chosen) {
  const set = {};
  for (const c of chosen) for (const [k, v] of GRANTS[c] || []) set[k] = v;
  if (chosen.includes("Bloodlust")) { delete set.conditionEnemyBleeding; delete set.conditionCausedBleedingRecently; }
  const all = { multiplierRage: 0, buffFortification: false, conditionEnemyBleeding: false, conditionCausedBleedingRecently: false, ...set };
  for (const [k, v] of Object.entries(all)) await L.pob.call("set_config", { config_name: k, value: v });
}
const final = [];
for (const skill of skills) {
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
      await L.pob.call("remove_gem", { group_index: G, gem_index: gems.length });
      if (!best || s.combined > best.v) best = { c, v: s.combined };
    }
    if (!best) break;
    chosen.push(best.c);
    await L.pob.call("add_gem", { group_index: G, gem_name: best.c, level: 20, quality: 20 });
  }
  await applyGrants(chosen);
  const s = await L.stats();
  final.push({ skill, supports: chosen, combined: s.combined, total: s.total });
  console.log(`${skill.padEnd(36)} Combined ${(s.combined / 1e6).toFixed(2)}M  Total ${(s.total / 1e6).toFixed(2)}M  <- ${chosen.join(", ")}`);
  fs.writeFileSync("bench_real.json", JSON.stringify(final, null, 1));
}
L.pob.close(); process.exit(0);
