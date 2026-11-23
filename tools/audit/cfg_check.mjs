// Every config name / value the simulators actually set: does the current PoB accept it?
//   node cfg_check.mjs <build.xml>
// Exit 1 on any unexpected rejection: after a PoB update this is how a renamed config option is found.
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(process.argv[2] || "FINAL-hierophant-imm.xml") });
const PREFIX = ["Armoured", "Hexproof", "Hexwarded", "Resistant", "Impervious", "Savage", "Burning", "Freezing", "Shocking", "Profane", "Fleet", "Impaling", "Conflagrating", "Empowered", "Overlord's"];
const SUFFIX = ["of Balance", "of Congealment", "of Drought", "of Exposure", "of Impotence", "of Insulation", "of Miring", "of Rust", "of Smothering", "of Stasis", "of Toughness", "of Fatigue", "of Transience", "of Doubt", "of Imprecision", "of Blinding", "of Venom", "of Deadliness"];
// PoB has no calculation for these three; map_run2 keeps them in the pool and models the effect itself
// (of Blinding -> conditionBlinded, of Transience -> flask uptime x0.6, of Balance -> modelled separately).
const EXPECTED = new Set(["of Balance", "of Transience", "of Blinding"]);
const tests = [
  ...PREFIX.map((v) => ["MapPrefix1", v]), ["MapPrefix1", "NONE"], ...SUFFIX.map((v) => ["MapSuffix1", v]), ["MapSuffix1", "NONE"],
  ...["LOW", "MED", "HIGH"].map((v) => ["multiplierMapModTier", v]),
  ...["playerCursedWithEnfeeble", "playerCursedWithElementalWeakness", "playerCursedWithTemporalChains", "playerCursedWithVulnerability"].map((k) => [k, 15]),
  ...["None", "Boss", "Pinnacle", "Uber"].map((v) => ["enemyIsBoss", v]),
  ...["Average", "Melee", "Projectile", "Spell", "Untyped", "DamageOverTime", "SpellProjectile"].map((v) => ["enemyDamageType", v]),
  ...[0, -30, -60].map((v) => ["resistancePenalty", v]),
  ...["None", "Alira", "Kraityn", "Oak"].map((v) => ["bandit", v]),
  ...["TheBrineKing", "Arakaali", "Solaris", "Lunaris"].map((v) => ["pantheonMajorGod", v]), ...["Yugul", "Ralakesh", "Garukhan", "Abberath"].map((v) => ["pantheonMinorGod", v]),
  ["enemyLevel", 83], ["enemyPhysicalDamage", 0], ["enemyChaosDamage", 100], ["enemyFireResist", 75],
  ["overridePowerCharges", 2], ["conditionEnemyMoving", true],
];
let bad = 0;
for (const [k, v] of tests) {
  const r = await pob.call("set_config", { config_name: k, value: v });
  if (/Rejected|❌|unknown|not a valid|Unknown/i.test(r)) {
    if (k === "MapSuffix1" && EXPECTED.has(v)) {
      console.log(`[expected] ${k} = ${v}: not a PoB option; modelled by the simulator`);
      continue;
    }
    bad++;
    console.log(`ОТКАЗ ${k} = ${v}: ${r.split("\n").find((l) => /Rejected|valid|Unknown/i.test(l)) || r.slice(0, 120)}`);
  }
}
console.log(`проверено ${tests.length}, неожиданных отказов ${bad}`);
pob.close();
process.exit(bad ? 1 : 0);
