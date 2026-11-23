// L85 skeleton for one skill: class, 6L body, honest rare stubs (life + res, no attributes), weapon by skill tags,
// main socket group, explicit map/boss enemy config. Supports are added later by support_skill.mjs.
//   node tools/search/skill_skeleton.mjs '<spec.json>'
// spec: { skill, className, out, supports?, clear?, move? }
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { connect } from "../lib/pobmcp.mjs";
import { bn, BUILDS } from "../lib/paths.mjs";
import { setEnemyConfig } from "../lib/dps.mjs";

const CLASSES = ["Scion", "Marauder", "Ranger", "Witch", "Duelist", "Templar", "Shadow"];
const rare = (name, base, mods, sockets = "") => `Rarity: RARE\n${name}\n${base}\n--------\n${sockets ? `Sockets: ${sockets}\n--------\n` : ""}${mods.join("\n")}\n--------\nItem Level: 80\n--------\n`;
const unique = (name, base, sockets, mods = []) => `Rarity: UNIQUE\n${name}\n${base}\n--------\nSockets: ${sockets}\n--------\nItem Level: 80\n--------\n${mods.join("\n")}${mods.length ? "\n" : ""}`;

const STUBS = {
  Helmet: rare("Proto Crown", "Lion Pelt", ["+70 to maximum Life", "+35% to Fire Resistance", "+30% to Lightning Resistance"], "G-G-G-G"),
  Gloves: rare("Proto Grip", "Shagreen Gloves", ["+60 to maximum Life", "+35% to Fire Resistance", "+35% to Cold Resistance"]),
  Boots: rare("Proto Stride", "Shagreen Boots", ["+60 to maximum Life", "+35% to Lightning Resistance", "+25% increased Movement Speed", "+30% to Fire Resistance"]),
  Belt: rare("Proto Cord", "Leather Belt", ["+40 to maximum Life", "+70 to maximum Life", "+35% to Cold Resistance"]),
  "Ring 1": rare("Proto Loop", "Two-Stone Ring", ["+12% to Fire and Lightning Resistances", "+50 to maximum Life", "+35% to Lightning Resistance"]),
  "Ring 2": rare("Proto Band", "Two-Stone Ring", ["+12% to Cold and Lightning Resistances", "+50 to maximum Life", "+35% to Fire Resistance"]),
  Amulet: rare("Proto Charm", "Onyx Amulet", ["+50 to maximum Life", "+30% to Cold Resistance", "+25% to Global Critical Strike Multiplier"]),
  "Flask 1": "Rarity: NORMAL\nDivine Life Flask\nDivine Life Flask\n--------\nItem Level: 80\n--------\n",
  "Flask 2": "Rarity: NORMAL\nQuicksilver Flask\nQuicksilver Flask\n--------\nItem Level: 80\n--------\n",
  "Flask 3": "Rarity: NORMAL\nGranite Flask\nGranite Flask\n--------\nItem Level: 80\n--------\n",
  "Flask 4": "Rarity: NORMAL\nJade Flask\nJade Flask\n--------\nItem Level: 80\n--------\n",
  "Flask 5": "Rarity: NORMAL\nDiamond Flask\nDiamond Flask\n--------\nItem Level: 80\n--------\n",
};

const PHYS = ["+180% increased Physical Damage", "Adds 40 to 80 Physical Damage", "+20% increased Attack Speed", "+30% increased Critical Strike Chance"];
const PHYS_SMALL = ["+160% increased Physical Damage", "Adds 30 to 60 Physical Damage", "+18% increased Attack Speed", "+25% increased Critical Strike Chance"];
const ELE = ["Adds 40 to 80 Cold Damage", "Adds 20 to 40 Lightning Damage", "+100% increased Elemental Damage with Attack Skills", "+18% increased Attack Speed"];
const CASTER = ["+1 to Level of all Spell Skill Gems", "+80% increased Spell Damage", "+20% increased Cast Speed", "+30% to Global Critical Strike Multiplier"];
const MINION = ["+1 to Level of all Minion Skill Gems", "+50% increased Minion Damage", "+20 to Intelligence"];
const SHIELD_MODS = ["+100 to maximum Life", "+40% to Fire Resistance", "+40% to Cold Resistance", "+30% to Lightning Resistance"];
const shield = () => ({ "Weapon 2": rare("Proto Guard", "Reinforced Tower Shield", SHIELD_MODS) });

function weaponFor(skill) {
  const types = skill.weaponTypes || [];
  const has = (x) => types.some((t) => t.toLowerCase() === x.toLowerCase());
  const dual = (skill.skill?.types || []).includes("DualWieldOnly");
  const dualPair = (name, base, mods) => (dual
    ? { "Weapon 1": rare(name, base, mods), "Weapon 2": rare(name + " B", base, mods) }
    : { "Weapon 1": rare(name, base, mods), ...shield() });
  if (skill.isMinion) {
    return { "Weapon 1": rare("Proto Calling", "Void Sceptre", MINION), ...shield() };
  }
  if (has("Bow")) {
    return {
      "Weapon 1": rare("Proto Bow", "Bone Bow", PHYS),
      "Weapon 2": rare("Proto Quiver", "Two-Point Arrow Quiver", ["+50 to maximum Life", "+30% to Fire Resistance", "+25% to Cold Resistance", "+12% increased Attack Speed"]),
    };
  }
  // Attacks first: a melee/staff/wand attack must not receive a caster weapon.
  if (skill.isAttack) {
    if (dual) {
      // Dual-wield skills must get two one-handed weapons: a 2H base disables the skill entirely.
      if (has("Claw")) return dualPair("Proto Claw B1", "Timeworn Claw", PHYS_SMALL);
      if (has("Dagger")) return dualPair("Proto Dagger B1", "Flaying Knife", PHYS_SMALL);
      if (has("One Handed Axe")) return dualPair("Proto Axe B1", "Headsman Axe", PHYS);
      if (has("One Handed Mace")) return dualPair("Proto Mace B1", "Flanged Mace", PHYS);
      return dualPair("Proto Sword B1", "Corsair Sword", PHYS);
    }
    if (has("Two Handed Sword")) return { "Weapon 1": rare("Proto Sword", "Ezomyte Blade", PHYS) };
    if (has("Two Handed Axe")) return { "Weapon 1": rare("Proto Axe", "Jasper Chopper", PHYS) };
    if (has("Two Handed Mace")) return { "Weapon 1": rare("Proto Mace", "Sledgehammer", PHYS) };
    if (has("Claw")) return dualPair("Proto Claw", "Timeworn Claw", PHYS_SMALL);
    if (has("Dagger")) return dualPair("Proto Dagger", "Flaying Knife", PHYS_SMALL);
    if (has("One Handed Axe")) return dualPair("Proto Axe", "Headsman Axe", PHYS);
    if (has("One Handed Mace")) return dualPair("Proto Mace", "Flanged Mace", PHYS);
    if (has("One Handed Sword") || has("Thrusting One Handed Sword")) return dualPair("Proto Sword", "Corsair Sword", PHYS);
    if (has("Staff") || has("Warstaff") || has("Quarterstaff")) return { "Weapon 1": rare("Proto Staff", "Eclipse Staff", PHYS) };
    if (has("Wand")) return dualPair("Proto Wand", "Spiraled Wand", PHYS_SMALL);
    if (has("Sceptre")) return dualPair("Proto Sceptre", "Void Sceptre", PHYS_SMALL);
    return { ...shield() }; // skill with no weapon requirement (Shield Charge, Poisonous Concoction, ...)
  }
  // Spells and minion-less casters.
  if (has("Staff") || has("Warstaff") || has("Quarterstaff")) return { "Weapon 1": rare("Proto Staff", "Eclipse Staff", CASTER) };
  if (has("Wand")) return dualPair("Proto Wand", "Spiraled Wand", CASTER);
  return dualPair("Proto Sceptre", "Void Sceptre", CASTER);
}

export function weaponTypeFor(skill) {
  const types = skill.weaponTypes || [];
  const has = (x) => types.some((t) => t.toLowerCase() === x.toLowerCase());
  const dual = (skill.skill?.types || []).some((t) => /DualWield/.test(t));
  if (skill.isMinion) return "Sceptre";
  if (has("Bow")) return "Bow";
  if (skill.isAttack) {
    if (dual) {
      if (has("Claw")) return "Claw";
      if (has("Dagger")) return "Dagger";
      if (has("One Handed Axe")) return "One Handed Axe";
      if (has("One Handed Mace")) return "One Handed Mace";
      return "One Handed Sword";
    }
    if (has("Two Handed Sword")) return "Two Handed Sword";
    if (has("Two Handed Axe")) return "Two Handed Axe";
    if (has("Two Handed Mace")) return "Two Handed Mace";
    if (has("Claw")) return "Claw";
    if (has("Dagger")) return "Dagger";
    if (has("One Handed Axe")) return "One Handed Axe";
    if (has("One Handed Mace")) return "One Handed Mace";
    if (has("One Handed Sword") || has("Thrusting One Handed Sword")) return "One Handed Sword";
    if (has("Staff") || has("Warstaff") || has("Quarterstaff")) return "Staff";
    if (has("Wand")) return "Wand";
    if (has("Sceptre")) return "Sceptre";
    return "Unarmed";
  }
  if (has("Staff") || has("Warstaff") || has("Quarterstaff")) return "Staff";
  if (has("Wand")) return "Wand";
  return "Sceptre";
}

export function classifyClass(skill) {
  if (skill.isMinion) return "Witch";
  if (skill.isTrap || skill.isMine) return "Shadow";
  if (skill.isTotem) return "Templar";
  if (skill.isBrand) return "Templar";
  if (skill.isAttack) {
    if (skill.weaponTypes?.some((w) => /Bow/i.test(w))) return "Ranger";
    if (/poison|chaos/i.test(skill.tagString || "")) return "Shadow";
    return "Duelist";
  }
  if (/fire|cold|lightning/i.test(skill.tagString || "")) return "Witch";
  return "Templar";
}

export async function makeSkeleton(pob, spec) {
  const className = spec.className || classifyClass(spec.skill);
  const classId = CLASSES.indexOf(className);
  if (classId < 0) throw new Error(`unknown class ${className}`);
  await pob.call("lua_new_build", { class_name: className });
  await pob.call("set_character_level", { level: 85 });
  const gear = { ...STUBS, "Body Armour": unique("Tabula Rasa", "Simple Robe", "W-W-W-W-W-W"), ...weaponFor(spec.skill) };
  for (const [slot, text] of Object.entries(gear)) {
    const r = await pob.call("add_item", { item_text: text, slot_name: slot });
    if (/error|could not|failed/i.test(r.slice(0, 200))) console.log("item fail", slot, r.slice(0, 160));
  }
  await pob.call("create_socket_group", { label: "Main", slot: "Body Armour", include_in_full_dps: true });
  const supports = spec.supports || [];
  const gems = [spec.skill.name, ...supports];
  for (const g of gems) {
    const r = await pob.call("add_gem", { group_index: 1, gem_name: g, level: 20, quality: 20 });
    if (/error|not found|unknown|cannot/i.test(r)) console.log("gem fail", g, r.slice(0, 160));
  }
  await pob.call("set_main_skill", { group_index: 1 });
  if (spec.skill.isAttack && !spec.skill.isMinion) {
    await pob.call("create_socket_group", { label: "Aura", slot: "Helmet", include_in_full_dps: false });
    await pob.call("add_gem", { group_index: 2, gem_name: "Precision", level: 20, quality: 20 });
  }
  await setEnemyConfig(pob, { boss: false, level: 83 });
  const outRel = spec.out.replace(/^builds[\\/]/, "");
  const out = bn(path.isAbsolute(spec.out) ? spec.out : path.join(BUILDS, outRel));
  await pob.call("lua_save_build", { build_name: out, overwrite: true });
  return { build: out, className, classId, gems, weaponType: weaponTypeFor(spec.skill) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const spec = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const pob = await connect();
  const r = await makeSkeleton(pob, spec);
  console.log(r);
  pob.close();
  process.exit(0);
}

