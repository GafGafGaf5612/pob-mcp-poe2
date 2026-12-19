import { TreeService } from "../../../src/services/treeService";

describe("TreeService on the PoE2 0_5 tree", () => {
  test("reads the snapshot with PoB2 node ids, class starts and stats", async () => {
    const service = new TreeService({} as never);
    const tree = await service.getTreeData("0_5");

    expect(tree.nodes.size).toBe(4914);

    const tree10 = await service.getTreeData("1_0");
    expect(tree10.nodes.size).toBe(5422);
    expect(tree10.nodes.get("65193")?.name).toBe("Viciousness");

    const vicio = tree.nodes.get("65193");
    expect(vicio?.name).toBe("Viciousness");
    expect(vicio?.stats?.length).toBe(2);
    expect(vicio?.out?.length).toBeGreaterThan(0);

    const ranger = Object.values(tree.classes ?? {}).find((entry) => entry.name === "Ranger");
    expect(ranger?.integerId).toBe(2);
    expect(ranger?.startNodeId).toBe(50459);
  });

  test("uses the PoE2 common-point budget, not the PoE1 level formula", () => {
    const service = new TreeService({} as never);
    const build = {
      Build: { level: "93" },
      Tree: {
        WeaponSet1: { nodes: "1,2" },
        WeaponSet2: { nodes: "1,2" },
        Spec: {
          treeVersion: "0_5",
          nodes: "1,2,3,4",
        },
      },
    } as never;
    const points = service.calculatePassivePoints(build, 4);
    expect(points.total).toBe(2);
    expect(points.available).toBe(123);
  });
});
