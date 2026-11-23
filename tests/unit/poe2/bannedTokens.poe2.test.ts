import { TreeService } from "../../../src/services/treeService";
import { handleFindPath, handleGetNearbyNodes } from "../../../src/handlers/treeHandlers";
import { handleOptimizeSkillLinks } from "../../../src/handlers/advancedOptimizationHandlers";

function treeContext() {
  const treeService = new TreeService({} as never);
  return {
    buildService: {
      readBuild: async () => {
        throw new Error("no build file");
      },
      getActiveSpec: () => null,
      parseAllocatedNodes: () => [],
      extractBuildVersion: () => "Unknown",
    },
    treeService,
    getLuaClient: () => ({
      getTree: async () => ({ nodes: [1773], treeVersion: "0_5" }),
    }),
  };
}

const BANNED = [/\boils?\b/i, /cluster jewel/i, /\blinks?\b/i, /\bbandits?\b/i, /pantheon/i];

describe("PoE2 tree output has no PoE1 vocabulary", () => {
  test("nearby and path text avoid oils, cluster jewels, links, bandits and pantheon", async () => {
    const nearby = await handleGetNearbyNodes(treeContext() as never, undefined, 1, "Wasting");
    const path = await handleFindPath(treeContext() as never, undefined, "51213");
    for (const text of [nearby.content[0].text, path.content[0].text]) {
      for (const banned of BANNED) expect(text).not.toMatch(banned);
    }
  });

  test("skill-group optimization says support slots, not links", async () => {
    const luaClient = {
      getSkills: async () => ({
        mainSocketGroup: 1,
        groups: [{
          index: 1,
          label: "",
          slot: "Weapon 1",
          enabled: true,
          gems: [{ name: "Crossbow Shot" }, { name: "Ammo Conservation II" }],
        }],
      }),
      getTree: async () => ({ classId: 9 }),
      getStats: async () => ({ TotalDPS: 1000, Life: 2000 }),
    };
    const result = await handleOptimizeSkillLinks({
      buildService: {} as never,
      pobDirectory: ".",
      getLuaClient: () => luaClient as never,
      ensureLuaClient: async () => {},
    } as never, undefined);
    const text = result.content[0].text;
    for (const banned of BANNED) expect(text).not.toMatch(banned);
  });
});
