// What a typical roll of each affix is worth to this build (PoB lua_stat_weights), plus ailments check.
//   node weights.mjs <build.xml> [slot]
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(process.argv[2]) });
console.log((await pob.call("lua_stat_weights", { focus: "both", ...(process.argv[3] ? { slot: process.argv[3] } : {}) })).slice(0, 4500));
console.log((await pob.call("lua_get_ailments", {})).slice(0, 1800));
pob.close(); process.exit(0);
