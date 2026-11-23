// Prototype skeleton: new L90 character, honest placeholder gear (life + resistances, no attributes), Tabula Rasa 6L,
// weapon(s) for the skill, main group = the skill alone (supports are chosen by support_opt.mjs).
//   node proto_init.mjs <spec.json>   spec: {name, classId, skill, weapon?, offhand?, helmet?, body?, noLightningRes?}
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const s = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const CLS = ["Scion", "Marauder", "Ranger", "Witch", "Duelist", "Templar", "Shadow"];
const rare = (n, b, m) => `Rarity: RARE\n${n}\n${b}\n--------\n${m.join("\n")}`;
const pob = await connect();
console.log((await pob.call("lua_new_build", { class_name: CLS[s.classId] })).slice(0, 80));
await pob.call("set_character_level", { level: 90 });
const gear = {
  "Body Armour": "Rarity: UNIQUE\nTabula Rasa\nSimple Robe\n--------\nSockets: W-W-W-W-W-W\n--------\nItem Level: 80\n--------\n",
  Helmet: s.helmet || rare("Proto Crown", "Lion Pelt", ["+70 to maximum Life", "+35% to Fire Resistance", "+30% to Lightning Resistance"]),
  Gloves: rare("Proto Grip", "Shagreen Gloves", ["+60 to maximum Life", "+35% to Fire Resistance", "+35% to Cold Resistance"]),
  Boots: rare("Proto Stride", "Shagreen Boots", ["+60 to maximum Life", "+35% to Lightning Resistance", "+25% increased Movement Speed", "+30% to Fire Resistance"]),
  Belt: rare("Proto Cord", "Leather Belt", ["+40 to maximum Life", "+70 to maximum Life", "+35% to Cold Resistance"]),
  "Ring 1": rare("Proto Loop", "Two-Stone Ring", ["+12% to Fire and Lightning Resistances", "+50 to maximum Life", "+35% to Lightning Resistance"]),
  "Ring 2": rare("Proto Band", "Two-Stone Ring", ["+12% to Cold and Lightning Resistances", "+50 to maximum Life", "+35% to Fire Resistance"]),
  Amulet: rare("Proto Charm", "Onyx Amulet", ["+50 to maximum Life", "+30% to Cold Resistance", "+25% to Global Critical Strike Multiplier"]),
};
if (s.body) gear["Body Armour"] = s.body;
if (s.noLightningRes) for (const k of Object.keys(gear)) if (k !== "Body Armour") gear[k] = gear[k].split("\n").filter((l) => !/Lightning Resistance|Lightning Resistances/.test(l)).join("\n").replace(/\+12% to Fire and Lightning Resistances/, "+12% to Fire Resistance");
if (s.weapon) gear["Weapon 1"] = s.weapon;
if (s.offhand) gear["Weapon 2"] = s.offhand;
for (const [slot, text] of Object.entries(gear)) { const r = await pob.call("add_item", { item_text: text, slot_name: slot }); if (!/✅/.test(r)) console.log("!!", slot, r.slice(0, 120)); }
await pob.call("create_socket_group", { label: "Main", slot: "Body Armour", include_in_full_dps: true });
const r = await pob.call("add_gem", { group_index: 1, gem_name: s.skill, level: 20, quality: 20 });
if (/error|not found|unknown/i.test(r)) console.log("!! gem", r.slice(0, 160));
await pob.call("set_main_skill", { group_index: "main" });
for (const [k, v] of Object.entries(s.config || {})) await pob.call("set_config", { config_name: k, value: v }); // spec.config: honest conditions the build provides
console.log(await pob.call("lua_save_build", { build_name: bn(`${s.name}-0.xml`), overwrite: true }));
pob.close(); process.exit(0);
