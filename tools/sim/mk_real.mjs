// Honest config for the Ranger base: every condition without a source in the build is switched off.
//   node mk_real.mjs <in.xml> <out.xml>
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const [inF, outF] = process.argv.slice(2);
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(inF) });
const off = ["buffFortification", "buffLifetap", "conditionBeenHitByAttackRecently", "conditionBeenHitRecently", "conditionBlockedRecently",
  "conditionCausedBleedingRecently", "conditionEnemyBleeding", "conditionEnemyBlinded", "conditionEnemyChilled", "conditionEnemyIgnited",
  "conditionEnemyOnConsecratedGround", "conditionOnConsecratedGround", "conditionFullLife", "conditionGainedPowerChargeRecently",
  "conditionImpaledRecently", "conditionLeeching", "conditionMinionsDiedRecently", "infusedChannellingInfusion", "usePowerCharges"];
for (const k of off) { const r = await pob.call("set_config", { config_name: k, value: false }); if (!/Updated/i.test(r)) console.log("!!", k, r.slice(0, 100)); }
for (const [k, v] of [["multiplierRage", 0], ["configResonanceCount", 0], ["conditionCritRecently", true]]) {
  const r = await pob.call("set_config", { config_name: k, value: v }); if (!/Updated/i.test(r)) console.log("!!", k, r.slice(0, 100));
}
console.log((await pob.call("get_config", {})).split("=== Active")[1]?.slice(0, 900));
console.log(await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true }));
pob.close(); process.exit(0);
