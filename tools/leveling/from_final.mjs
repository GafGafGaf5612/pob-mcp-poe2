// Late leveling stage built from the final build: same gems and config, character level lowered, every gem at the level the
// character can use, some slots replaced (items the character cannot wear yet), tree = prefix from an earlier stage.
//   node from_final.mjs <final.xml> <out.xml> <level> <treeFrom.xml> <overrides.json>
// overrides: {gear:{slot: text|"U:Name"|"@file"}, config:{k:v}, flasksOff:[1..5], groupsOff:[i]}
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { gemLevel, treeOf, uniqueText } from "./stage.mjs";
import { bn } from "../lib/paths.mjs";
const [finF, outF, lvStr, treeF, ovF] = process.argv.slice(2);
const L = Number(lvStr);
const O = ovF ? JSON.parse(fs.readFileSync((ovF), "utf8")) : {};
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(finF) });
await pob.call("set_character_level", { level: L });
for (const [slot, t0] of Object.entries(O.gear || {})) {
  const text = t0.startsWith("@") ? fs.readFileSync((t0.slice(1)), "utf8") : t0.startsWith("U:") ? uniqueText(t0.slice(2)) : t0;
  const r = await pob.call("add_item", { item_text: text, slot_name: slot });
  if (!/✅/.test(r)) console.log("!! item", slot, r.slice(0, 160));
}
// gem levels by character level
const s = await pob.call("get_skill_setup", { main_only: false });
for (const blk of s.split("**Group ").slice(1)) {
  const g = Number(blk.match(/^(\d+)/)[1]);
  const gems = [...blk.matchAll(/^\s+(\d+)\. (.+?) \(/gm)].map((m) => [Number(m[1]), m[2]]);
  for (const [i, name] of gems) {
    const lv = Math.min(20, gemLevel(name.replace(/ Support$/, ""), L));
    const r = await pob.call("set_gem_level", { group_index: g, gem_index: i, level: lv });
    if (/error/i.test(r)) console.log("!! gem level", name, r.slice(0, 100));
  }
}
for (const g of O.groupsOff || []) await pob.call("toggle_socket_group", { group_index: g, enabled: false });
for (const f of O.flasksOff || []) await pob.call("toggle_flask", { flask_number: f, active: false });
const cfg = { enemyIsBoss: "None", enemyLevel: O.area ?? L, resistancePenalty: O.penalty ?? -60, ...(O.config || {}) };
for (const [k, v] of Object.entries(cfg)) await pob.call("set_config", { config_name: k, value: v });
const t = treeOf(treeF);
const r = await pob.call("lua_set_tree", { nodes: t.nodes, masteryEffects: t.masteryEffects });
if (/error|fail/i.test(r)) console.log("!! tree", r.slice(0, 200));
console.log(await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true }));
pob.close(); process.exit(0);
