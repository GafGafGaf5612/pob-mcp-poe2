// Dump offense stats of a build (optionally filter by regex).  node stats_dump.mjs <build> [regex]
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(process.argv[2]) });
const re = process.argv[3] ? new RegExp(process.argv[3], "i") : null;
const t = await pob.call("lua_get_stats", { category: "all" });
for (const l of t.split("\n")) if (!re || re.test(l)) console.log(l);
pob.close(); process.exit(0);
