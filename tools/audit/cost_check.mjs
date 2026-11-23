// Can the main skill be used non-stop? Compare its cost per second with the matching recovery (PoB outputs).
//   node cost_check.mjs <folder/build.xml> ...
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
for (const b of process.argv.slice(2).map((x) => bn(x))) {
  await pob.call("lua_load_build", { build_name: b });
  const keys = ["ManaCost", "LifeCost", "ManaPerSecondCost", "LifePerSecondCost", "ManaHasCost", "LifeHasCost", "Speed", "ManaRegenRecovery", "ManaLeechGainRate", "ManaOnHitRate", "LifeRegenRecovery", "LifeLeechGainRate", "Mana", "ManaUnreserved", "NetManaRegen", "NetLifeRegen"];
  const s = {};
  for (const k of ["Cost", "ManaRegen", "ManaLeech", "ManaOnHit", "Speed", "ManaUnreserved", "NetManaRegen", "NetLifeRegen", "LifeRegenRecovery", "LifeLeechGainRate"]) {
    const t = await pob.call("export_full_stats", { filter: k });
    for (const m of t.matchAll(/"(\w+)": ([-0-9.e+]+|true|false)/g)) if (keys.includes(m[1])) s[m[1]] = m[2];
  }
  console.log(b.split("/").pop(), JSON.stringify(s));
}
pob.close(); process.exit(0);
