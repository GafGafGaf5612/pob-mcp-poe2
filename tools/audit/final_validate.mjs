// Final buildability check: PoB validate_build issues, mana/life reservation, attributes.
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
const num = (t, re) => { const m = t.match(re); return m ? Number(m[1].replace(/,/g, "")) : NaN; };
for (const f of process.argv.slice(2)) {
  await pob.call("lua_load_build", { build_name: bn(f) });
  const a = await pob.call("lua_get_stats", { category: "all" });
  const v = await pob.call("validate_build", {});
  const iss = await pob.call("get_build_issues", {});
  console.log(`== ${f}`);
  console.log("  " + ["Mana", "ManaUnreserved", "ManaReserved", "LifeReserved", "Str", "Dex", "Int", "ReqStr", "ReqDex", "ReqInt"].map((k) => `${k} ${num(a, new RegExp(`\\n${k}: ([-0-9.e+]+)`))}`).join(" | "));
  console.log("  validate: " + (v.split("\n").filter((l) => /❌|⚠|error|Error|unmet|reserv/i.test(l)).slice(0, 8).join("\n  ") || "no errors/warnings"));
  console.log("  issues: " + (iss.split("\n").filter((l) => /❌|⚠|error|unmet|reserv|insufficient/i.test(l)).slice(0, 8).join("\n  ") || "none"));
}
pob.close(); process.exit(0);
