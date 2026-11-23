// Candidate clear skills on a FINAL build (map monsters, not boss): a new group in a given slot, skill alone, raw PoB outputs.
//   SLOT=Helmet node final_probe.mjs <final.xml> "Skill" ...
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const [f, ...skills] = process.argv.slice(2);
const pob = await connect();
const K = ["TotalDPS", "AverageHit", "AverageDamage", "Speed", "HitSpeed", "ChainMax", "ProjectileCount", "PierceCount", "AreaOfEffectRadiusMetres", "ManaCost", "LifeCost", "ManaUnreserved", "ManaRegenRecovery", "ManaLeechGainRate", "Duration"];
for (const sk of skills) {
  await pob.call("lua_load_build", { build_name: bn(f) });
  for (const [k, v] of [["enemyIsBoss", "None"], ["enemyLevel", 83]]) await pob.call("set_config", { config_name: k, value: v });
  const gi = (await pob.call("get_skill_setup", { main_only: false })).split("**Group ").length;
  await pob.call("create_socket_group", { label: "Clear", slot: process.env.SLOT || "Helmet", enabled: true, include_in_full_dps: false });
  const r = await pob.call("add_gem", { group_index: gi, gem_name: sk, level: 20, quality: 0 });
  if (/error|not found/i.test(r)) { console.log(sk, "ERR", r.slice(0, 90)); continue; }
  await pob.call("set_main_skill", { group_index: gi });
  let t = ""; for (const x of ["DPS", "Average", "Speed", "Chain", "Projectile", "Pierce", "AreaOfEffect", "Mana", "Cost", "Duration"]) t += await pob.call("export_full_stats", { filter: x });
  const v = Object.fromEntries(K.map((k) => [k, Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? NaN)]));
  if (!(v.AverageHit > 0)) v.AverageHit = v.AverageDamage;
  console.log(sk.padEnd(34), Object.entries(v).filter(([k, x]) => !isNaN(x) && k !== "AverageDamage").map(([k, x]) => `${k}=${Math.round(x * 100) / 100}`).join(" "));
}
pob.close(); process.exit(0);
