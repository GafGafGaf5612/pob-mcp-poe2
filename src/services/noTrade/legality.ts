/**
 * Legality checks PoB2 does not perform.
 *
 * `parse_item` accepts an item level below a mod's level and two mods of the
 * same group; the game does not. Every check here returns a human-readable
 * reason so the optimizer can reject a candidate instead of equipping it.
 */
import type { Poe2Data } from "./data.js";
import type { CraftedItem } from "./craftModel.js";

export function checkLegality(item: CraftedItem, data: Poe2Data): string[] {
  const issues: string[] = [];
  const base = data.bases[item.baseName];
  if (!base) issues.push(`unknown base ${item.baseName}`);
  if (item.prefixes.length > 3) issues.push(`>3 prefixes (${item.prefixes.length})`);
  if (item.suffixes.length > 3) issues.push(`>3 suffixes (${item.suffixes.length})`);

  const groups = new Set<string>();
  for (const mod of [...item.prefixes, ...item.suffixes]) {
    if (mod.type === "Prefix" && !item.prefixes.includes(mod)) {
      issues.push(`prefix-typed mod ${mod.group} stored as a suffix`);
    }
    if (mod.level > item.ilvl) issues.push(`${mod.group} needs ilvl ${mod.level} > ${item.ilvl}`);
    if (groups.has(mod.group)) issues.push(`duplicate affix group ${mod.group}`);
    groups.add(mod.group);
  }

  const socketLimit = base?.socketLimit ?? 0;
  if (item.runes.length > socketLimit) {
    issues.push(`${item.runes.length} runes > ${socketLimit} sockets`);
  }
  return issues;
}
