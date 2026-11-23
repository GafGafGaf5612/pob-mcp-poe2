// Value of corrupted gem levels / quality in the main link (PoB measurement, group 4 = Body Armour 6L).
import { connect } from "../lib/pobmcp.mjs";
import {bn } from "../lib/paths.mjs";
const pob = await connect();
const num = (t, re) => { const m = t.match(re); return m ? Number(m[1].replace(/,/g, "")) : NaN; };
const dps = async () => num(await pob.call("lua_get_stats", { category: "offense" }), /\nCombinedDPS: ([-0-9.e+]+)/);
const B = bn(process.argv[2] || "slayer-dsm-final2.xml"); // the build (first argument)
const gems = ["Double Strike of Momentum", "Trauma", "Rage", "Brutality", "Faster Attacks", "Increased Critical Damage"];
await pob.call("lua_load_build", { build_name: B });
const base = await dps();
console.log(`base ${(base / 1e6).toFixed(2)}M`);
for (let i = 1; i <= gems.length; i++) {
  for (const [lvl, q] of [[21, 20], [20, 23]]) {
    await pob.call("lua_load_build", { build_name: B });
    await pob.call("set_gem_level", { group_index: 4, gem_index: i, level: lvl });
    await pob.call("set_gem_quality", { group_index: 4, gem_index: i, quality: q });
    const d = await dps();
    console.log(`${gems[i - 1].padEnd(28)} ${lvl}/${q}: ${(d / 1e6).toFixed(2)}M (${((d / base - 1) * 100).toFixed(1)}%)`);
  }
}
pob.close(); process.exit(0);
