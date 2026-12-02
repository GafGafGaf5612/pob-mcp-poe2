/**
 * Availability policy for the no-trade mode.
 *
 * Every list comes from a data dump, never from a hand-written base/mod name
 * list. Where the dump has no field (rune drop sources), the report says
 * "не проверено" instead of inventing availability.
 */
import type { BaseRecord, EssenceRecord, Poe2Data, RuneRecord } from "./data.js";

export type CraftEffort = "league-start" | "mid" | "endgame";

export interface NoTradePolicy {
  excludedBaseTags: string[];
  leagueEssenceTypes: string[];
  hiddenBasesExcluded: boolean;
  runesAvailable: boolean;
}

/** PoB2 mod `weightKey` for each gear slot; weapons fall back to `default`. */
export const SLOT_TO_WEIGHT_KEY: Record<string, string> = {
  Helmet: "helmet",
  "Body Armour": "body_armour",
  Gloves: "gloves",
  Boots: "boots",
  Belt: "belt",
  Amulet: "amulet",
  "Ring 1": "ring",
  "Ring 2": "ring",
  "Weapon 1": "default",
  "Weapon 2": "default",
};

export function modWeightFor(mod: { weightKey: string[]; weightVal: number[] }, weightKey: string): number {
  let index = mod.weightKey.indexOf(weightKey);
  if (index < 0) index = mod.weightKey.indexOf("default");
  if (index < 0) return 0;
  return mod.weightVal[index] ?? 0;
}

/**
 * PoB2 weights a mod against the item's tag set: a base carries tags such as
 * `str_armour`, `sword`, `one_hand_weapon`, `default`. The highest weight among
 * the keys the base actually has is the one PoB would use.
 */
export function modWeightForBase(
  mod: { weightKey: string[]; weightVal: number[] },
  base: BaseRecord,
): number {
  const tags = new Set([...base.tags, "default"]);
  let best = 0;
  for (let index = 0; index < mod.weightKey.length; index += 1) {
    if (!tags.has(mod.weightKey[index])) continue;
    best = Math.max(best, mod.weightVal[index] ?? 0);
  }
  return best;
}

export function isBaseAvailable(_name: string, base: BaseRecord, policy: NoTradePolicy): boolean {
  if (policy.hiddenBasesExcluded && base.hidden) return false;
  return !base.tags.some((tag) => policy.excludedBaseTags.includes(tag));
}

export interface EssenceOffer {
  id: string;
  record: EssenceRecord;
  modId: string;
}

export function essencesForSlot(
  data: Poe2Data,
  base: BaseRecord,
  ilvl: number,
  effort: CraftEffort,
  policy: NoTradePolicy,
): EssenceOffer[] {
  const offers: EssenceOffer[] = [];
  for (const [id, record] of Object.entries(data.essences)) {
    const modId = record.mods[base.type];
    if (!modId || !data.mods[modId]) continue;
    if (record.tierLevel > ilvl) continue;
    if (effort !== "endgame" && policy.leagueEssenceTypes.includes(record.type)) continue;
    offers.push({ id, record, modId });
  }
  return offers;
}

const RUNE_KEYS_BY_TYPE: Record<string, string[]> = {
  "Body Armour": ["body armour", "armour"],
  Helmet: ["helmet", "armour"],
  Gloves: ["gloves", "armour"],
  Boots: ["boots", "armour"],
  Shield: ["shield", "armour"],
  Buckler: ["buckler", "shield", "armour"],
  Focus: ["focus", "armour"],
  Staff: ["staff", "weapon"],
  Wand: ["wand", "weapon"],
  Bow: ["bow", "weapon"],
  Crossbow: ["crossbow", "weapon"],
  Spear: ["spear", "weapon"],
  Quarterstaff: ["quarterstaff", "weapon"],
  "One Hand Mace": ["one hand mace", "weapon"],
  "Two Hand Mace": ["two hand mace", "weapon"],
  Sceptre: ["sceptre", "weapon"],
  Talisman: ["talisman", "weapon"],
};

/** Rune slot keys to try for a base, most specific first. */
export function runeKeysForBase(base: BaseRecord): string[] {
  const exact = RUNE_KEYS_BY_TYPE[base.type];
  if (exact) return exact;
  if (base.tags.includes("weapon") || base.weapon) return ["weapon"];
  if (base.armour || base.tags.includes("armour")) return ["armour"];
  return [];
}

export interface RuneOffer {
  name: string;
  record: RuneRecord;
}

export function runesForSlot(
  data: Poe2Data,
  base: BaseRecord,
  policy: NoTradePolicy,
): RuneOffer[] {
  if (!policy.runesAvailable) return [];
  const keys = runeKeysForBase(base);
  if (keys.length === 0) return [];
  const offers: RuneOffer[] = [];
  for (const [name, bySlot] of Object.entries(data.runes)) {
    for (const key of keys) {
      const record = bySlot[key];
      if (record) {
        offers.push({ name, record });
        break;
      }
    }
  }
  return offers;
}
