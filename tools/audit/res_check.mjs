// Resistances / life / EHP of several builds side by side.
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
const num = (t, re) => { const m = t.match(re); return m ? Number(m[1].replace(/,/g, "")) : NaN; };
const keys = ["CombinedDPS", "TotalEHP", "Life", "LifeUnreserved", "FireResist", "ColdResist", "LightningResist", "ChaosResist", "SpellSuppressionChance", "Evasion", "Armour"];
for (const f of process.argv.slice(2)) {
  await pob.call("lua_load_build", { build_name: bn(f) });
  const t = (await pob.call("lua_get_stats", { category: "offense" })) + "\n" + (await pob.call("lua_get_stats", { category: "defense" }));
  console.log(f.padEnd(26) + keys.map((k) => `${k.replace("Resist", "").replace("Unreserved", "U")} ${Math.round(num(t, new RegExp(`\\n${k}: ([-0-9.e+]+)`)) * (k === "CombinedDPS" ? 1e-4 : 1)) / (k === "CombinedDPS" ? 100 : 1)}`).join(" | "));
}
pob.close(); process.exit(0);
