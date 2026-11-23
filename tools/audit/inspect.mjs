// Print the state of a build: info, items, skills, active config, key stats.
//   node inspect.mjs <build.xml relative to builds/>
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
const b = bn(process.argv[2]);
console.log((await pob.call("lua_load_build", { build_name: b })).slice(0, 300));
console.log(await pob.call("lua_get_build_info", {}));
console.log((await pob.call("get_equipped_items", {})).slice(0, 3000));
console.log((await pob.call("get_skill_setup", { main_only: false })).slice(0, 2500));
console.log((await pob.call("get_config", {})).split("=== Active")[1]?.slice(0, 1500));
const a = await pob.call("lua_get_stats", { category: "all" });
const pick = ["CombinedDPS","TotalDPS","Life","LifeUnreserved","EnergyShield","Evasion","TotalEHP","Dex","Int","Str","Accuracy","HitChance","CritChance","Speed","FireResist","ColdResist","LightningResist","ChaosResist","ManaUnreserved","SpellSuppressionChance"];
for (const k of pick) { const m = a.match(new RegExp(`\\n${k}: ([^\\n]+)`)); if (m) console.log(k, m[1]); }
pob.close(); process.exit(0);
