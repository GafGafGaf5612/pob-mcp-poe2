// End-to-end check: .mcp.json -> launcher -> MCP server -> LuaJIT -> PoB engine.
//   node smoke-test.mjs
// Loads the final Slayer build and prints its Combined DPS (about 20.5M with PoB 2.68.1 / tree 3.30).
import { connect } from "./builds/2026-11-18_ultrabudget-mechanics/pobmcp.mjs";

const pob = await connect();
const load = await pob.call("lua_load_build", { build_name: "2026-11-18_ultrabudget-mechanics/golova-DSM-5div-L89.xml" });
const stats = await pob.call("lua_get_stats", { category: "offense" });
pob.close();
const m = stats.match(/\nCombinedDPS: ([-0-9.e+]+)/);
if (!m) {
  console.error("FAILED: no CombinedDPS from the engine.\n--- load:\n" + load.slice(0, 800) + "\n--- stats:\n" + stats.slice(0, 800));
  process.exit(1);
}
console.log(`OK: golova-DSM-5div-L89.xml Combined DPS ${(Number(m[1]) / 1e6).toFixed(2)}M (expected about 20.5M)`);
process.exit(0);
