// Pack-clear bench for leveling: each candidate skill gets its own 4-link (skill + greedy 3 supports) on a stage build,
// scored by the time to kill a pack of 8 MAGIC monsters standing within 3 m (magic life = white x (1 + 50..75%), poedb).
//   node clear_bench.mjs <stage.xml> <area> <class> <act> <out.json> "Skill A" "Skill B" ...
// Targets per use come from PoB's own mechanics where it models them, and from an explicit assumption where it does not:
//   chains (ChainMax): 1 + chains;  projectiles: count (+pierce), x(1+chains); Spark x0.5 (random paths);
//   area: 8 * min(1, r^2 / 3^2), cones (Lightning Tendrils) x0.5;  Storm Brand: 3 beams per activation (skill data, PoB ignores);
//   Crackling Lance (plain): 4 (main beam + branches; PoB does not model branches);  Barrage: projectiles fly one after another
//   along the same line -> min(count, 2) targets;  totems: uses x ActiveTotemLimit.
// Pack time T = hitsToKill * ceil(8 / targets) / usesPerSecond (+ one cast for brands). Mana: mana per pack <= (unreserved + 2 mana
// flasks) / 4, i.e. at least four packs per refill. Supports: Spell Cascade and conditional ones are excluded (overlap modelling).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { connect } from "../lib/pobmcp.mjs";
import { gemLevel } from "../leveling/stage.mjs";
import { whiteLife } from "../leveling/meas.mjs";
import { flaskMana } from "../lib/flaskmana.mjs";
import { bn , TOOLS } from "../lib/paths.mjs";
const [f, areaS, cls, actS, outF, ...skills] = process.argv.slice(2);
const AREA = Number(areaS);
const L = Number(fs.readFileSync(f, "utf8").match(/<Build [^>]*level="(\d+)"/)[1]);
const MAGIC = [[1, 0.5], [10, 0.53], [20, 0.57], [30, 0.61], [40, 0.64], [50, 0.68], [60, 0.72], [68, 0.75], [100, 0.75]];
const mg = (() => { for (let i = 1; i < MAGIC.length; i++) if (AREA <= MAGIC[i][0]) { const [a, va] = MAGIC[i - 1], [b, vb] = MAGIC[i]; return va + (vb - va) * (AREA - a) / (b - a); } return 0.75; })();
const magicLife = whiteLife(AREA) * (1 + mg);
const CUR = ["Added Lightning Damage", "Added Cold Damage", "Added Fire Damage", "Added Chaos Damage", "Controlled Destruction", "Elemental Focus", "Concentrated Effect",
  "Increased Area of Effect", "Arcane Surge", "Faster Casting", "Faster Attacks", "Chain", "Fork", "Pierce", "Volley", "Multiple Projectiles", "Lightning Penetration",
  "Infused Channelling", "Swiftbrand", "Elemental Damage with Attacks", "Physical to Lightning", "Trinity", "Vicious Projectiles", "Increased Critical Strikes",
  "Overcharge", "Intensify", "Unleash", "Void Manipulation", "Hypothermia", "Combustion", "Barrage Support", "Cold to Fire", "Elemental Proliferation"];
const PYTHON = process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
const pool = JSON.parse(execFileSync(PYTHON, ["-c", `import json;from mkpool import pool;s,u=pool('${cls}',${actS},${L});print(json.dumps(s))`], { encoding: "utf8", env: { ...process.env, PYTHONPATH: TOOLS + "/leveling" } }).toString())
  .filter((s) => CUR.includes(s))
  .concat(L >= 38 ? ["Chain", "Increased Area of Effect", "Barrage Support"] : []).filter((x, i, a) => a.indexOf(x) === i);
const pob = await connect();
const K = ["CombinedDPS", "TotalDPS", "AverageHit", "AverageDamage", "Speed", "HitSpeed", "ChainMax", "ProjectileCount", "PierceCount", "AreaOfEffectRadiusMetres", "ManaCost", "ActiveTotemLimit", "ManaUnreserved"];
async function stats() {
  let t = ""; for (const flt of ["DPS", "Average", "Speed", "Chain", "Projectile", "Pierce", "AreaOfEffect", "Mana", "Totem"]) t += await pob.call("export_full_stats", { filter: flt });
  const v = Object.fromEntries(K.map((k) => [k, Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0)]));
  if (!(v.AverageHit > 0)) v.AverageHit = v.AverageDamage; // attacks (dual wield) report the hit in AverageDamage
  return v;
}
function score(sk, gems, v) {
  const brand = /Brand/.test(sk), proj = v.ProjectileCount > 0;
  let tg;
  if (/Storm Brand/.test(sk)) tg = 3;
  else if (sk === "Crackling Lance") tg = 4;
  else if (proj) {
    let p = v.ProjectileCount + Math.min(v.PierceCount, 3);
    if (gems.includes("Barrage Support")) p = Math.min(v.ProjectileCount, 2);
    if (sk === "Spark") p *= 0.5;
    tg = p * (1 + v.ChainMax);
  } else if (v.ChainMax > 0) tg = 1 + v.ChainMax;
  else if (v.AreaOfEffectRadiusMetres > 0) tg = 8 * Math.min(1, v.AreaOfEffectRadiusMetres ** 2 / 9) * (/Tendrils/.test(sk) ? 0.5 : 1);
  else tg = 1;
  tg = Math.max(1, Math.min(8, tg));
  const ups = (brand ? v.HitSpeed || v.Speed : v.Speed) * Math.max(1, v.ActiveTotemLimit && /Totem/.test(sk) ? v.ActiveTotemLimit : 1);
  const hk = v.AverageHit > 0 ? Math.max(1, Math.ceil(magicLife / v.AverageHit)) : Infinity;
  const uses = hk * Math.ceil(8 / tg);
  const T = uses / Math.max(ups, 1e-9) + (brand ? 0.75 : 0);
  const casts = brand ? Math.max(1, Math.ceil(T / 5)) : uses;
  const manaPack = casts * v.ManaCost;
  const ok = v.ManaCost <= v.ManaUnreserved && manaPack <= (v.ManaUnreserved + flaskMana(L)) / 4;
  return { targets: tg, usesPerSec: ups, hitsToKill: hk, T, manaPack, ok };
}
const out = [];
for (const sk of skills) {
  await pob.call("lua_load_build", { build_name: bn(f) });
  const gi = (await pob.call("get_skill_setup", { main_only: false })).split("**Group ").length;
  await pob.call("create_socket_group", { label: "Clear", slot: "Gloves", enabled: true, include_in_full_dps: false });
  const put = async (gems) => {
    const cur = (await pob.call("get_skill_setup", { main_only: false })).split(`**Group ${gi}`)[1]?.split("**Group")[0] || "";
    const n = [...cur.matchAll(/^\s+\d+\. /gm)].length;
    for (let i = n; i >= 1; i--) await pob.call("remove_gem", { group_index: gi, gem_index: i });
    for (const g of gems) await pob.call("add_gem", { group_index: gi, gem_name: g, level: gemLevel(g, L), quality: 0 });
    await pob.call("set_main_skill", { group_index: gi });
    const v = await stats();
    return { gems, v, s: score(sk, gems, v) };
  };
  let best = await put([sk]);
  if (!(best.v.AverageHit > 0)) { console.log(`${sk}: не применим (урон 0)`); continue; }
  for (let k = 0; k < 3; k++) {
    let cand = null;
    for (const sup of pool) {
      if (best.gems.includes(sup)) continue;
      const r = await put([...best.gems, sup]);
      if (!r.s.ok || !(r.v.AverageHit > 0)) continue;
      if (!cand || r.s.T < cand.s.T - 1e-9 || (Math.abs(r.s.T - cand.s.T) < 1e-9 && r.v.TotalDPS > cand.v.TotalDPS)) cand = r;
    }
    if (!cand || !(cand.s.T < best.s.T - 1e-9 || (Math.abs(cand.s.T - best.s.T) < 1e-9 && cand.v.TotalDPS > best.v.TotalDPS * 1.02))) break;
    best = cand;
  }
  const s = best.s;
  out.push({ skill: sk, gems: best.gems, ...s, hit: best.v.AverageHit, dps: best.v.TotalDPS, magicLife, manaCost: best.v.ManaCost });
  console.log(`${sk.padEnd(22)} T ${s.T.toFixed(2)} с | целей ${s.targets.toFixed(1)} | удар ${Math.round(best.v.AverageHit)} / маг. ${Math.round(magicLife)} → ${s.hitsToKill} | ${s.usesPerSec.toFixed(2)}/с | мана на пак ${Math.round(s.manaPack)}${s.ok ? "" : " (!)"} | ${best.gems.join(" + ")}`);
}
fs.mkdirSync(path.dirname(outF), { recursive: true });
fs.writeFileSync(outF, JSON.stringify(out, null, 1));
pob.close(); process.exit(0);
