// Machine benchmark: every staff-usable attack in the Slayer's main 6L, then greedy support search for the best ones.
//   node skill_bench.mjs <build.xml> <groupIndex> [topN]
import fs from "node:fs";
import { lab } from "../lib/gemlab.mjs";
import { bn } from "../lib/paths.mjs";
const [build, gStr, topStr = "12"] = process.argv.slice(2);
const G = Number(gStr), TOP = Number(topStr);
const skills = JSON.parse(fs.readFileSync("staff_attacks.json", "utf8")).map((s) => s.name).filter((v, i, a) => a.indexOf(v) === i);
const GENERIC = ["Melee Physical Damage", "Brutality", "Increased Critical Damage", "Pulverise", "Impale"];
const CANDS = ["Melee Physical Damage", "Brutality", "Pulverise", "Impale", "Infused Channelling", "Volatility", "Close Combat", "Multistrike", "Melee Splash", "Concentrated Effect",
  "Increased Critical Damage", "Increased Critical Strikes", "Elemental Damage with Attacks", "Ruthless", "Shockwave", "Void Shockwave", "Fist of War", "Ancestral Call", "Inspiration",
  "Trauma", "Rage", "Bloodlust", "Cruelty", "Deadly Ailments", "Faster Attacks", "Damage on Full Life", "Greater Multiple Projectiles", "Vicious Projectiles", "Trinity", "Behead", "Chance to Bleed", "Maim"];
const L = await lab();
const B = bn(build);
const res = [];
for (const sk of skills) {
  await L.pob.call("lua_load_build", { build_name: B });
  const r = await L.setGroup(G, [sk, ...GENERIC]);
  const s = await L.stats();
  res.push({ skill: sk, generic: s.combined, total: s.total, err: r === "ok" ? undefined : r });
  console.log(`${sk.padEnd(40)} ${r === "ok" ? "" : r.slice(0, 50)} Combined ${isNaN(s.combined) ? "—" : (s.combined / 1e6).toFixed(2) + "M"}`);
}
res.sort((a, b) => (b.generic || 0) - (a.generic || 0));
fs.writeFileSync("bench_stage1.json", JSON.stringify(res, null, 1));
console.log("\n=== stage 2: greedy supports for top", TOP);
const final = [];
for (const { skill } of res.slice(0, TOP)) {
  await L.pob.call("lua_load_build", { build_name: B });
  await L.setGroup(G, [skill]);
  const chosen = [];
  for (let slot = 0; slot < 5; slot++) {
    let best = null;
    for (const c of CANDS.filter((c) => !chosen.includes(c))) {
      const a = await L.pob.call("add_gem", { group_index: G, gem_name: c, level: 20, quality: 20 });
      if (/error|not found|unknown|cannot/i.test(a)) continue;
      const s = await L.stats();
      const gems = await L.groupGems(G);
      await L.pob.call("remove_gem", { group_index: G, gem_index: gems.length });
      if (!best || s.combined > best.v) best = { c, v: s.combined };
    }
    if (!best) break;
    chosen.push(best.c);
    await L.pob.call("add_gem", { group_index: G, gem_name: best.c, level: 20, quality: 20 });
  }
  const s = await L.stats();
  final.push({ skill, supports: chosen, combined: s.combined, total: s.total });
  console.log(`${skill.padEnd(40)} Combined ${(s.combined / 1e6).toFixed(2)}M  Total ${(s.total / 1e6).toFixed(2)}M  <- ${chosen.join(", ")}`);
  fs.writeFileSync("bench_stage2.json", JSON.stringify(final, null, 1));
}
L.pob.close(); process.exit(0);
