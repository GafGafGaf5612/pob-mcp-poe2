// УСТАРЕЛО (аудит 2026-11-20 против PoB 2.68.1): использовать reflect2.mjs. Известные расхождения этой версии:
//  - удар обычного монстра в PoB только физический (ConfigOptions.lua:2121) — стихии, хаос и сопротивления не видны;
//  - заглушка урона врага через MCP не пересчитывается при смене enemyLevel (удар уровня персонажа, а не зоны);
//  - не проверяется, что один каст вообще оплачивается (ManaCost <= ManaUnreserved; The Covenant: мана И жизнь);
//  - map_run: суффиксы "of Balance", "of Transience", "of Blinding" PoB не принимает (set_config их тихо отклонял).
// Reflect check for attacks (PoB does not export per-type hit averages for attacks): damage share by type from the DPS drop when the
// enemy gets 75% resistance to that element (or 40% physical reduction via "Armoured"), times the average hit, x18% reflect,
// against the maximum hit you survive of that type.   node reflect_probe.mjs <build.xml> <groupIndex,...>
import { connect } from "../../lib/pobmcp.mjs";
import { bn } from "../../lib/paths.mjs";
const [f, gs] = process.argv.slice(2);
const pob = await connect();
const g = (t, k) => Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
await pob.call("lua_load_build", { build_name: bn(f) });
for (const [k, v] of [["enemyIsBoss", "None"], ["enemyLevel", 83]]) await pob.call("set_config", { config_name: k, value: v });
const mx = await pob.call("export_full_stats", { filter: "MaximumHitTaken" });
for (const gi of gs.split(",").map(Number)) {
  await pob.call("set_main_skill", { group_index: gi });
  const base = await pob.call("export_full_stats", { filter: "Average" }) + await pob.call("export_full_stats", { filter: "TotalDPS" });
  const D0 = g(base, "TotalDPS"), hit = g(base, "AverageHit") || g(base, "AverageDamage");
  const share = {};
  for (const el of ["Lightning", "Cold", "Fire"]) {
    await pob.call("set_config", { config_name: `enemy${el}Resist`, value: 75 });
    const D = g(await pob.call("export_full_stats", { filter: "TotalDPS" }), "TotalDPS");
    share[el] = Math.max(0, (D0 - D) / (D0 * 0.75));
    await pob.call("set_config", { config_name: `enemy${el}Resist`, value: 0 });
  }
  await pob.call("set_config", { config_name: "MapPrefix1", value: "Armoured" }); await pob.call("set_config", { config_name: "multiplierMapModTier", value: "HIGH" });
  const Dp = g(await pob.call("export_full_stats", { filter: "TotalDPS" }), "TotalDPS");
  share.Physical = Math.max(0, (D0 - Dp) / (D0 * 0.4));
  await pob.call("set_config", { config_name: "MapPrefix1", value: "NONE" });
  const ele = ["Lightning", "Cold", "Fire"].map((el) => [el, 0.18 * hit * share[el] / g(mx, el + "MaximumHitTaken")]);
  const phys = 0.18 * hit * share.Physical / g(mx, "PhysicalMaximumHitTaken");
  console.log(`${f} группа ${gi}: удар ${Math.round(hit)}, доли ${Object.entries(share).map(([k, v]) => k + " " + (v * 100).toFixed(0) + "%").join(", ")}`);
  console.log(`   Mirrored 18%: ${ele.map(([el, r]) => el + " x" + r.toFixed(2)).join(", ")} | Punishing 18%: x${phys.toFixed(2)}  (x>=1 — смерть от своего удара)`);
}
pob.close(); process.exit(0);
