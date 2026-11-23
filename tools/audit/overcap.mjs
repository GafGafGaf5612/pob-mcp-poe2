import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
for (const f of process.argv.slice(2)) {
  await pob.call("lua_load_build", { build_name: bn(f) });
  const t = await pob.call("lua_get_stats", { category: "all" });
  console.log(f, t.split("\n").filter((l) => /^(Fire|Cold|Lightning|Chaos)Resist(OverCap|Total)?:|^MissingColdResist|^Missing/.test(l)).join(" | "));
}
pob.close(); process.exit(0);
