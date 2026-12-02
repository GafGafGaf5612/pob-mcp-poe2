/**
 * Unique-item candidates for the no-trade mode.
 *
 * PoB2's unique dump carries no drop source, so "droppable" means: the base
 * exists in the item dump and the name is not in a visible exclusion list.
 * Where the list has no source, the report says "не проверено".
 */
import exclusionsJson from "../../data/noTradeUniqueExclusions.json";
import type { Poe2Data } from "./data.js";

export type UniquePolicy = "none" | "droppable" | "all";

export interface UniqueCandidate {
  name: string;
  baseName: string;
  variant: string;
  text: string;
}

export interface UniqueExclusions {
  excluded: string[];
  note: string;
  sources: Record<string, string>;
}

export const DEFAULT_UNIQUE_EXCLUSIONS = exclusionsJson as UniqueExclusions;

function slotForBaseType(type: string): string | null {
  if (["Helmet", "Body Armour", "Gloves", "Boots", "Belt", "Amulet", "Ring"].includes(type)) {
    return type;
  }
  if (["Shield", "Buckler", "Focus", "Quiver"].includes(type)) return "Weapon 2";
  if (
    /Sword|Axe|Mace|Bow|Crossbow|Staff|Wand|Sceptre|Spear|Flail|Dagger|Claw|Quarterstaff|Talisman/.test(
      type,
    )
  ) {
    return "Weapon 1";
  }
  return null;
}

export function slotMatchesBaseType(slot: string, baseType: string): boolean {
  const target = slot.startsWith("Ring") ? "Ring" : slot;
  return slotForBaseType(baseType) === target;
}

function variantOf(lines: string[]): string {
  const variants = lines
    .map((line) => line.match(/^Variant:\s*(.+)$/))
    .filter((match): match is RegExpMatchArray => Boolean(match))
    .map((match) => match[1].trim());
  const current = variants.find((variant) => /current/i.test(variant));
  return current ?? variants[variants.length - 1] ?? "";
}

export function parseUniqueBlocks(data: Poe2Data): UniqueCandidate[] {
  const byName = new Map<string, UniqueCandidate>();
  for (const blocks of Object.values(data.uniques)) {
    for (const block of blocks) {
      const lines = block.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (lines.length < 2) continue;
      const name = lines[0];
      const baseName = lines[1].startsWith("Variant:") ? "" : lines[1];
      if (!baseName || !data.bases[baseName]) continue;
      const candidate: UniqueCandidate = { name, baseName, variant: variantOf(lines), text: block.trim() };
      const existing = byName.get(name);
      if (!existing) {
        byName.set(name, candidate);
        continue;
      }
      const existingCurrent = /current/i.test(existing.variant);
      const candidateCurrent = /current/i.test(candidate.variant);
      if ((candidateCurrent && !existingCurrent) || (!existingCurrent && !candidateCurrent)) {
        byName.set(name, candidate);
      }
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function uniqueCandidatesForSlot(
  data: Poe2Data,
  slot: string,
  policy: UniquePolicy,
  exclusions: UniqueExclusions = DEFAULT_UNIQUE_EXCLUSIONS,
): UniqueCandidate[] {
  if (policy === "none") return [];
  const excluded = new Set(policy === "all" ? [] : exclusions.excluded);
  return parseUniqueBlocks(data).filter(
    (candidate) =>
      !excluded.has(candidate.name) && slotMatchesBaseType(slot, data.bases[candidate.baseName].type),
  );
}
