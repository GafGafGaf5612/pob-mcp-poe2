#!/usr/bin/env node
// PoE2 weapon / source checker for a saved build.
//
//   node tools/poe2/weapon_check.mjs <build.xml> [--json]
//
// It answers two questions for every loadout in the file (matched by the
// common title of <SkillSet> and <ItemSet>; a file with one set is checked as
// "Default") and for every active gem in that loadout, not only the main one:
//   1. Is the skill an actual uncut gem? Tier 0 in Data/Gems.lua is not:
//      Firebolt is granted by Ashen/Spriggan/Icicle Staff, not an uncut gem.
//      The client SkillGems table is the second witness: Firebolt has
//      CraftingLevel 0, real uncut gems have CraftingLevel 1-5.
//   2. Can the equipped Weapon 1 actually use the skill? It reads
//      weaponRequirements from Data/Gems.lua and the base type from
//      tools/data/bases_poe2.json.
//
// Exit code 1 on FAIL, 0 on PASS/WARN. Static XML + Data/Gems.lua + client JSON;
// it does not run PoB.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { loadGemLevels } from "./gem_levels.mjs";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const asJson = args.includes("--json");
if (!file) {
  console.error("usage: node tools/poe2/weapon_check.mjs <build.xml> [--json]");
  process.exit(2);
}

let root = process.env.POB2_ROOT;
if (!root) {
  try {
    const cfg = JSON.parse(fs.readFileSync(new URL("../../.mcp.json", import.meta.url), "utf8"));
    root = cfg.mcpServers?.pob?.env?.POB2_ROOT;
  } catch {}
}
if (!root) {
  console.error("POB2_ROOT is not set and .mcp.json has no POB2_ROOT");
  process.exit(2);
}
const gemsPath = path.join(root, "Data", "Gems.lua");
const gemsLua = fs.readFileSync(gemsPath, "utf8");

function attr(text, tag, name) {
  const m = text.match(new RegExp(`<${tag}\\b[^>]*\\b${name}="([^"]*)"`));
  return m ? m[1] : null;
}
function element(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}>`));
  return m ? m[0] : "";
}
function all(xml, tag) {
  const re = new RegExp(`<${tag}\\b[^>]*?/>|<${tag}\\b[\\s\\S]*?</${tag}>`, "g");
  return [...xml.matchAll(re)].map((m) => m[0]);
}

// --- gem data: one entry per display name, prefer the highest Tier (the main
// gem over a unique variant such as Dusk Vigil's Ember Fusillade).
const gemBlocks = [...gemsLua.matchAll(/\["[^"]+"\] = \{([\s\S]*?)\n\t\},/g)].map((m) => m[1]);
const gems = new Map();
for (const block of gemBlocks) {
  const name = block.match(/name = "([^"]+)"/)?.[1];
  if (!name) continue;
  const tier = Number(block.match(/\bTier = (\d+)/)?.[1] ?? 0);
  const entry = {
    name,
    tier,
    gemType: block.match(/gemType = "([^"]+)"/)?.[1] ?? null,
    weaponRequirements: block.match(/weaponRequirements = "([^"]+)"/)?.[1] ?? null,
    tags: block.match(/tagString = "([^"]+)"/)?.[1] ?? "",
  };
  const prev = gems.get(name);
  if (!prev || entry.tier > prev.tier) gems.set(name, entry);
}
const gemLevels = loadGemLevels(root);

// --- client SkillGems witness: CraftingLevel is the uncut gem tier. Firebolt
// has 0; Spark 1, Fireball/Bone Cage 3, Ember Fusillade 5.
let clientGems = null;
try {
  const dataDir = new URL("../data/poe2-client/json/", import.meta.url);
  const load = (n) => JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`${n}.json.gz`, dataDir))));
  const skillgems = load("skillgems");
  const baseItems = load("baseitemtypes");
  clientGems = new Map();
  for (const row of skillgems) {
    const name = baseItems[row.BaseItemType]?.Name;
    if (!name) continue;
    const prev = clientGems.get(name);
    if (!prev || row.CraftingLevel > prev.craftingLevel) {
      clientGems.set(name, { craftingLevel: row.CraftingLevel });
    }
  }
} catch {
  // The static Data/Gems.lua check still works; the client witness is optional.
}

const bases = JSON.parse(fs.readFileSync(new URL("../data/bases_poe2.json", import.meta.url), "utf8"));
const ITEM_CLASS_TO_TYPE = {
  Wands: "Wand", Staves: "Staff", Sceptres: "Sceptre", Bows: "Bow", Crossbows: "Crossbow",
  "One Hand Swords": "One Hand Sword", "Two Hand Swords": "Two Hand Sword",
  "One Hand Axes": "One Hand Axe", "Two Hand Axes": "Two Hand Axe",
  "One Hand Maces": "One Hand Mace", "Two Hand Maces": "Two Hand Mace",
  Daggers: "Dagger", Claws: "Claw", Spears: "Spear", Flails: "Flail", Talismans: "Talisman",
};

function weaponTypeOf(itemXml) {
  const text = itemXml.replace(/<[^>]+>/g, "").trim();
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const itemClass = lines.find((l) => l.startsWith("Item Class:"))?.slice("Item Class:".length).trim() ?? null;
  const baseName = lines.find((l, i) => i > 0 && !l.startsWith("Rarity:") && !l.startsWith("Item Class:")) ?? null;
  const baseType = baseName && bases[baseName] ? bases[baseName].type : null;
  const grants = lines
    .map((l) => l.match(/^Grants Skill:\s*(?:Level\s*\d+\s+)?(.+)$/i)?.[1]?.trim())
    .filter(Boolean);
  return {
    itemClass,
    baseName,
    weaponType: baseType ?? (itemClass ? ITEM_CLASS_TO_TYPE[itemClass] ?? itemClass : null),
    grants,
  };
}

function checkSkill(skillName, gemLevel, weaponInfo, buildLevel, isMain) {
  const gem = skillName ? gems.get(skillName) : null;
  const grantedByItem = Boolean(skillName && weaponInfo.grants?.includes(skillName));
  const problems = [];
  const warnings = [];
  if (!skillName) problems.push("no gem found in the skill set");
  if (skillName && !gem) problems.push(`gem "${skillName}" not found in Data/Gems.lua`);
  if (gem?.tier === 0 && !grantedByItem) {
    problems.push(`"${skillName}" is Tier 0 in Data/Gems.lua: it is not an uncut gem (inherent weapon / quest / ascendancy / unique skill)`);
  }
  if (grantedByItem) {
    // Legal: the skill is an implicit grant of the equipped white base, not
    // an uncut gem. The item-granted tag in the output records the path.
  }
  const levelReq = skillName && gemLevel != null ? gemLevels.levelRequirement(skillName, gemLevel) : null;
  if (levelReq != null && buildLevel != null && levelReq > buildLevel) {
    problems.push(`"${skillName}" gem level ${gemLevel} requires character level ${levelReq}; build is level ${buildLevel}`);
  } else if (levelReq == null && gem && gem.tier >= 1) {
    warnings.push(`no character-level requirement found for "${skillName}" gem level ${gemLevel}`);
  }
  if (gem && gem.tier >= 1 && clientGems) {
    const client = clientGems.get(skillName);
    if (!client) warnings.push(`"${skillName}" is not in the client SkillGems table (source not verified)`);
    else if (!(client.craftingLevel >= 1)) {
      problems.push(`"${skillName}" has client CraftingLevel ${client.craftingLevel}: it is not an uncut gem`);
    }
  }
  if (gem && gem.tier >= 1 && !grantedByItem) {
    const req = (gem.weaponRequirements || "").toLowerCase();
    const type = (weaponInfo.weaponType || "").toLowerCase();
    if (req) {
      const tokens = req.split(",").map((s) => s.trim()).filter(Boolean);
      const ok = tokens.some((t) => t === "any martial weapon" || t === type || (t === "quarterstaff" && type === "staff"));
      if (!ok) problems.push(`weapon requirement "${gem.weaponRequirements}" does not match equipped ${weaponInfo.weaponType ?? "unknown weapon"}`);
    } else if (gem.gemType === "Spell") {
      if (!["Wand", "Staff", "Sceptre"].includes(weaponInfo.weaponType)) {
        problems.push(`spell "${skillName}" with no explicit weapon requirement expects a caster weapon; equipped ${weaponInfo.weaponType ?? "unknown"}`);
      }
    } else if (gem.gemType === "Minion") {
      if (!["Wand", "Staff", "Sceptre"].includes(weaponInfo.weaponType)) {
        warnings.push(`minion "${skillName}" with no explicit weapon requirement; equipped ${weaponInfo.weaponType ?? "unknown"} (expected a caster weapon)`);
      }
    } else if (gem.gemType === "Attack") {
      warnings.push(`attack "${skillName}" has no weaponRequirements in Data/Gems.lua; cannot verify ${weaponInfo.weaponType ?? "unknown"}`);
    }
  }
  return {
    skill: skillName,
    main: isMain,
    gemLevel,
    characterLevel: buildLevel,
    levelRequirement: levelReq,
    tier: gem?.tier ?? null,
    gemType: gem?.gemType ?? null,
    grantedByItem,
    weaponRequirements: gem?.weaponRequirements ?? null,
    verdict: problems.length ? "FAIL" : warnings.length ? "WARN" : "PASS",
    problems,
    warnings,
  };
}

// Every enabled gem that is not a support gem is an active skill and must be
// both an uncut gem and usable with the equipped weapon. This catches
// Firebolt hidden as a secondary trigger in a Living Bomb loadout.
function activeSkillNames(skillSet, mainGroup) {
  const groups = all(skillSet?.xml ?? "", "Skill");
  const main = groups[mainGroup - 1] ?? groups[0] ?? "";
  const mainGem = all(main, "Gem").find((g) => attr(g, "Gem", "enabled") !== "false") ?? "";
  const mainName = attr(mainGem, "Gem", "nameSpec");
  const entries = [];
  for (const group of groups) {
    for (const gemXml of all(group, "Gem")) {
      if (attr(gemXml, "Gem", "enabled") === "false") continue;
      const name = attr(gemXml, "Gem", "nameSpec");
      if (!name) continue;
      const gem = gems.get(name);
      if (gem?.gemType === "Support") continue;
      const level = Number(attr(gemXml, "Gem", "level") ?? 1);
      if (!entries.some((e) => e.name === name && e.level === level)) entries.push({ name, level });
    }
  }
  return { mainName, mainLevel: Number(attr(mainGem, "Gem", "level") ?? 1), entries };
}

const xml = fs.readFileSync(file, "utf8");
const mainGroup = Number(attr(xml, "Build", "mainSocketGroup") ?? 1);
const buildLevel = Number(attr(xml, "Build", "level") ?? 1);
const skillsXml = element(xml, "Skills");
const activeSkillSet = Number(attr(skillsXml, "Skills", "activeSkillSet") ?? 1);
const skillsets = all(skillsXml, "SkillSet").map((s) => ({
  id: Number(attr(s, "SkillSet", "id") ?? 1),
  title: attr(s, "SkillSet", "title") ?? "Default",
  xml: s,
}));
const itemsXml = element(xml, "Items");
const activeItemSet = Number(attr(itemsXml, "Items", "activeItemSet") ?? 1);
const itemsets = all(itemsXml, "ItemSet").map((s) => ({
  id: Number(attr(s, "ItemSet", "id") ?? 1),
  title: attr(s, "ItemSet", "title") ?? "Default",
  xml: s,
}));
const items = all(itemsXml, "Item");

function weaponOf(itemSet) {
  const slot = (itemSet?.xml ?? "").match(/<Slot\b[^>]*\bname="Weapon 1"[^>]*>/)?.[0] ?? "";
  const id = attr(slot, "Slot", "itemId");
  const item = items.find((i) => attr(i, "Item", "id") === id) ?? "";
  return weaponTypeOf(item);
}

// Build loadouts: match skill and item sets by title. Sets without an exact
// title partner fall back to the single set of the other kind (a normal
// single-loadout build has no titles at all).
const titles = [...new Set([
  ...skillsets.map((s) => s.title),
  ...itemsets.map((s) => s.title),
])];
const loadouts = [];
for (const title of titles) {
  const skillSet = skillsets.find((s) => s.title === title) ?? (skillsets.length === 1 ? skillsets[0] : null);
  const itemSet = itemsets.find((s) => s.title === title) ?? (itemsets.length === 1 ? itemsets[0] : null);
  if (!skillSet && !itemSet) continue;
  const weapon = weaponOf(itemSet);
  const { mainName, mainLevel, entries } = activeSkillNames(skillSet, mainGroup);
  const list = entries.length ? entries : [{ name: mainName, level: mainLevel }];
  const checks = list.map((e) => checkSkill(e.name, e.level, weapon, buildLevel, e.name === mainName));
  loadouts.push({
    title,
    characterLevel: buildLevel,
    ...weapon,
    mainSkill: mainName,
    skills: checks,
    verdict: checks.some((c) => c.verdict === "FAIL") ? "FAIL"
      : checks.some((c) => c.verdict === "WARN") ? "WARN" : "PASS",
  });
}
if (!loadouts.length) {
  const weapon = weaponOf(itemsets[0]);
  const { mainName, mainLevel, entries } = activeSkillNames(skillsets[0], mainGroup);
  const list = entries.length ? entries : [{ name: mainName, level: mainLevel }];
  const checks = list.map((e) => checkSkill(e.name, e.level, weapon, buildLevel, e.name === mainName));
  loadouts.push({ title: "Default", characterLevel: buildLevel, ...weapon, mainSkill: mainName, skills: checks,
    verdict: checks.some((c) => c.verdict === "FAIL") ? "FAIL" : checks.some((c) => c.verdict === "WARN") ? "WARN" : "PASS" });
}

const result = {
  file,
  active: (() => {
    const s = skillsets.find((x) => x.id === activeSkillSet);
    const i = itemsets.find((x) => x.id === activeItemSet);
    return loadouts.find((l) => (s && l.title === s.title) || (i && l.title === i.title))?.title ?? loadouts[0].title;
  })(),
  loadouts,
  verdict: loadouts.some((l) => l.verdict === "FAIL") ? "FAIL"
    : loadouts.some((l) => l.verdict === "WARN") ? "WARN" : "PASS",
};
if (asJson) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`${result.verdict} ${file}`);
  for (const l of loadouts) {
    console.log(`  [${l.title}] ${l.verdict} main=${l.mainSkill ?? "?"}; weapon: ${l.baseName ?? "none"} -> ${l.weaponType ?? "none"}`);
    for (const c of l.skills) {
      const tags = c.main ? "main" : "active";
      const grant = c.grantedByItem ? " item-granted" : "";
      console.log(`    ${c.verdict} ${tags}${grant} ${c.skill ?? "?"} (Tier ${c.tier ?? "?"}, ${c.gemType ?? "?"}; gem lvl ${c.gemLevel ?? "?"}, char req ${c.levelRequirement ?? "?"} vs level ${c.characterLevel ?? "?"}; weapon req ${c.weaponRequirements ?? "none"})`);
      for (const p of c.problems) console.log(`      FAIL: ${p}`);
      for (const w of c.warnings) console.log(`      WARN: ${w}`);
    }
  }
}
process.exit(result.verdict === "FAIL" ? 1 : 0);
