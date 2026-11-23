// Raw PoB outputs relevant to ailments on you and reflect: node ail_probe.mjs <build.xml> <M> [filters...]
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const [f, Ms, ...flt] = process.argv.slice(2);
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(f) });
for (const [k, v] of [["enemyIsBoss", "None"], ["enemyLevel", Number(Ms)]]) await pob.call("set_config", { config_name: k, value: v });
for (const x of flt.length ? flt : ["Avoid", "Self", "Reflect", "Immun", "TakenDot", "TakenHit", "Resist", "Life"]) {
  const t = await pob.call("export_full_stats", { filter: x });
  console.log(`== ${x}\n` + t.split("\n").filter((l) => /":/.test(l)).join("\n").slice(0, 3000));
}
pob.close(); process.exit(0);
