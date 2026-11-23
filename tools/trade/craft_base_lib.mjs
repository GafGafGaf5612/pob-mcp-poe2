// Pure helpers for tools/trade/craft_base.mjs. No I/O, no PoB calls: this is the part
// covered by tools/trade/craft_base_lib.test.mjs.
//
// Bench costs are from the 3.30 client table CraftingBenchOptions (+ Mods), extracted
// 2026-11-22. They are not PoB data: PoB's Data/ModMaster.lua has level/group/text but
// no cost. Groups/levels not listed here have cost:null on purpose; the CLI prints
// "cost unknown" instead of inventing a number.
//
// The bench applies the maximum of its range (verified on a live +8% Quality of
// Socketed Gems item, client range 7-8). maxLine() turns a ModMaster range into that
// deterministic text; PoB's UI would use the 50% average instead (Main.lua:113).

import { parsePobNumber } from "../lib/format.mjs";

const COSTS = new Map();
function add(group, level, amount, currency, note = null) {
  COSTS.set(`${group}|${level}`, { amount, currency, note });
}
// life
add("IncreasedLife", 15, 1, "Orb of Alteration");
add("IncreasedLife", 40, 6, "Orb of Transmutation");
add("IncreasedLife", 68, 2, "Orb of Alchemy");
add("IncreasedLife", 75, 4, "Orb of Alchemy");
add("IncreasedLife", 80, 4, "Chaos Orb");
// elemental resistance
for (const group of ["FireResistance", "ColdResistance", "LightningResistance"]) {
  add(group, 15, 1, "Orb of Transmutation");
  add(group, 30, 1, "Orb of Alchemy");
  add(group, 50, 3, "Chaos Orb");
}
for (const group of ["FireAndColdResistance", "ColdAndLightningResistance", "FireAndLightningResistance"]) {
  add(group, 30, 6, "Orb of Transmutation");
  add(group, 50, 1, "Orb of Alchemy");
  add(group, 75, 3, "Chaos Orb");
}
for (const group of ["FireAndChaosDamageResistance", "ColdAndChaosDamageResistance", "LightningAndChaosDamageResistance"]) {
  add(group, 60, 8, "Orb of Transmutation");
  add(group, 72, 2, "Orb of Alchemy");
  add(group, 81, 3, "Chaos Orb");
}
// defences
for (const [level, amount, currency] of [[30, 4, "Orb of Transmutation"], [50, 1, "Orb of Alchemy"], [75, 2, "Chaos Orb"]]) add("LocalEnergyShieldPercent", level, amount, currency);
for (const [level, amount, currency] of [[30, 4, "Orb of Transmutation"], [50, 1, "Orb of Alchemy"], [68, 2, "Chaos Orb"]]) add("LocalEnergyShield", level, amount, currency);
for (const group of ["LocalIncreasedArmourAndLife", "LocalIncreasedEvasionAndLife", "LocalIncreasedEnergyShieldAndLife", "LocalIncreasedArmourAndEvasionAndLife", "LocalIncreasedArmourAndEnergyShieldAndLife", "LocalIncreasedEvasionAndEnergyShieldAndLife"]) {
  add(group, 60, 8, "Orb of Alteration");
  add(group, 72, 2, "Orb of Alchemy");
  add(group, 81, 2, "Chaos Orb");
}
add("ChanceToSuppressSpells", 40, 2, "Orb of Alchemy");
add("ChanceToSuppressSpells", 60, 4, "Chaos Orb");
// movement
add("MovementVelocity", 1, 3, "Orb of Augmentation");
add("MovementVelocity", 40, 2, "Chaos Orb");
add("MovementVelocity", 68, 4, "Chaos Orb");
for (const group of ["MovementVelocityAndMovementVelocityIfNotHitRecently", "MovementVelocityAndOnslaughtOnKill", "MovementVelocityAndCannotBeChilled"]) {
  add(group, 60, 4, "Orb of Alteration");
  add(group, 72, 4, "Orb of Alchemy");
  add(group, 81, 4, "Chaos Orb");
}
// attributes
for (const group of ["Strength", "Dexterity", "Intelligence"]) {
  add(group, 15, 1, "Orb of Augmentation");
  add(group, 30, 2, "Orb of Alchemy");
  add(group, 40, 2, "Chaos Orb");
}
add("AllAttributes", 30, 3, "Orb of Alteration");
add("AllAttributes", 50, 6, "Orb of Alteration");
// sockets / gems / meta
add("LocalIncreaseSocketedSupportGemLevel", 60, 8, "Chaos Orb");
add("LocalIncreaseSocketedSupportGemLevel", 80, 4, "Exalted Orb");
add("SocketedGemQuality", 72, 8, "Gemcutter's Prism");
add("SocketedGemQuality", 81, 4, "Exalted Orb");
add("ItemGenerationCanHaveMultipleCraftedMods", 1, 2, "Divine Orb");
add("ItemGenerationCannotRollAttackAffixes", 1, 1, "Divine Orb");
add("ItemGenerationCannotRollCasterAffixes", 1, 1, "Divine Orb");
add("ItemGenerationCannotChangePrefixes", 1, 4, "Divine Orb", "armour: +4 Blessed; jewellery: +8 Exalted");
add("ItemGenerationCannotChangeSuffixes", 1, 4, "Divine Orb", "armour: +4 Blessed; jewellery: +8 Exalted");
add("ItemGenerationCannotChangePrefixesCount", 1, 1, "Divine Orb");
add("ItemGenerationCannotChangeSuffixesCount", 1, 1, "Divine Orb");

export function maxLine(line) {
  return String(line).replace(/\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g, (_, _a, b) => b);
}

export function benchCost(bench) {
  if (!bench || bench.group == null || bench.level == null) return null;
  return COSTS.get(`${bench.group}|${bench.level}`) || null;
}

export function normalizeItemLine(line) {
  let s = String(line)
    .replace(/\[([^\]|]*)\|([^\]]*)\]/g, "$2")
    .replace(/\[([^\]]*)\]/g, "$1")
    .replace(/\((?:crafted|implicit|fractured|enchant|explicit)\)/gi, "")
    .toLowerCase();
  s = s.replace(/-?\d+(?:\.\d+)?/g, "#").replace(/#+/g, "#");
  return s.replace(/[+%(),\s]/g, "");
}

function openFilters(open) {
  const filter = (id, min) => ({ id, value: { min }, disabled: false });
  if (open === "prefix") return [{ type: "and", filters: [filter("pseudo.pseudo_number_of_empty_prefix_mods", 1)] }];
  if (open === "suffix") return [{ type: "and", filters: [filter("pseudo.pseudo_number_of_empty_suffix_mods", 1)] }];
  if (open === "any") {
    // The 3.30 API rejects a top-level or-group: "Invalid statgroup type type".
    // empty_affix is a broad net; the CLI still decides the exact slot per listing.
    return [{ type: "and", filters: [filter("pseudo.pseudo_number_of_empty_affix_mods", 1)] }];
  }
  if (open && typeof open === "object") {
    const f = [];
    if (open.prefix > 0) f.push(filter("pseudo.pseudo_number_of_empty_prefix_mods", open.prefix));
    if (open.suffix > 0) f.push(filter("pseudo.pseudo_number_of_empty_suffix_mods", open.suffix));
    if (!f.length) throw new Error("open object needs prefix>0 or suffix>0");
    return [{ type: "and", filters: f }];
  }
  throw new Error(`open must be "prefix", "suffix", "any" or {prefix,suffix}; got ${JSON.stringify(open)}`);
}

export function tradeQuery({ base, ilvl, open, keyMods = [], capChaos, req = null, links = null, rarity = "rare" }) {
  const stats = openFilters(open);
  if (keyMods.length) {
    const kf = keyMods.map((m) => ({ id: m.id, value: { min: m.min }, disabled: false }));
    // A plain and-group can hold the open-slot filter and the key mods together.
    // "any" is an or-group, so its key mods go into their own and-group.
    if (stats.length === 1 && stats[0].type === "and") stats[0].filters.push(...kf);
    else stats.push({ type: "and", filters: kf });
  }
  const filters = {
    type_filters: { filters: { rarity: { option: rarity }, ilvl: { min: ilvl } } },
    misc_filters: { filters: { corrupted: { option: "false" }, mirrored: { option: "false" } } },
    trade_filters: { filters: { price: { max: Math.ceil(capChaos) } } },
  };
  if (req && Object.keys(req).length) filters.req_filters = { filters: req };
  if (links) filters.socket_filters = { filters: { links: { min: links } } };
  return {
    query: {
      status: { option: "securable" },
      type: base,
      stats,
      filters,
    },
    sort: { price: "asc" },
  };
}

export function benchLegal(bench, { itemIlvl, open, existingGroups = new Set(), corrupted = false, mirrored = false, itemType = null, benchGroups = null, allowUnknownCost = false }) {
  if (!bench || !bench.type) return false;
  if (corrupted || mirrored) return false;
  if (!Number.isFinite(itemIlvl)) return false;
  if (bench.level > itemIlvl) return false;
  if (open === "prefix" && bench.type !== "Prefix") return false;
  if (open === "suffix" && bench.type !== "Suffix") return false;
  if (open && typeof open === "object") {
    if (bench.type === "Prefix" && !(open.prefix > 0)) return false;
    if (bench.type === "Suffix" && !(open.suffix > 0)) return false;
  }
  if (existingGroups.has(bench.group)) return false;
  if (benchGroups && !benchGroups.has(bench.group)) return false;
  if (itemType && bench.types && !bench.types[itemType]) return false;
  const cost = benchCost(bench);
  if (!cost && !allowUnknownCost) return false;
  return true;
}

export function groupsFromTradeMods(rows, rawMods) {
  const groups = new Set();
  const unknown = [];
  for (const em of rawMods ?? []) {
    const h = Number((String(em.hash ?? "").match(/(\d+)$/) || [])[1]);
    const md = em.mods?.[0] ?? {};
    let cands = (rows ?? []).filter((r) => r.h === h && r.affix === md.name && r.level === md.level);
    if (!cands.length) cands = (rows ?? []).filter((r) => r.h === h);
    if (!cands.length) {
      unknown.push(em.description ?? String(h));
      continue;
    }
    const d = normalizeItemLine(em.description ?? "");
    const exact = cands.filter((r) => (r.text ?? []).some((t) => normalizeItemLine(t).includes(d)));
    for (const r of exact.length ? exact : cands) groups.add(r.g);
  }
  return { groups, unknown };
}

export function openCountsFromGroups(groups, typeByGroup, maxPerType = 3) {
  let prefix = 0;
  let suffix = 0;
  for (const g of groups) {
    const t = typeByGroup.get(g);
    if (t === "Prefix") prefix++;
    else if (t === "Suffix") suffix++;
  }
  return {
    prefix: Math.max(0, maxPerType - prefix),
    suffix: Math.max(0, maxPerType - suffix),
  };
}

export function exaltGroupProbabilities(pool, type, existingGroups = new Set()) {
  const rows = pool.filter((m) => m.type === type && !existingGroups.has(m.group) && m.weight > 0);
  const total = rows.reduce((s, m) => s + m.weight, 0);
  const map = new Map();
  for (const m of rows) {
    const g = map.get(m.group) || { group: m.group, weight: 0, rows: [] };
    g.weight += m.weight;
    g.rows.push(m);
    map.set(m.group, g);
  }
  const groups = [...map.values()]
    .map((g) => ({ ...g, p: total ? g.weight / total : 0 }))
    .sort((a, b) => b.weight - a.weight);
  return { total, groups };
}

export function bestBenchText(bench) {
  const lines = Array.isArray(bench.lines) ? bench.lines : [bench.text];
  return lines.filter(Boolean).map((l) => `{crafted}${maxLine(l)}`).join("\n");
}

export function parseSimDeltas(text) {
  const s = String(text ?? "");
  const pair = (label) => {
    const m = s.match(new RegExp(`${label}:\\s*([\\d.,]+)\\s*(?:→|->)\\s*([\\d.,]+)`));
    return m ? [parsePobNumber(m[1]), parsePobNumber(m[2])] : [NaN, NaN];
  };
  const [fromDps, dps] = pair("Combined DPS");
  const [fromEhp, ehp] = pair("Effective HP");
  const [fromLife, life] = pair("Life");
  const reqBlock = s.split(/Attribute requirements not met[^\n]*\n/)[1] ?? "";
  const reqFail = reqBlock.split("\n").some((l) => /needs \d+/.test(l) && !/already unmet/.test(l));
  return { fromDps, dps, fromEhp, ehp, fromLife, life, reqFail };
}

