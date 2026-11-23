// Honest shock from lua_get_ailments ("Would inflict on the configured enemy: N%") written into the config.
//   node mk_shock.mjs <in.xml> <out.xml>
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const [inF, outF] = process.argv.slice(2);
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(inF) });
await pob.call("set_config", { config_name: "conditionEnemyShocked", value: false });
const a = await pob.call("lua_get_ailments", {});
const m = a.split("**Shock**")[1]?.match(/Would inflict on the configured enemy: (\d+)%/);
const v = m ? Number(m[1]) : 0;
if (v > 0) { await pob.call("set_config", { config_name: "conditionEnemyShocked", value: true }); await pob.call("set_config", { config_name: "conditionShockEffect", value: v }); }
console.log(`shock set to ${v}%`);
console.log(await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true }));
pob.close(); process.exit(0);
