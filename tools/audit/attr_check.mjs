// Attribute requirements of every gem / item are met?  node attr_check.mjs <build.xml> ...
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
const g = (t, k) => Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
for (const f of process.argv.slice(2)) {
  await pob.call("lua_load_build", { build_name: bn(f) });
  let t = ""; for (const x of ["Str", "Dex", "Int"]) t += await pob.call("export_full_stats", { filter: x });
  const d = ["Str", "Dex", "Int"].map((a) => [a, g(t, a), g(t, "Req" + a)]).filter(([, v, r]) => v < r);
  console.log(`${f.padEnd(34)} ${["Str", "Dex", "Int"].map((a) => `${a} ${g(t, a)}/${g(t, "Req" + a)}`).join("  ")}${d.length ? "   НЕ ХВАТАЕТ: " + d.map(([a, v, r]) => `${a} ${r - v}`).join(", ") : "   ок"}`);
}
pob.close(); process.exit(0);
