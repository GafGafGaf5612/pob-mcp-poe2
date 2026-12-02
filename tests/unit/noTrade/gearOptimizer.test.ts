import { loadPoe2Data, type Poe2Data } from "../../../src/services/noTrade/data";
import { GEAR_SLOTS, metric, optimizeGear, scoreStats, type GearLua } from "../../../src/services/noTrade/gearOptimizer";
import type { NoTradePolicy } from "../../../src/services/noTrade/policy";

let data: Poe2Data;

const policy: NoTradePolicy = {
  excludedBaseTags: [],
  leagueEssenceTypes: ["Abyss", "Breach", "Delirium", "Horror", "Hysteria", "Insanity"],
  hiddenBasesExcluded: true,
  runesAvailable: true,
};

interface FakeLua extends GearLua {
  equipped: Record<string, string>;
  calls: Array<{ slot: string; text: string; dps: number }>;
}

function fakeLua(options: {
  throwRare?: boolean;
  dpsFor?: (text: string, slot: string, index: number) => number;
  stats?: Record<string, number>;
} = {}): FakeLua {
  let currentDps = 0;
  let index = 0;
  const calls: FakeLua["calls"] = [];
  const equipped: Record<string, string> = {};
  return {
    equipped,
    calls,
    async addItem(text: string, slot: string) {
      if (options.throwRare && text.includes("Rarity: Rare")) {
        throw new Error("cannot parse rare");
      }
      const dps = options.dpsFor ? options.dpsFor(text, slot, index) : 100 + index * 10;
      index += 1;
      currentDps = dps;
      calls.push({ slot, text, dps });
      equipped[slot] = text;
      return { id: index };
    },
    async getStats() {
      return {
        TotalDPS: currentDps,
        TotalEHP: 1000,
        Str: 500,
        Dex: 500,
        Int: 500,
        ...(options.stats ?? {}),
      };
    },
  };
}

const args = () => ({
  data,
  policy,
  ilvl: 80,
  effort: "league-start" as const,
  seed: 11,
});

beforeAll(async () => {
  data = await loadPoe2Data();
});

test("metric prefers both damage and survivability", () => {
  expect(metric(0, 0)).toBe(0);
  expect(metric(1000, 1000)).toBeGreaterThan(metric(900, 1000));
  expect(metric(1000, 2000)).toBeGreaterThan(metric(1000, 1000));
});

test("equips the best measured candidate for every requested slot", async () => {
  const lua = fakeLua({ dpsFor: (text, _slot, index) => (text.length % 7) * 1000 + index });
  const outcomes = await optimizeGear({
    ...args(),
    lua,
    slotBases: { Helmet: "Avian Mask", "Body Armour": "Steel Plate", "Ring 1": "Amethyst Ring" },
  });

  expect(outcomes.map((outcome) => outcome.slot).sort()).toEqual(
    ["Body Armour", "Helmet", "Ring 1"].sort(),
  );
  for (const outcome of outcomes) {
    const slotCalls = lua.calls.filter((call) => call.slot === outcome.slot);
    const best = slotCalls.reduce((a, b) => (b.dps > a.dps ? b : a));
    expect(lua.equipped[outcome.slot]).toBe(best.text);
    expect(outcome.item).not.toBeNull();
  }
});

test("falls back to a white base when every rare is rejected", async () => {
  const lua = fakeLua({ throwRare: true });
  const outcomes = await optimizeGear({ ...args(), lua, slotBases: { Helmet: "Avian Mask" } });
  expect(outcomes[0].item?.rarity).toBe("Normal");
  expect(outcomes[0].rejected.length).toBeGreaterThan(0);
  expect(lua.equipped.Helmet).toContain("Rarity: Normal");
});

test("all ten slots are processed in canonical order when every base is given", async () => {  const bases: Record<string, string> = {
    Helmet: "Avian Mask",
    "Body Armour": "Steel Plate",
    Gloves: "Burnished Gauntlets",
    Boots: "Bronze Greaves",
    Belt: "Heavy Belt",
    Amulet: "Amber Amulet",
    "Ring 1": "Amethyst Ring",
    "Ring 2": "Amethyst Ring",
    "Weapon 1": "Shortsword",
    "Weapon 2": "Shortsword",
  };
  const unknown = Object.values(bases).filter((name) => !data.bases[name]);
  expect(unknown).toEqual([]);
  const lua = fakeLua();
  const outcomes = await optimizeGear({ ...args(), lua, slotBases: bases });
  expect(outcomes).toHaveLength(GEAR_SLOTS.length);
  expect(outcomes.map((outcome) => outcome.slot)).toEqual([...GEAR_SLOTS]);
});

test("a base whose requirements are unmet is not equipped", async () => {
  const lua = fakeLua({ stats: { Str: 1, Dex: 1, Int: 1 } });
  const outcomes = await optimizeGear({ ...args(), lua, slotBases: { "Body Armour": "Steel Plate" } });
  expect(outcomes[0].item).toBeNull();
  expect(outcomes[0].rejected.join(" ")).toMatch(/base .*Str/);
});

test("the same seed equips the same items", async () => {
  const bases = { Helmet: "Avian Mask", "Ring 1": "Amethyst Ring" };
  const first = fakeLua();
  const second = fakeLua();
  await optimizeGear({ ...args(), lua: first, slotBases: bases });
  await optimizeGear({ ...args(), lua: second, slotBases: bases });
  expect(first.equipped).toEqual(second.equipped);
});

test("a resist-capped item scores above an uncapped one at equal DPS/EHP", () => {
  const capped = scoreStats({ TotalDPS: 1000, TotalEHP: 2000, FireResist: 75, ColdResist: 75, LightningResist: 75 });
  const uncapped = scoreStats({ TotalDPS: 1000, TotalEHP: 2000, FireResist: 40, ColdResist: 75, LightningResist: 75 });
  expect(capped).toBeGreaterThan(uncapped);
});

test("a measured unique is reported as a unique, not as a white base", async () => {
  const lua = fakeLua();
  const outcomes = await optimizeGear({
    ...args(),
    lua,
    slotBases: { Amulet: "Amber Amulet" },
    uniqueCandidates: {
      Amulet: [{ name: "The Anvil", baseName: "Bloodstone Amulet", variant: "Current", text: "The Anvil\nBloodstone Amulet\n+10 to Strength" }],
    },
  });
  expect(outcomes[0].unique?.name).toBe("The Anvil");
});

test("a rune PoB2 cannot parse falls back to the same rare without runes", async () => {
  const lua = fakeLua();
  lua.parseItem = async (text: string) => ({ unparsed: text.includes("Rune:") ? ["unsupported rune"] : [] });
  const outcomes = await optimizeGear({ ...args(), lua, slotBases: { "Weapon 1": "Shortsword" } });
  expect(outcomes[0].item?.rarity).toBe("Rare");
  expect(outcomes[0].item?.runes).toEqual([]);
});
