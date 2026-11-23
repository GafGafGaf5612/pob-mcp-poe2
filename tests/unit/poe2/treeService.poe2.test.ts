import { TreeService } from "../../../src/services/treeService";

describe("TreeService on the PoE2 0_5 tree", () => {
  test("reads the snapshot with PoB2 node ids, class starts and stats", async () => {
    const service = new TreeService({} as never);
    const tree = await service.getTreeData("0_5");

    expect(tree.nodes.size).toBe(4912);

    const vicio = tree.nodes.get("65193");
    expect(vicio?.name).toBe("Viciousness");
    expect(vicio?.stats?.length).toBe(2);
    expect(vicio?.out?.length).toBeGreaterThan(0);

    const ranger = Object.values(tree.classes ?? {}).find((entry) => entry.name === "Ranger");
    expect(ranger?.integerId).toBe(2);
    expect(ranger?.startNodeId).toBe(50459);
  });
});
