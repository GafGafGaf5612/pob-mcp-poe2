import { parseItem } from "../../../src/services/itemParser";
import { loadPoe2Data, type Poe2Data } from "../../../src/services/noTrade/data";
import { craftItem, createRng, whiteItem } from "../../../src/services/noTrade/craftModel";
import type { NoTradePolicy } from "../../../src/services/noTrade/policy";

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

test("generated rare text parses with no unknown lines", () => {
  const item = craftItem({
    data,
    policy,
    slot: "Body Armour",
    baseName: "Steel Plate",
    ilvl: 80,
    effort: "league-start",
    rng: createRng(1),
  });
  const parsed = parseItem(item.text);
  expect(parsed.unknown).toEqual([]);
  expect(parsed.rarity).toBe("RARE");
  expect(parsed.base).toBe("Steel Plate");
  expect(parsed.itemClass).toBeUndefined();
});

test("generated weapon text keeps rune lines as implicits, not unknowns", () => {
  const item = craftItem({
    data,
    policy,
    slot: "Weapon 1",
    baseName: "Shortsword",
    ilvl: 80,
    effort: "mid",
    rng: createRng(9),
  });
  const parsed = parseItem(item.text);
  expect(parsed.unknown).toEqual([]);
  expect(parsed.sockets).toBe(item.runes.length);
  expect(parsed.implicits.length).toBe(item.implicitLines.length + item.runeLines.length);
});

test("white item text parses as NORMAL with no mods", () => {
  const item = whiteItem("Helmet", "Avian Mask", data.bases["Avian Mask"], 80);
  const parsed = parseItem(item.text);
  expect(parsed.unknown).toEqual([]);
  expect(parsed.rarity).toBe("NORMAL");
  expect(parsed.explicits).toEqual([]);
});

test("generated text carries the base Requirements line", () => {
  const item = craftItem({
    data,
    policy,
    slot: "Body Armour",
    baseName: "Steel Plate",
    ilvl: 80,
    effort: "league-start",
    rng: createRng(2),
  });
  expect(item.text).toMatch(/Requires: Level \d+/);
  expect(parseItem(item.text).unknown).toEqual([]);
});
