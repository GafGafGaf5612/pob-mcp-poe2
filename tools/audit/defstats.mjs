// Key offence/defence numbers for the report.  node defstats.mjs <build.xml> ...
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
const keys = ["CombinedDPS", "TotalDPS", "TotalEHP", "Life", "LifeUnreserved", "Evasion", "MeleeEvadeChance", "ProjectileEvadeChance", "SpellSuppressionChance", "ChaosResist", "Speed", "CritChance", "CritMultiplier", "PowerChargesMax", "FrenzyChargesMax", "Dex", "Int", "Str"];
for (const b of process.argv.slice(2)) {
  await pob.call("lua_load_build", { build_name: bn(b) });
  const out = [];
  for (const k of keys) { const f = await pob.call("export_full_stats", { filter: k }); const m = f.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)); out.push(`${k}=${m ? Math.round(Number(m[1]) * 100) / 100 : "?"}`); }
  console.log(b, out.join(" "));
}
pob.close(); process.exit(0);
