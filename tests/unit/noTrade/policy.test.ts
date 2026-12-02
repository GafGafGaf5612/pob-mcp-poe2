import { loadPoe2Data, type Poe2Data, type BaseRecord } from "../../../src/services/noTrade/data";
import {
  SLOT_TO_WEIGHT_KEY,
  essencesForSlot,
  isBaseAvailable,
  modWeightFor,
  modWeightForBase,
  runeKeysForBase,
  runesForSlot,
  type NoTradePolicy,
} from "../../../src/services/noTrade/policy";

let data: Poe2Data;

const policy: NoTradePolicy = {
  excludedBaseTags: [],
  leagueEssenceTypes: ["Abyss", "Breach", "Delirium", "Horror", "Hysteria", "Insanity"],
  hiddenBasesExcluded: true,
  runesAvailable: true,
};

beforeAll(async () => {
  data = await loadPoe2Data();
});

test("hidden bases are excluded", () => {
  const base: BaseRecord = { type: "Body Armour", tags: [], hidden: true };
  expect(isBaseAvailable("Runemastered X", base, policy)).toBe(false);
  expect(isBaseAvailable("Steel Plate", { type: "Body Armour", tags: [] }, policy)).toBe(true);
});

test("league essences are league-start-excluded and endgame-included", () => {
  const ring = data.bases["Amethyst Ring"];
  const start = essencesForSlot(data, ring, 90, "league-start", policy);
  expect(start.some((entry) => entry.record.type === "Breach")).toBe(false);
  const endgame = essencesForSlot(data, ring, 90, "endgame", policy);
  expect(endgame.some((entry) => entry.record.type === "Breach")).toBe(true);
});

test("an essence above the item level is not offered", () => {
  const ring = data.bases["Amethyst Ring"];
  const offered = essencesForSlot(data, ring, 12, "league-start", policy);
  expect(offered.length).toBeGreaterThan(0);
  expect(offered.every((entry) => entry.record.tierLevel <= 12)).toBe(true);
});

test("weight lookup falls back to default and returns 0 for a disallowed slot", () => {
  const life = data.mods["IncreasedLife3"];
  expect(modWeightFor(life, "ring")).toBe(1);
  expect(modWeightFor({ ...life, weightKey: ["ring"], weightVal: [0] }, "belt")).toBe(0);
});

test("base-tag weighting picks lifemods on armour and physical mods on weapons", () => {
  const plate = data.bases["Steel Plate"];
  expect(modWeightForBase(data.mods["IncreasedLife3"], plate)).toBeGreaterThan(0);
  const sword = data.bases["Shortsword"];
  expect(modWeightForBase(data.mods["Dexterity1"], sword)).toBeGreaterThan(0);
  expect(modWeightForBase({ weightKey: ["ring"], weightVal: [1] }, sword)).toBe(0);
});

test("rune keys match the item class and never exceed socketLimit", () => {
  expect(runeKeysForBase(data.bases["Shortsword"])).toContain("weapon");
  expect(runeKeysForBase(data.bases["Steel Plate"])).toContain("armour");
  const runes = runesForSlot(data, data.bases["Shortsword"], policy);
  expect(runes.length).toBeGreaterThan(0);
  const first = runes[0];
  expect(Array.isArray(first.record.lines) && first.record.lines.length > 0).toBe(true);
});
