// Screen clear for FINAL builds: time to kill 24 magic map monsters spread evenly around you within the screen (radius 7 m),
// for the main skill and for an extra clear link in the free sockets, supports chosen greedily for that time.
//   SLOT="Weapon 2" LINKS=3 node final_clear.mjs <final.xml> <out.json> "Skill" ...
// PoB (map monsters level 83, not boss): hit, uses per second, projectiles, chains, area radius, mana cost, regen and leech.
// Monster: white life L83 15149 (poedb) x1.75 magic x1.5 map "more life" mods = 39.8k.
// Coverage per use (geometry PoB does not model — explicit assumptions, density 24 / (pi 7^2) = 0.156 per m^2):
//   360 projectiles (Spark of the Nova): 0.6 x projectiles (random paths);  Spark: same but a 120 degree fan -> also x1/3 of alive;
//   chains (Arc, Kinetic Fusillade): projectiles x (1 + chains);  Kinetic Rain (of Impact): projectiles land on enemies inside a 9 m area
//   in front -> min(projectiles, 0.7 alive);  nova around you (Shock Nova, Ice Nova): area share r^2/7^2 per position, +0.6 s to move;
//   targeted area (Lightning Conduit of the Heavens, Kinetic Blast clusters, Fusillade of Detonation): density x pi r^2 at the target;
//   front semicircle (Lightning Tendrils): half the area share; line (beams, Kinetic Bolt + Barrage): density x 1.5 m x 7 m, x2 per extra projectile line.
// Mana: the link must be paid by regen + leech while used non-stop, or by the free pool for 8 s of non-stop use.
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const [f, outF, ...skills] = process.argv.slice(2);
const SLOT = process.env.SLOT || "Helmet", LINKS = Number(process.env.LINKS || 4), MAIN = process.env.MAIN === "1";
const N = 24, R = 7, DENS = N / (Math.PI * R * R), LIFE = 15149 * 1.75 * 1.5;
const POOL = ["Faster Casting", "Faster Attacks", "Controlled Destruction", "Concentrated Effect", "Increased Area of Effect", "Added Lightning Damage",
  "Elemental Focus", "Lightning Penetration", "Chain", "Fork", "Pierce", "Greater Multiple Projectiles", "Volley", "Spell Echo", "Arcane Surge", "Inspiration",
  "Intensify", "Added Cold Damage", "Added Chaos Damage", "Elemental Damage with Attacks", "Increased Critical Strikes", "Increased Critical Damage", "Vicious Projectiles"];
const pob = await connect();
const K = ["TotalDPS", "AverageHit", "AverageDamage", "Speed", "HitSpeed", "ChainMax", "ProjectileCount", "PierceCount", "AreaOfEffectRadiusMetres", "ManaCost", "ManaUnreserved", "ManaRegenRecovery", "ManaLeechGainRate", "ManaPerSecondCost", "LifePerSecondCost", "LifeRegenRecovery", "LifeLeechGainRate"];
async function stats() {
  let t = ""; for (const x of ["DPS", "Average", "Speed", "Chain", "Projectile", "Pierce", "AreaOfEffect", "Mana", "Life"]) t += await pob.call("export_full_stats", { filter: x });
  const v = Object.fromEntries(K.map((k) => [k, Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0)]));
  if (!(v.AverageHit > 0)) v.AverageHit = v.AverageDamage;
  return v;
}
function screen(sk, gems, v) {
  const hk = Math.max(1, Math.ceil(LIFE / Math.max(v.AverageHit, 1)));
  const proj = Math.max(1, v.ProjectileCount), ch = v.ChainMax, r = v.AreaOfEffectRadiusMetres;
  let alive = N, uses = 0, extra = 0, guard = 0;
  const per = () => {
    if (sk === "Spark of the Nova") return 0.6 * proj * (1 + ch);
    if (/^Spark/.test(sk)) return Math.min(0.6 * proj * (1 + ch), alive / 3 + 1);
    if (/^Kinetic Rain/.test(sk)) return Math.min(proj, 0.7 * alive);
    if (/^Arc|^Kinetic Fusillade$/.test(sk)) return proj * (1 + ch);
    if (/Lightning Conduit|Kinetic Blast|Detonation|Galvanic/.test(sk)) return Math.max(1, DENS * Math.PI * r * r) * (/Kinetic Blast/.test(sk) ? 1 : 1);
    if (/Lightning Tendrils/.test(sk)) return Math.max(1, N * Math.min(1, r * r / (R * R)) / 2);
    if (/Nova|Divine Ire|Vortex/.test(sk)) { extra += 0.6; return Math.max(1, N * Math.min(1, r * r / (R * R)) * (/Procession/.test(sk) ? 2 : 1)); }
    // lines: beams and plain projectiles
    const lines = gems.includes("Barrage Support") ? 1 : proj;
    return Math.max(1, DENS * 1.5 * R) * lines * (1 + ch + Math.min(v.PierceCount, 3) * 0.5);
  };
  while (alive > 0.01 && guard++ < 2000) { const k = Math.min(alive, per()); alive -= k; uses += hk; }
  const rate = /Brand/.test(sk) ? v.HitSpeed : v.Speed;
  return { T: uses / Math.max(rate, 1e-6) + extra, hk, uses, rate };
}
function payable(v) {
  const mOk = v.ManaPerSecondCost <= v.ManaRegenRecovery + v.ManaLeechGainRate || v.ManaUnreserved >= 8 * (v.ManaPerSecondCost - v.ManaRegenRecovery - v.ManaLeechGainRate);
  const lOk = v.LifePerSecondCost <= v.LifeRegenRecovery + v.LifeLeechGainRate + 1;
  return mOk && lOk && v.ManaCost <= v.ManaUnreserved;
}
const out = [];
for (const sk of skills) {
  await pob.call("lua_load_build", { build_name: bn(f) });
  for (const [k, val] of [["enemyIsBoss", "None"], ["enemyLevel", 83]]) await pob.call("set_config", { config_name: k, value: val });
  let gi = 1, put;
  if (MAIN) {
    put = async () => { await pob.call("set_main_skill", { group_index: "main" }); const v = await stats(); return { gems: ["(основная связка)"], v, s: screen(sk, ["Barrage Support"], v) }; };
    const r = await put(); out.push({ skill: sk + " (основной)", ...r.s, gems: r.gems, hit: r.v.AverageHit, ok: payable(r.v) });
    console.log(`${(sk + " (основной)").padEnd(34)} экран ${r.s.T.toFixed(2)} с | удар ${Math.round(r.v.AverageHit)} / ${Math.round(LIFE)} → ${r.s.hk} | ${r.s.rate.toFixed(2)}/с`);
    continue;
  }
  gi = (await pob.call("get_skill_setup", { main_only: false })).split("**Group ").length;
  await pob.call("create_socket_group", { label: "Clear", slot: SLOT, enabled: true, include_in_full_dps: false });
  put = async (gems) => {
    const cur = (await pob.call("get_skill_setup", { main_only: false })).split(`**Group ${gi}`)[1]?.split("**Group")[0] || "";
    for (let i = [...cur.matchAll(/^\s+\d+\. /gm)].length; i >= 1; i--) await pob.call("remove_gem", { group_index: gi, gem_index: i });
    for (const gm of gems) await pob.call("add_gem", { group_index: gi, gem_name: gm, level: 20, quality: 0 });
    await pob.call("set_main_skill", { group_index: gi });
    const v = await stats();
    return { gems, v, s: screen(sk, gems, v), ok: payable(v) };
  };
  let best = await put([sk]);
  for (let k = 1; k < LINKS; k++) {
    let cand = null;
    for (const sup of POOL) {
      if (best.gems.includes(sup)) continue;
      const r = await put([...best.gems, sup]);
      if (!r.ok || !(r.v.AverageHit > 0)) continue;
      if (!cand || r.s.T < cand.s.T - 1e-9 || (Math.abs(r.s.T - cand.s.T) < 1e-9 && r.v.TotalDPS > cand.v.TotalDPS)) cand = r;
    }
    if (!cand || !(cand.s.T < best.s.T - 1e-9 || (Math.abs(cand.s.T - best.s.T) < 1e-9 && cand.v.TotalDPS > best.v.TotalDPS * 1.02))) break;
    best = cand;
  }
  out.push({ skill: sk, gems: best.gems, ...best.s, hit: best.v.AverageHit, ok: best.ok, mana: [best.v.ManaPerSecondCost, best.v.ManaRegenRecovery + best.v.ManaLeechGainRate, best.v.ManaUnreserved] });
  console.log(`${sk.padEnd(34)} экран ${best.s.T.toFixed(2)} с | удар ${Math.round(best.v.AverageHit)} / ${Math.round(LIFE)} → ${best.s.hk} | ${best.s.rate.toFixed(2)}/с | мана ${Math.round(best.v.ManaPerSecondCost)}/с из ${Math.round(best.v.ManaRegenRecovery + best.v.ManaLeechGainRate)}/с, свободно ${Math.round(best.v.ManaUnreserved)}${best.ok ? "" : " (!)"} | ${best.gems.join(" + ")}`);
}
fs.writeFileSync(outF, JSON.stringify(out, null, 1));
pob.close(); process.exit(0);
