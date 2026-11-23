// Measure a leveling stage: damage, hit, speed, defence, resource sustain, attribute deficit, time to kill campaign monsters.
//   node meas.mjs <build.xml> [areaLevel]      (exported: measure(pob, area) on the loaded build)
// Monster life: poedb.tw/us/Monster_level (base life of a normal monster; rare = +33%..+100% by level, before rare mods).
import { pathToFileURL } from "node:url";
import { connect } from "../lib/pobmcp.mjs";
import { flaskMana } from "../lib/flaskmana.mjs";
import { bn } from "../lib/paths.mjs";
const LIFE = [[1, 15], [10, 55], [20, 152], [30, 359], [40, 783], [50, 1629], [60, 3279], [68, 5642], [70, 6449], [83, 15149]];
const RARE = [[1, 0.33], [10, 0.42], [20, 0.52], [30, 0.62], [40, 0.72], [50, 0.82], [60, 0.92], [68, 1.0], [83, 1.0]];
function interp(T, L, geo) {
  for (let i = 1; i < T.length; i++) if (L <= T[i][0]) {
    const [a, va] = T[i - 1], [b, vb] = T[i], t = (L - a) / (b - a);
    return geo ? va * Math.pow(vb / va, t) : va + (vb - va) * t;
  }
  return T[T.length - 1][1];
}
export const whiteLife = (L) => interp(LIFE, L, true);
export const rareLife = (L) => whiteLife(L) * (1 + interp(RARE, L, false));
export async function measure(pob, area, L = area) {
  const keys = ["CombinedDPS", "TotalDPS", "AverageHit", "AverageDamage", "Speed", "HitChance", "CritChance", "Life", "LifeUnreserved", "TotalEHP",
    "FireResist", "ColdResist", "LightningResist", "ChaosResist", "ManaPerSecondCost", "ManaRegenRecovery", "ManaLeechGainRate", "ManaUnreserved",
    "ManaCost", "ManaCostPayablePool", "LifePerSecondCost", "LifeRegenRecovery", "LifeLeechGainRate", "Evasion", "Armour", "EnergyShield", "MovementSpeedMod", "EffectiveMovementSpeedMod", "ProjectileCount"];
  const v = {};
  for (const f of ["DPS", "Average", "Speed", "Chance", "Life", "EHP", "Resist", "Mana", "Evasion", "Armour", "EnergyShield", "MovementSpeed", "Projectile"]) {
    const t = await pob.call("export_full_stats", { filter: f });
    for (const k of keys) { const m = t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)); if (m && v[k] == null) v[k] = Number(m[1]); }
  }
  const sim = await pob.call("lua_simulate", { addNodes: [] });
  const need = {};
  for (const m of sim.matchAll(/(Strength|Dexterity|Intelligence): needs (\d+), has (-?\d+)/g)) need[m[1]] = Math.max(need[m[1]] ?? 0, Number(m[2]) - Number(m[3]));
  const mc = v.ManaPerSecondCost || 0, lc = v.LifePerSecondCost || 0;
  const sus = Math.min(1, mc > 0 ? ((v.ManaRegenRecovery || 0) + (v.ManaLeechGainRate || 0)) / mc : 1, lc > 0 ? ((v.LifeRegenRecovery || 0) + (v.LifeLeechGainRate || 0)) / lc : 1);
  const oom = mc > 0 && sus < 1 ? ((v.ManaUnreserved || 0) + flaskMana(L)) / (mc - (v.ManaRegenRecovery || 0) - (v.ManaLeechGainRate || 0)) : Infinity;
  const hit = v.AverageDamage || v.AverageHit || 0;
  const wl = whiteLife(area), rl = rareLife(area);
  return { ...v, need, sus, oom, hit, white: Math.round(wl), rare: Math.round(rl), hitsWhite: hit ? wl / hit : Infinity,
    ttkRare: v.CombinedDPS ? (rl * 1.5) / v.CombinedDPS : Infinity };
}
export function fmt(m) {
  const k = (x) => (x >= 1e6 ? (x / 1e6).toFixed(2) + "M" : x >= 1e3 ? (x / 1e3).toFixed(1) + "k" : Math.round(x));
  return `DPS ${k(m.CombinedDPS)} (Total ${k(m.TotalDPS)}) hit ${k(m.hit)} x${(m.Speed || 0).toFixed(2)}/s acc ${Math.round(m.HitChance ?? 100)}% | white ${m.white} -> ${m.hitsWhite.toFixed(2)} hits, rare(x1.5 mods) ${m.ttkRare.toFixed(2)}s | life ${m.LifeUnreserved ?? m.Life} EHP ${k(m.TotalEHP)} res ${m.FireResist}/${m.ColdResist}/${m.LightningResist}/${m.ChaosResist} | sustain ${(m.sus * 100).toFixed(0)}% fight ${m.oom === Infinity ? "inf" : Math.round(m.oom) + "s"} manaFree ${m.ManaUnreserved} cost ${m.ManaCost} | need ${JSON.stringify(m.need)}`;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pob = await connect();
  await pob.call("lua_load_build", { build_name: bn(process.argv[2]) });
  const area = Number(process.argv[3] || 70);
  const L = Number((await import("node:fs")).readFileSync((process.argv[2]), "utf8").match(/<Build [^>]*level="(\d+)"/)[1]);
  const m = await measure(pob, area, L);
  console.log(fmt(m));
  pob.close(); process.exit(0);
}
