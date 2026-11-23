// Reflect v2 (Punishing = physical, Mirrored = elemental, 18% at T16): your damage share by type (enemy-resistance probe, works for
// attacks and spells, as reflect_probe.mjs), prevention summed from masteries and the pantheon (PoB does not parse "Prevent +X% of
// Reflected Damage"), then (1) one reflected hit vs your max hit taken of that type, (2) reflected damage per second after your
// resistances vs life recovery (regen + leech).   PANTHEON=TheBrineKing,Yugul node reflect2.mjs <build.xml> <groupIndex,...>
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { immunities } from "../lib/ail_lib.mjs";
import { bn } from "../lib/paths.mjs";
const [f, gs] = process.argv.slice(2);
const [pMaj = "None", pMin = "None"] = (process.env.PANTHEON || "None,None").split(",");
const im = immunities(fs.readFileSync(f, "utf8"), { pantheon: { major: pMaj, minor: pMin } });
const pob = await connect();
const g = (t, k) => Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
await pob.call("lua_load_build", { build_name: bn(f) });
for (const [k, v] of [["enemyIsBoss", "None"], ["enemyLevel", 83]]) await pob.call("set_config", { config_name: k, value: v });
let mx = ""; for (const x of ["MaximumHitTaken", "BaseTakenHitMult", "LifeRegenRecovery"]) mx += await pob.call("export_full_stats", { filter: x });
console.log(`${f} (${pMin}): предотвращено физ. ${Math.round(im.reflect.Physical * 100)}%, стихий ${Math.round(im.reflect.Elemental * 100)}%`);
for (const gi of gs.split(",").map(Number)) {
  await pob.call("set_main_skill", { group_index: gi });
  let base = ""; for (const x of ["Average", "TotalDPS", "Leech"]) base += await pob.call("export_full_stats", { filter: x });
  const D0 = g(base, "TotalDPS"), hit = g(base, "AverageHit") || g(base, "AverageDamage"), rec = g(mx, "LifeRegenRecovery") + g(base, "LifeLeechGainRate");
  const share = {};
  let hb = ""; for (const t of ["Physical", "Lightning", "Cold", "Fire", "Chaos"]) hb += await pob.call("export_full_stats", { filter: t + "HitAverage" });
  const spellShares = ["Physical", "Lightning", "Cold", "Fire"].map((t) => [t, g(hb, t + "HitAverage")]);
  const sumT = spellShares.reduce((a, [, v]) => a + v, 0) + g(hb, "ChaosHitAverage");
  if (sumT > 0) { for (const [t, v] of spellShares) share[t] = v / sumT; } // spells export per-type hits (Doryani's breaks the probe)
  else for (const el of ["Lightning", "Cold", "Fire"]) {
    await pob.call("set_config", { config_name: `enemy${el}Resist`, value: 75 });
    share[el] = Math.max(0, (D0 - g(await pob.call("export_full_stats", { filter: "TotalDPS" }), "TotalDPS")) / (D0 * 0.75));
    await pob.call("set_config", { config_name: `enemy${el}Resist`, value: 0 });
  }
  if (!(sumT > 0)) {
    await pob.call("set_config", { config_name: "MapPrefix1", value: "Armoured" }); await pob.call("set_config", { config_name: "multiplierMapModTier", value: "HIGH" });
    share.Physical = Math.max(0, (D0 - g(await pob.call("export_full_stats", { filter: "TotalDPS" }), "TotalDPS")) / (D0 * 0.4));
    await pob.call("set_config", { config_name: "MapPrefix1", value: "NONE" });
  }
  const row = (types, key) => {
    const p = 1 - im.reflect[key];
    const one = Math.max(...types.map((t) => 0.18 * hit * share[t] * p / Math.max(g(mx, t + "MaximumHitTaken"), 1)));
    const ps = types.reduce((a, t) => a + 0.18 * D0 * share[t] * p * g(mx, t + "BaseTakenHitMult"), 0);
    return `один удар ×${one.toFixed(2)} от макс. удара, в секунду ${Math.round(ps)} против восстановления ${Math.round(rec)}${ps > rec ? ` → смерть за ~${(Math.max(g(mx, "LifeUnreserved"), 1) / (ps - rec)).toFixed(1)} с непрерывной атаки` : " → держится"}`;
  };
  console.log(`  группа ${gi}: удар ${Math.round(hit)}, DPS ${Math.round(D0)}, доли ${Object.entries(share).map(([k, v]) => k + " " + (v * 100).toFixed(0) + "%").join(", ")}`);
  console.log(`    Mirrored 18%: ${row(["Lightning", "Cold", "Fire"], "Elemental")}\n    Punishing 18%: ${row(["Physical"], "Physical")}`);
}
pob.close(); process.exit(0);
