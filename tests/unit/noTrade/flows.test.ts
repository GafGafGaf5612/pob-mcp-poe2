import { loadPoe2Data, type Poe2Data } from "../../../src/services/noTrade/data";
import { runNoTrade, type FlowLua } from "../../../src/services/noTrade/flows";
import type { Tree05Snapshot } from "../../../src/data/tree05.generated";
import type { NoTradePolicy } from "../../../src/services/noTrade/policy";

let data: Poe2Data;

const policy: NoTradePolicy = {
  excludedBaseTags: [],
  leagueEssenceTypes: ["Abyss", "Breach", "Delirium", "Horror", "Hysteria", "Insanity"],
  hiddenBasesExcluded: true,
  runesAvailable: true,
};

const tree: Tree05Snapshot = {
  nodes: {
    "1": { id: 1, name: "Test Start", classesStart: ["Ranger"], stats: [], connections: [{ id: 2 }] },
    "2": { id: 2, name: "Life", stats: ["+10 to maximum Life"], connections: [{ id: 1 }] },
  },
  classes: { "1": { id: 1, name: "Ranger", integerId: 2 } },
  groups: {},
};

interface Calls {
  order: string[];
  saved?: string;
  equipped: Record<string, string>;
}

function fakeFlow(options: {
  items?: Array<{ slot: string; baseName?: string }>;
  stats?: Record<string, number>;
} = {}): FlowLua & { calls: Calls } {
  const order: string[] = [];
  const equipped: Record<string, string> = {};
  let dps = options.stats?.TotalDPS ?? 1000;
  const calls: Calls = { order, equipped };
  return {
    calls,
    async loadBuildXml() {
      order.push("loadBuildXml");
      return {};
    },
    async newBuild() {
      order.push("newBuild");
      return {};
    },
    async setLevel() {
      order.push("setLevel");
    },
    async createSocketGroup() {
      order.push("createSocketGroup");
      return { index: 1 };
    },
    async addGem() {
      order.push("addGem");
      return { gemIndex: 1 };
    },
    async getItems() {
      return options.items ?? [];
    },
    async addItem(text: string, slot: string) {
      order.push(`addItem:${slot}`);
      equipped[slot] = text;
      return { id: Object.keys(equipped).length };
    },
    async getStats() {
      return {
        TotalDPS: dps,
        TotalEHP: 1000,
        Life: 1000,
        Str: 500,
        Dex: 500,
        Int: 500,
        ...(options.stats ?? {}),
      };
    },
    async getTree() {
      return { pointsBudget: 2, commonPointsUsed: 1, nodes: [1], ascendancyPointsMax: 0 };
    },
    async calcWith(params) {
      const added = params.addNodes ?? [];
      return {
        output: { TotalDPS: dps + added.length * 100, TotalEHP: 1000 },
        base: { TotalDPS: dps, TotalEHP: 1000 },
      };
    },
    async updateTreeDelta(params) {
      order.push("updateTreeDelta");
      return { tree: { nodes: [1, ...(params.addNodes ?? [])] } };
    },
    async saveBuild(filePath: string) {
      order.push("saveBuild");
      calls.saved = filePath;
      return { path: filePath, size: 1 };
    },
  };
}

const args = () => ({
  data,
  policy,
  level: 90,
  effort: "league-start" as const,
  uniquePolicy: "none" as const,
  detail: false,
  seed: 5,
  buildDir: "builds/2026-12-02_notrade-mode",
  saveName: "test-notrade.xml",
  tree,
});

beforeAll(async () => {
  data = await loadPoe2Data();
});

test("regear equips all ten slots and never keeps a traded item", async () => {
  const items = [
    { slot: "Helmet", baseName: "Avian Mask" },
    { slot: "Body Armour", baseName: "Steel Plate" },
    { slot: "Gloves", baseName: "Burnished Gauntlets" },
    { slot: "Boots", baseName: "Bronze Greaves" },
    { slot: "Belt", baseName: "Heavy Belt" },
    { slot: "Amulet", baseName: "Amber Amulet" },
    { slot: "Ring 1", baseName: "Amethyst Ring" },
    { slot: "Ring 2", baseName: "Amethyst Ring" },
    { slot: "Weapon 1", baseName: "Shortsword" },
    { slot: "Weapon 2", baseName: "Shortsword" },
  ];
  const lua = fakeFlow({ items, stats: { TotalDPS: 5000 } });
  const result = await runNoTrade({
    ...args(),
    mode: "regear",
    buildName: "reference.xml",
    lua,
    readBuildXml: async () => "<PathOfBuilding2 />",
  });

  expect(result.slots).toHaveLength(10);
  expect(Object.values(lua.calls.equipped)).not.toContain("Traded");
  expect(lua.calls.saved?.replace(/\\/g, "/")).toContain("builds/2026-12-02_notrade-mode/test-notrade.xml");
  expect(result.stats.original.dps).toBe(5000);
});

test("assemble creates the build, gems and tree before gearing", async () => {
  const lua = fakeFlow();
  const result = await runNoTrade({
    ...args(),
    mode: "assemble",
    className: "Ranger",
    ascendancy: "Deadeye",
    primarySkill: "Lightning Arrow",
    weaponBase: "Composite Bow",
    lua,
  });

  const head = lua.calls.order.slice(0, 4);
  expect(head).toEqual(["newBuild", "setLevel", "createSocketGroup", "addGem"]);
  expect(lua.calls.order).toContain("updateTreeDelta");
  expect(result.grow?.nodes).toContain(1);
  expect(result.slots.length).toBeGreaterThan(0);
});

test("regear without build_name fails before touching the bridge", async () => {
  const lua = fakeFlow();
  await expect(
    runNoTrade({ ...args(), mode: "regear", lua, readBuildXml: async () => "" }),
  ).rejects.toThrow(/build_name/);
});

test("an unknown weapon_base fails with the base name and an example", async () => {
  const lua = fakeFlow();
  await expect(
    runNoTrade({ ...args(), mode: "assemble", className: "Ranger", primarySkill: "Lightning Arrow", weaponBase: "Bow", lua }),
  ).rejects.toThrow(/weapon_base Bow.*base name/i);
});

test("slots whose base could not be resolved are reported as empty, not omitted", async () => {
  const lua = fakeFlow({ items: [{ slot: "Helmet", baseName: "Avian Mask" }] });
  const result = await runNoTrade({
    ...args(),
    mode: "regear",
    buildName: "reference.xml",
    lua,
    readBuildXml: async () => "<PathOfBuilding2 />",
  });
  const weapon = result.slots.find((slot) => slot.slot === "Weapon 1");
  expect(weapon).toBeDefined();
  expect(weapon?.item).toBeNull();
  expect(weapon?.rejected.join(" ")).toMatch(/no base/i);
});
