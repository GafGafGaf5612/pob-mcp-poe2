// Bandit choice under the zone scenario (monsters L+5): run speed and hits to die (normal / Boss config) for Kill all, Kraityn, Alira.
import { connect } from "../lib/pobmcp.mjs";
import fs from "node:fs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
const g = (t, k) => Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? NaN);
for (const f of process.argv.slice(2)) {
  const L = Number(fs.readFileSync(f, "utf8").match(/<Build [^>]*level="(\d+)"/)[1]);
  await pob.call("lua_load_build", { build_name: bn(f) });
  await pob.call("set_config", { config_name: "enemyLevel", value: L + 5 });
  const row = [];
  for (const b of ["None", "Kraityn", "Alira"]) {
    await pob.call("set_config", { config_name: "bandit", value: b });
    await pob.call("set_config", { config_name: "enemyIsBoss", value: "None" });
    const a = (await pob.call("export_full_stats", { filter: "NumberOf" })) + (await pob.call("export_full_stats", { filter: "Speed" })) + (await pob.call("export_full_stats", { filter: "Resist" }));
    await pob.call("set_config", { config_name: "enemyIsBoss", value: "Boss" });
    const bb = await pob.call("export_full_stats", { filter: "NumberOf" });
    row.push(`${b}: бег x${g(a, "EffectiveMovementSpeedMod").toFixed(2)}, ударов ${g(a, "NumberOfDamagingHits").toFixed(1)} / босс ${g(bb, "NumberOfDamagingHits").toFixed(1)}, сопр. ${g(a, "FireResist")}/${g(a, "ColdResist")}/${g(a, "LightningResist")}`);
  }
  console.log(`${f} L${L}:\n   ` + row.join("\n   "));
}
pob.close(); process.exit(0);
