// 360 / 130-degree screen-clear check: each candidate gets its own link (skill + greedy supports chosen for the GEOMETRIC screen-clear
// time of geo_clear.mjs), measured in PoB on the build; reports arc, reach, pass (arc >= 130 and reach >= 6.5 m) and the time.
//   node clear360.mjs <build.xml> <stage|final> <monsterLevel> <slot> <links> <out.json> "Skill" ...
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { gemLevel } from "../leveling/stage.mjs";
import { screenTime, passes } from "../lib/geo_clear.mjs";
import { flaskMana } from "../lib/flaskmana.mjs";
import { bn, data } from "../lib/paths.mjs";
const [f, mode, Ms, slot, linksS, outF, ...skills] = process.argv.slice(2);
const M = Number(Ms), LINKS = Number(linksS);
const L = Number(fs.readFileSync(f, "utf8").match(/<Build [^>]*level="(\d+)"/)[1]);
const GL = JSON.parse(fs.readFileSync(data("gemlevels.json"), "utf8"));
const req = (n) => (GL[n] || GL[n + " Support"] || { 1: 1 })[1] ?? 1;
const ip = (T, x, geo) => { for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [a, va] = T[i - 1], [b, vb] = T[i], t = (x - a) / (b - a); return geo ? va * Math.pow(vb / va, t) : va + (vb - va) * t; } return T[T.length - 1][1]; };
const LIFE = [[1, 15], [10, 55], [20, 152], [30, 359], [40, 783], [50, 1629], [60, 3279], [68, 5642], [70, 6449], [83, 15149]];
const MAG = [[1, 0.5], [10, 0.53], [20, 0.57], [30, 0.61], [40, 0.64], [50, 0.68], [60, 0.72], [68, 0.75], [100, 0.75]];
const life = ip(LIFE, M, true) * (1 + ip(MAG, M)) * (mode === "final" ? 1.5 : 1);
const SPELL = ["Added Lightning Damage", "Added Cold Damage", "Controlled Destruction", "Elemental Focus", "Concentrated Effect", "Increased Area of Effect", "Arcane Surge", "Faster Casting",
  "Spell Echo", "Lightning Penetration", "Inspiration", "Intensify", "Infused Channelling", "Greater Multiple Projectiles", "Chain", "Fork", "Pierce", "Multiple Projectiles"];
const ATTACK = ["Added Cold Damage", "Added Fire Damage", "Added Chaos Damage", "Faster Attacks", "Elemental Damage with Attacks", "Greater Multiple Projectiles", "Volley", "Chain", "Fork",
  "Pierce", "Multiple Projectiles", "Concentrated Effect", "Increased Area of Effect", "Vicious Projectiles", "Increased Critical Strikes"];
const lvl = (n) => (mode === "final" ? 20 : gemLevel(n, L));
const pob = await connect();
const g = (t, k) => Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
const out = [];
for (const sk of skills) {
  if (req(sk) > L) continue;
  await pob.call("lua_load_build", { build_name: bn(f) });
  for (const [k, v] of [["enemyIsBoss", "None"], ["enemyLevel", M]]) await pob.call("set_config", { config_name: k, value: v });
  const gi = (await pob.call("get_skill_setup", { main_only: false })).split("**Group ").length;
  await pob.call("create_socket_group", { label: "Clear360", slot, enabled: true, include_in_full_dps: false });
  const put = async (gems) => {
    const cur = (await pob.call("get_skill_setup", { main_only: false })).split(`**Group ${gi}`)[1]?.split("**Group")[0] || "";
    for (let i = [...cur.matchAll(/^\s+\d+\. /gm)].length; i >= 1; i--) await pob.call("remove_gem", { group_index: gi, gem_index: i });
    for (const gm of gems) await pob.call("add_gem", { group_index: gi, gem_name: gm, level: lvl(gm), quality: 0 });
    await pob.call("set_main_skill", { group_index: gi });
    let t = ""; for (const x of ["Average", "Speed", "Chain", "Projectile", "Pierce", "AreaOfEffect", "Mana"]) t += await pob.call("export_full_stats", { filter: x });
    const e = { hit: g(t, "AverageHit") || g(t, "AverageDamage"), rate: g(t, "HitSpeed") || g(t, "Speed"), proj: g(t, "ProjectileCount"), chain: g(t, "ChainMax"), pierce: g(t, "PierceCount"), radius: g(t, "AreaOfEffectRadiusMetres") };
    const mc = g(t, "ManaPerSecondCost"), reg = g(t, "ManaRegenRecovery") + g(t, "ManaLeechGainRate"), free = g(t, "ManaUnreserved");
    const ok = g(t, "ManaCost") <= free && (mc <= reg + 1 || (free + (mode === "final" ? 0 : flaskMana(L))) / Math.max(mc - reg, 0.01) >= (mode === "final" ? 8 : 20));
    const s = e.hit > 0 ? screenTime(sk, gems, e, life) : { T: Infinity, shape: {} };
    return { gems, e, ok, ...s, mana: [Math.round(mc), Math.round(reg), Math.round(free)] };
  };
  let best = await put([sk]);
  if (!(best.e.hit > 0)) { console.log(sk, "урон 0"); continue; }
  const pool = (best.e.proj > 0 || /Kinetic/.test(sk) ? (/Kinetic/.test(sk) ? ATTACK : SPELL) : SPELL).filter((s) => req(s) <= L);
  for (let k = 1; k < LINKS; k++) {
    let cand = null;
    for (const sup of pool) {
      if (best.gems.includes(sup)) continue;
      const r = await put([...best.gems, sup]);
      if (!r.ok || !(r.e.hit > 0)) continue;
      if (!cand || r.T < cand.T) cand = r;
    }
    if (!cand || cand.T >= best.T * 0.98) break;
    best = cand;
  }
  const row = { skill: sk, gems: best.gems, T: best.T, arc: best.shape.arc, reach: best.shape.reach, coverage: best.shape.coverage || "continuous", pass: passes(best.shape), hit: best.e.hit, life, rate: best.e.rate, ok: best.ok, mana: best.mana };
  out.push(row);
  console.log(`${sk.padEnd(34)} экран ${best.T.toFixed(2)} с | дуга ${best.shape.arc}° дальность ${(+best.shape.reach).toFixed(1)} м ${row.pass ? "ДА" : "нет"}${best.shape.coverage === "discrete" ? " (снаряды: покрытие дискретное, разрывы)" : ""} | удар ${Math.round(best.e.hit)} / ${Math.round(life)} | ${best.e.rate.toFixed(2)}/с | мана ${best.mana.join("/")}${best.ok ? "" : " (!)"} | ${best.gems.join(" + ")}`);
}
fs.writeFileSync(outF, JSON.stringify(out, null, 1));
pob.close(); process.exit(0);
