// УСТАРЕЛО (аудит 2026-11-20 против PoB 2.68.1): использовать volley2.mjs. Известные расхождения этой версии:
//  - удар обычного монстра в PoB только физический (ConfigOptions.lua:2121) — стихии, хаос и сопротивления не видны;
//  - заглушка урона врага через MCP не пересчитывается при смене enemyLevel (удар уровня персонажа, а не зоны);
//  - не проверяется, что один каст вообще оплачивается (ManaCost <= ManaUnreserved; The Covenant: мана И жизнь);
//  - map_run: суффиксы "of Balance", "of Transience", "of Blinding" PoB не принимает (set_config их тихо отклонял).
// Projectile volley test: a pack of 7 monsters shoots you at the same moment (one projectile each), attack projectiles (arrows)
// and spell projectiles separately. PoB with enemyDamageType = Projectile / Spell gives: chance a projectile does not hit
// (evade / dodge), block chance, spell suppression, and how many LANDED hits of that type kill you (NumberOfDamagingHits).
// Monte Carlo: each projectile hits with p = 1 - notHit, is blocked with the block chance; a suppressed spell hit deals half;
// hit size +-20%, 5% crits x1.5. Death if the landed damage >= the pool. Scenarios: 7 normal, a rare (x1.5) with 6 normal,
// and "Splitting" (map mod: monsters fire 2 additional projectiles -> 21).
//   node volley.mjs <build.xml> <monsterLevel> [mapMods comma-separated] -> prints and writes volley/<build>_<M>_<mods>.json
import fs from "node:fs";
import { connect } from "../../lib/pobmcp.mjs";
import { bn } from "../../lib/paths.mjs";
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
for (const type of ["Projectile", "Spell"]) {
  await pob.call("set_config", { config_name: "enemyDamageType", value: type });
  let t = ""; for (const x of ["NumberOf", "Chance", "EHP", "Life"]) t += await pob.call("export_full_stats", { filter: x });
  const ndh = g(t, "NumberOfDamagingHits");
  const notHit = type === "Projectile" ? g(t, "ProjectileNotHitChance") / 100 : g(t, "SpellDodgeChance") / 100;
  const block = (type === "Projectile" ? g(t, "ProjectileBlockChance") : g(t, "SpellProjectileBlockChance") || g(t, "SpellBlockChance")) / 100;
  const supp = type === "Spell" ? Math.min(1, g(t, "SpellSuppressionChance") / 100) : 0;
  const sim = (shots, weights) => {
    let dead = 0, lost = 0; const N = 20000;
    for (let s = 0; s < N; s++) {
      let d = 0;
      for (let i = 0; i < shots; i++) {
        if (rnd() < notHit || rnd() < block) continue;
        let h = weights[i % weights.length] * (0.8 + 0.4 * rnd()) * (rnd() < 0.05 ? 1.5 : 1) / 1.025;
        if (rnd() < supp) h *= 0.5;
        d += h;
      }
      d /= Math.max(ndh, 0.01); lost += Math.min(d, 1); if (d >= 1) dead++;
    }
    return { pDeath: dead / N, lost: lost / N };
  };
  const out = {
    ndh, notHit, block, supp, life: g(t, "LifeUnreserved") || g(t, "Life"),
    pack7: sim(7, [1]), rare: sim(7, [1.5, 1, 1, 1, 1, 1, 1]), split21: sim(21, [1]),
  };
  res[type] = out;
  const fmt = (x) => `смерть ${(x.pDeath * 100).toFixed(1)}%, снимает ${(x.lost * 100).toFixed(0)}% запаса`;
  console.log(`${f} M${M} ${mods.join("+") || "без модов"} | ${type === "Projectile" ? "стрелы" : "заклинания"}: до смерти ${ndh.toFixed(1)} попаданий, не попадает ${(notHit * 100).toFixed(0)}%, блок ${(block * 100).toFixed(0)}%${type === "Spell" ? ", подавление " + (supp * 100).toFixed(0) + "%" : ""} | 7 снарядов: ${fmt(out.pack7)} | редкий+6: ${fmt(out.rare)} | Splitting (21): ${fmt(out.split21)}`);
}
fs.mkdirSync("volley", { recursive: true });
fs.writeFileSync(`volley/${f.replace(".xml", "")}_${M}_${mods.join("+") || "none"}.json`, JSON.stringify(res, null, 1));
pob.close(); process.exit(0);
