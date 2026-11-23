// Leveling stage builder: a fresh character at a campaign level, typical campaign rares (life + resistances scaled to
// the level, no attributes), chosen weapon/uniques, gems at the level the character can use, campaign config.
//   node stage.mjs <spec.json> [out.xml]
// spec: {name, cls, asc, level, area, penalty, tree?: "file.xml"|[ids], ascNodes?:[ids], masteries?:{}, gear?:{slot:text|"@file"},
//        groups:[{label, slot?, gems:[name|[name, level]], main?:true, off?:true}], config?:{k:v}}
// Gem level = highest level whose requirement <= character level (gemlevels.json from PoB's skill data).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { connect } from "../lib/pobmcp.mjs";
import { bn, data, taskDir } from "../lib/paths.mjs";
import { pobSrc } from "../lib/pobsrc.mjs";
export const F = taskDir(); // the current task folder (relative to the builds root)
const GL = JSON.parse(fs.readFileSync(data("gemlevels.json"), "utf8"));
export const CLS = ["Scion", "Marauder", "Ranger", "Witch", "Duelist", "Templar", "Shadow"];
export function gemLevel(name, L) {
  const t = GL[name] || GL[name + " Support"] || GL[name.replace(/ Support$/, "")];
  if (!t) return 1;
  let best = 1;
  for (const [lv, req] of Object.entries(t)) if (Number(lv) <= 20 && req <= L && Number(lv) > best) best = Number(lv);
  return best;
}
const rare = (n, b, m) => `Rarity: RARE\n${n}\n${b}\n--------\n${m.filter(Boolean).join("\n")}`;
// typical campaign rares: one resistance per slot (tier by level), life by level, no attributes, no damage
export function stubGear(L) {
  const res = L < 15 ? 15 : L < 25 ? 20 : L < 36 ? 25 : L < 48 ? 30 : 36;
  const lifeA = Math.min(Math.round(L * 1.0), 90), lifeJ = Math.min(Math.round(L * 0.6), 50);
  // highest Evasion base the character can wear (level requirement from PoB Data/Bases; fix_bases.py patches older files)
  const TIERS = {
    Helmet: [[1, "Leather Cap"], [10, "Tricorne"], [20, "Leather Hood"], [30, "Wolf Pelt"], [41, "Hunter Hood"], [47, "Noble Tricorne"], [55, "Ursine Pelt"], [60, "Silken Hood"], [64, "Sinner Tricorne"], [70, "Lion Pelt"]],
    Gloves: [[1, "Rawhide Gloves"], [9, "Goathide Gloves"], [21, "Deerskin Gloves"], [33, "Nubuck Gloves"], [38, "Eelskin Gloves"], [45, "Sharkskin Gloves"], [54, "Shagreen Gloves"], [62, "Stealth Gloves"], [70, "Slink Gloves"]],
    Boots: [[1, "Rawhide Boots"], [12, "Goathide Boots"], [22, "Deerskin Boots"], [34, "Nubuck Boots"], [39, "Eelskin Boots"], [44, "Sharkskin Boots"], [55, "Shagreen Boots"], [62, "Stealth Boots"], [69, "Slink Boots"]],
  };
  const base = (slot) => TIERS[slot].filter(([lv]) => lv <= L).pop()[1];
  return {
    Helmet: rare("Camp Crown", base("Helmet"), [`+${lifeA} to maximum Life`, `+${res}% to Fire Resistance`]),
    Gloves: rare("Camp Grip", base("Gloves"), [`+${lifeA} to maximum Life`, `+${res}% to Cold Resistance`]),
    Boots: rare("Camp Stride", base("Boots"), [`+${lifeA} to maximum Life`, `+${res}% to Lightning Resistance`, L >= 10 ? "20% increased Movement Speed" : ""]),
    Belt: rare("Camp Cord", "Leather Belt", [`+${lifeA} to maximum Life`, `+${res}% to Cold Resistance`]),
    "Ring 1": rare("Camp Loop", "Iron Ring", [`+${lifeJ} to maximum Life`, `+${res}% to Fire Resistance`]),
    "Ring 2": rare("Camp Band", "Iron Ring", [`+${lifeJ} to maximum Life`, `+${res}% to Lightning Resistance`]),
    Amulet: rare("Camp Charm", "Coral Amulet", [`+${lifeJ} to maximum Life`, `+${res}% to Cold Resistance`]),
    "Body Armour": "Rarity: UNIQUE\nTabula Rasa\nSimple Robe\n--------\nSockets: W-W-W-W-W-W\n--------\n",
  };
}
// PoB data text of a unique by name (current variant is the default when PoB parses it)
export function uniqueText(name) {
  const dir = pobSrc("Data/Uniques");
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".lua")) continue;
    for (const m of fs.readFileSync(path.join(dir, f), "utf8").matchAll(/\[\[([\s\S]*?)\]\]/g)) if (m[1].trim().split("\n")[0].trim() === name) return "Rarity: UNIQUE\n" + m[1].trim();
  }
  throw new Error("unique not found: " + name);
}
export function treeOf(xmlFile) {
  const x = fs.readFileSync((xmlFile), "utf8");
  const sp = x.match(/<Spec [^>]*>/)[0];
  const nodes = (sp.match(/nodes="([^"]*)"/) || [])[1].split(",").filter(Boolean);
  const me = {};
  for (const m of ((sp.match(/masteryEffects="([^"]*)"/) || [])[1] || "").matchAll(/\{(\d+),(\d+)\}/g)) me[m[1]] = Number(m[2]);
  return { nodes, masteryEffects: me };
}
export async function buildStage(pob, s, out) {
  const r0 = await pob.call("lua_new_build", { class_name: s.cls, ascendancy: s.asc });
  if (/error/i.test(r0.slice(0, 200))) throw new Error(r0);
  await pob.call("set_character_level", { level: s.level });
  const gear = { ...stubGear(s.level), ...(s.gear || {}) };
  for (const [slot, t0] of Object.entries(gear)) {
    if (t0 == null) continue;
    const text = t0.startsWith("@") ? fs.readFileSync((t0.slice(1)), "utf8") : t0.startsWith("U:") ? uniqueText(t0.slice(2)) : t0;
    const r = await pob.call("add_item", { item_text: text, slot_name: slot });
    if (!/✅/.test(r)) console.log("!! item", slot, r.slice(0, 160));
  }
  let gi = 0, mainIdx = 1;
  for (const g of s.groups) {
    gi++;
    await pob.call("create_socket_group", { label: g.label, slot: g.slot || "Body Armour", enabled: !g.off, include_in_full_dps: false });
    for (const ge of g.gems) {
      const [name, lv] = Array.isArray(ge) ? ge : [ge, null];
      const level = lv ?? gemLevel(name, s.level);
      const r = await pob.call("add_gem", { group_index: gi, gem_name: name, level, quality: 0 });
      if (/error|not found|unknown|invalid/i.test(r)) console.log("!! gem", name, r.slice(0, 160));
    }
    if (g.main) mainIdx = gi;
  }
  await pob.call("set_main_skill", { group_index: mainIdx });
  const cfg = { enemyIsBoss: "None", enemyLevel: s.area, resistancePenalty: s.penalty ?? 0, ...(s.config || {}) };
  for (const [k, v] of Object.entries(cfg)) await pob.call("set_config", { config_name: k, value: v });
  if (s.tree) {
    const t = Array.isArray(s.tree) ? { nodes: s.tree.map(String), masteryEffects: s.masteries || {} } : treeOf(s.tree);
    const nodes = [...t.nodes.filter((n) => !(s.ascNodes && s.dropAsc)), ...(s.ascNodes || []).map(String)];
    const r = await pob.call("lua_set_tree", { nodes, ascendClassId: s.ascId, masteryEffects: t.masteryEffects });
    if (/error|fail/i.test(r)) console.log("!! tree", r.slice(0, 200));
  }
  const name = out || `${s.name}.xml`;
  const r = await pob.call("lua_save_build", { build_name: bn(name), overwrite: true });
  if (!/sav/i.test(r)) console.log(r.slice(0, 200));
  return name;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const s = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const pob = await connect();
  console.log("saved", await buildStage(pob, s, process.argv[3]));
  pob.close(); process.exit(0);
}
