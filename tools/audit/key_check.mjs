// Which stat keys the task scripts read actually exist in the current PoB export (a missing key silently reads as 0).
//   node key_check.mjs <keys_used.json> <build.xml:group,group> ...
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const [kf, ...specs] = process.argv.slice(2);
const used = JSON.parse(fs.readFileSync(kf, "utf8"));
const TYPES0 = ["Physical", "Fire", "Cold", "Lightning", "Chaos"], AIL0 = ["Shock", "Freeze", "Chill", "Ignite", "Bleed", "Poison"];
const ALL = [...new Set(Object.keys(used).flatMap((k) => k.startsWith("*") ? (k === "*AvoidChance" ? AIL0.map((a) => a + "AvoidChance") : TYPES0.map((t) => t + k.slice(1))) : [k]))];
const pob = await connect();
const seen = new Map(); // key -> set of "build:group" where present
for (const sp of specs) {
  const [f, gs] = sp.split(":");
  await pob.call("lua_load_build", { build_name: bn(f) });
  for (const [k, v] of [["enemyIsBoss", "None"], ["enemyLevel", 70]]) await pob.call("set_config", { config_name: k, value: v });
  for (const gi of (gs || "1").split(",").map(Number)) {
    await pob.call("set_main_skill", { group_index: gi });
    for (const kk of ALL) {
      const t = await pob.call("export_full_stats", { filter: kk });
      if (new RegExp(`^\\s*"${kk}": `, "m").test(t)) { if (!seen.has(kk)) seen.set(kk, new Set()); seen.get(kk).add(`${f}:${gi}`); }
    }
  }
}
const TYPES = ["Physical", "Fire", "Cold", "Lightning", "Chaos"], AIL = ["Shock", "Freeze", "Chill", "Ignite", "Bleed", "Poison"];
console.log(`проверено ключей: ${ALL.length}, найдено: ${seen.size}`);
for (const [k, files] of Object.entries(used)) {
  const keys = k.startsWith("*") ? (k === "*AvoidChance" ? AIL.map((a) => a + "AvoidChance") : TYPES.map((t) => t + k.slice(1))) : [k];
  for (const kk of keys) {
    const where = seen.get(kk);
    if (!where) console.log(`НЕТ  ${kk.padEnd(32)} читают: ${files.join(", ")}`);
    else if (where.size < specs.reduce((a, s) => a + (s.split(":")[1] || "1").split(",").length, 0)) console.log(`есть не везде ${kk.padEnd(26)} (${[...where].join(" ")})`);
  }
}
pob.close(); process.exit(0);
