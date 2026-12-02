import { loadPoe2Data, type Poe2Data } from "../../../src/services/noTrade/data";
import {
  craftItem,
  craftVariants,
  createRng,
  medianRoll,
  whiteItem,
} from "../../../src/services/noTrade/craftModel";
import { checkLegality } from "../../../src/services/noTrade/legality";
import type { NoTradePolicy } from "../../../src/services/noTrade/policy";

let data: Poe2Data;

const policy: NoTradePolicy = {
  excludedBaseTags: [],
  leagueEssenceTypes: ["Abyss", "Breach", "Delirium", "Horror", "Hysteria", "Insanity"],
  hiddenBasesExcluded: true,
  runesAvailable: true,
};

const args = () => ({
  data,
  policy,
  slot: "Body Armour",
  baseName: "Steel Plate",
  ilvl: 80,
  effort: "league-start" as const,
});

beforeAll(async () => {
  data = await loadPoe2Data();
});

test("same seed produces the same item", () => {
  const a = craftItem({ ...args(), rng: createRng(42) });
  const b = craftItem({ ...args(), rng: createRng(42) });
  expect(a).toEqual(b);
});

test("different seeds produce different mod sets at least once", () => {
  const texts = new Set(
    Array.from({ length: 12 }, (_, index) => craftItem({ ...args(), rng: createRng(index + 1) }).text),
  );
  expect(texts.size).toBeGreaterThan(1);
});

test("never exceeds 3 prefixes or 3 suffixes and never repeats a group", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const item = craftItem({ ...args(), rng: createRng(seed) });
    expect(checkLegality(item, data)).toEqual([]);
    const groups = [...item.prefixes, ...item.suffixes].map((mod) => mod.group);
    expect(new Set(groups).size).toBe(groups.length);
    expect(item.prefixes.length).toBeLessThanOrEqual(3);
    expect(item.suffixes.length).toBeLessThanOrEqual(3);
  }
});

test("median roll picks the middle of a range", () => {
  expect(medianRoll("+(30-39) to maximum Life")).toBe("+34 to maximum Life");
  expect(medianRoll("Adds 7 to 11 Fire Damage")).toBe("Adds 7 to 11 Fire Damage");
  expect(medianRoll("(1.5-2.5) Life Regeneration per second")).toBe("2 Life Regeneration per second");
});

test("rune count never exceeds socketLimit", () => {
  const item = craftItem({ ...args(), slot: "Weapon 1", baseName: "Shortsword", rng: createRng(7) });
  expect(item.runes.length).toBeLessThanOrEqual(data.bases["Shortsword"].socketLimit ?? 0);
  expect(item.runes.length).toBeGreaterThan(0);
});

test("white fallback is legal and has no mods", () => {
  const item = whiteItem("Helmet", "Ancient Visor", data.bases["Ancient Visor"], 80);
  expect(item.rarity).toBe("Normal");
  expect(item.prefixes).toEqual([]);
  expect(item.suffixes).toEqual([]);
  expect(checkLegality(item, data)).toEqual([]);
});

test("craftVariants returns the requested number of distinct draws", () => {
  const variants = craftVariants({ ...args(), rng: createRng(3) }, 4);
  expect(variants).toHaveLength(4);
  expect(new Set(variants.map((item) => item.text)).size).toBeGreaterThan(1);
});
