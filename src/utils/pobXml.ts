import type { PoBBuild, PoBItemEntry, PoBItemSet, PoBItemSetSlot } from "../types.js";

/**
 * Shared normalisation of PoB's fast-xml-parser build shape.
 *
 * fast-xml-parser turns a repeated element into an array only when it occurs
 * more than once — so `ItemSet`, `Slot`, `Item` etc. are each `T | T[]` in
 * every consumer. Several services grew near-identical unwrapping code (and
 * one divergent copy shipped a bug where multi-set builds read the wrong
 * set). These helpers are the single truth for that XML quirk.
 */

/** `T | T[] | undefined` → `T[]` (never mutates or copies elements). */
export function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * PoE2 writes `<PathOfBuilding2>`; PoE1 writes `<PathOfBuilding>`. Everything
 * below the root is shared, so accept either and let callers decide.
 */
export function unwrapBuild(parsed: unknown): PoBBuild | undefined {
  if (!parsed || typeof parsed !== "object") return undefined;
  const root = parsed as { PathOfBuilding2?: PoBBuild; PathOfBuilding?: PoBBuild };
  return root.PathOfBuilding2 ?? root.PathOfBuilding;
}

/** Root element name of a raw build XML, or null when neither root is present. */
export function buildXmlRootName(xml: string): "PathOfBuilding2" | "PathOfBuilding" | null {
  const match = xml.match(/<(PathOfBuilding2?)(?:\s|>)/);
  return (match?.[1] as "PathOfBuilding2" | "PathOfBuilding" | undefined) ?? null;
}

/**
 * Weapon-set passives are `<WeaponSet1 nodes="..."/>`/`<WeaponSet2 .../>`
 * children of `<Spec>` (PassiveSpec.lua). Accept both the prefixed and bare
 * attribute spellings because fast-xml-parser options differ by caller.
 */
export function weaponSetsOf(spec: unknown): { 1: number[]; 2: number[] } {
  const read = (set: unknown): number[] => {
    if (!set || typeof set !== "object") return [];
    const value = set as { nodes?: string; "@_nodes"?: string };
    const raw = value.nodes ?? value["@_nodes"] ?? "";
    return String(raw)
      .split(",")
      .map((part) => Number(part.trim()))
      .filter((id) => Number.isFinite(id))
      .sort((a, b) => a - b);
  };
  const root = (spec ?? {}) as { WeaponSet1?: unknown; WeaponSet2?: unknown };
  return { 1: read(root.WeaponSet1), 2: read(root.WeaponSet2) };
}

/** The item-set list of a build, array-normalised. */
export function itemSetsOf(build: PoBBuild): PoBItemSet[] {
  return asArray(build.Items?.ItemSet);
}

/**
 * The gear set PoB considers active: `Items.activeItemSet`, else the first
 * set that has slots, else the first — matching how the XML actually appears
 * for single-set builds (no activeItemSet attribute at all).
 */
export function activeItemSetOf(build: PoBBuild): PoBItemSet | undefined {
  const sets = itemSetsOf(build);
  if (sets.length === 0) return undefined;
  const activeId = build.Items?.activeItemSet;
  if (activeId !== undefined) {
    const match = sets.find((s) => String(s.id) === String(activeId));
    if (match) return match;
  }
  return sets.find((s) => s.Slot !== undefined) ?? sets[0];
}

/** Slots of the active gear set, array-normalised, order preserved. */
export function activeItemSlotsOf(build: PoBBuild): PoBItemSetSlot[] {
  return asArray(activeItemSetOf(build)?.Slot);
}

/** Map of item id → raw PoB item text for the whole build. */
export function itemTextMapOf(build: PoBBuild): Map<string, string> {
  const map = new Map<string, string>();
  for (const item of asArray<PoBItemEntry>(build.Items?.Item)) {
    if (item.id && item['#text']) map.set(item.id, item['#text']);
  }
  return map;
}

/**
 * treeVersion of the ACTIVE tree spec. In PoB XML treeVersion is an attribute
 * of <Spec>, NOT of <Tree> (PassiveSpec.lua writes it per spec). Selection
 * mirrors BuildService.getActiveSpec: activeSpec is 1-based.
 */
export function activeSpecTreeVersion(build: PoBBuild): string | undefined {
  const tree = build.Tree;
  if (!tree?.Spec) return undefined;
  const specs = asArray(tree.Spec);
  if (specs.length === 0) return undefined;
  const idx = parseInt(String(tree.activeSpec ?? "1"), 10) - 1;
  const spec = Number.isFinite(idx) ? specs[idx] ?? specs[specs.length - 1] : specs[0];
  return spec?.treeVersion;
}
