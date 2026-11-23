import { TreeService } from "../../../src/services/treeService";
import { handleConnectNodes, handleFindPath, handleGetNearbyNodes } from "../../../src/handlers/treeHandlers";

const ANCHOR = 1773; // "Ailment Effect and Duration", adjacent to Wasting
const TARGET = 51213; // "Wasting"
const CLASS_START = 47175; // "MARAUDER" start node

function context() {
  const treeService = new TreeService({} as never);
  const buildService = {
    readBuild: async () => {
      throw new Error("no build file");
    },
    getActiveSpec: () => null,
    parseAllocatedNodes: () => [],
    extractBuildVersion: () => "Unknown",
  };
  return {
    buildService,
    treeService,
    getLuaClient: () => ({
      getTree: async () => ({ nodes: [ANCHOR], treeVersion: "0_5" }),
    }),
    ensureLuaClient: async () => {},
  };
}

describe("PoE2 0_5 tree handlers", () => {
  test("get_nearby_nodes finds a 0_5 notable from the allocated frontier", async () => {
    const result = await handleGetNearbyNodes(context() as never, undefined, 1, "Wasting");
    const text = result.content[0].text;
    expect(text).toContain("Wasting [51213]");
    expect(text).toContain("Distance 1");
  });

  test("find_path_to_node routes through 0_5 nodes", async () => {
    const result = await handleFindPath(context() as never, undefined, String(TARGET));
    const text = result.content[0].text;
    expect(text).toContain("Shortest Path");
    expect(text).toContain("Total Cost: 1");
    expect(text).toContain("Wasting [51213]");
  });

  test("nearby and pathing do not cross class starts or foreign ascendancies", async () => {
    const service = new TreeService({} as never);
    const tree = await service.getTreeData("0_5");
    const nearby = service.findNearbyNodes(new Set(["50459"]), tree, 3);
    expect(nearby.every((entry) =>
      !entry.node.classesStart?.length &&
      !entry.node.isAscendancyStart &&
      !entry.node.ascendancyName,
    )).toBe(true);
    expect(service.findShortestPaths(new Set(["50459"]), "3987", tree)).toHaveLength(0);
  });

  test("connect_nodes rejects a class start as a target", async () => {
    const result = await handleConnectNodes(context() as never, undefined, [String(CLASS_START)], false);
    expect((result as { isError?: boolean }).isError).toBe(true);
    expect(result.content[0].text).toContain("Class start");
  });
});
