// Projectile volley v2: 7 monsters shoot at once, attack projectiles (arrows) and spell projectiles, PER DAMAGE TYPE (v1 used PoB's
// normal-monster config = physical only, which overstates spells: most monster spells are elemental or chaos). For each type the
// enemy damage is set to that type only (ail_lib.setEnemy); PoB gives landed hits to die, evade / dodge, block, suppression.
// Monte Carlo as in volley.mjs: hit +-20%, 5% crits x1.5, suppressed spell = (1 - SpellSuppressionEffect); scenarios 7 normal, rare+6, Splitting 21.
//   node volley2.mjs <build.xml> <monsterLevel> [mapMods comma-separated]
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { setEnemy, TYPES, MIX } from "../lib/ail_lib.mjs";
import { bn } from "../lib/paths.mjs";
const [f, Ms, modsS = ""] = process.argv.slice(2);
const M = Number(Ms), mods = modsS ? modsS.split(",") : [];
const pob = await connect();
const g = (t, k) => Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
await pob.call("lua_load_build", { build_name: bn(f) });
const cfg = { enemyIsBoss: "None", enemyLevel: M, multiplierMapModTier: "HIGH" };
const PRE = ["Savage", "Burning", "Freezing", "Shocking", "Profane", "Armoured", "Resistant", "Fleet", "Empowered", "Impaling"];
mods.filter((m) => PRE.includes(m)).forEach((m, i) => (cfg[`MapPrefix${i + 1}`] = m));
mods.filter((m) => m.startsWith("of ")).forEach((m, i) => (cfg[`MapSuffix${i + 1}`] = m));
for (const [k, v] of Object.entries(cfg)) await pob.call("set_config", { config_name: k, value: v });
let seed = 99; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const res = { build: f, M, mods };
for (const kind of ["Projectile", "Spell"]) {
  await pob.call("set_config", { config_name: "enemyDamageType", value: kind });
  res[kind] = {};
  for (const ty of TYPES) {
    await setEnemy(pob, M, "normal", ty);
    let t = ""; for (const x of ["NumberOf", "Chance", "Suppression"]) t += await pob.call("export_full_stats", { filter: x });
    const ndh = g(t, "NumberOfDamagingHits");
    const notHit = kind === "Projectile" ? g(t, "ProjectileNotHitChance") / 100 : g(t, "EffectiveSpellDodgeChance") / 100;
    const block = (kind === "Projectile" ? g(t, "ProjectileBlockChance") : g(t, "SpellProjectileBlockChance") || g(t, "SpellBlockChance")) / 100;
    const supp = kind === "Spell" ? Math.min(1, g(t, "EffectiveSpellSuppressionChance") / 100) : 0, suppEff = g(t, "SpellSuppressionEffect") / 100 || 0.4;
    const sim = (shots, w) => { let dead = 0; const N = 20000; for (let s = 0; s < N; s++) { let d = 0; for (let i = 0; i < shots; i++) { if (rnd() < notHit || rnd() < block) continue; let h = w[i % w.length] * (0.8 + 0.4 * rnd()) * (rnd() < 0.05 ? 1.5 : 1) / 1.025; if (rnd() < supp) h *= 1 - suppEff; d += h; } if (d >= ndh) dead++; } return dead / N; };
    res[kind][ty] = { ndh, notHit, block, supp, pack7: sim(7, [1]), rare: sim(7, [1.5, 1, 1, 1, 1, 1, 1]), split21: sim(21, [1]) };
  }
  await setEnemy(pob, M, "normal");
  const w = (k) => TYPES.reduce((a, ty) => a + MIX[ty] * res[kind][ty][k], 0);
  res[kind].mix = { pack7: w("pack7"), rare: w("rare"), split21: w("split21") };
  console.log(`${f} M${M} ${mods.join("+") || "без модов"} | ${kind === "Projectile" ? "стрелы" : "заклинания"}: ` + TYPES.map((ty) => { const r = res[kind][ty]; return `${ty} ${r.ndh.toFixed(1)} поп., мимо ${(r.notHit * 100).toFixed(0)}%${r.block ? ", блок " + (r.block * 100).toFixed(0) + "%" : ""}${r.supp ? ", подавл. " + (r.supp * 100).toFixed(0) + "%" : ""} → смерть ${(r.pack7 * 100).toFixed(1)}%/${(r.split21 * 100).toFixed(0)}%`; }).join(" | ") + ` || по смеси паков: 7 → ${(res[kind].mix.pack7 * 100).toFixed(1)}%, редкий+6 → ${(res[kind].mix.rare * 100).toFixed(1)}%, Splitting 21 → ${(res[kind].mix.split21 * 100).toFixed(0)}%`);
}
fs.mkdirSync("volley2", { recursive: true });
fs.writeFileSync(`volley2/${f.replace(".xml", "")}_${M}_${mods.join("+") || "none"}.json`, JSON.stringify(res, null, 1));
pob.close(); process.exit(0);
