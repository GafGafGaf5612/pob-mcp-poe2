import type { Tree05Snapshot } from "../../../src/data/tree05.generated";
import {
  growTree,
  type TreeLua,
} from "../../../src/services/noTrade/treeGrower";

const tree: Tree05Snapshot = {
  nodes: {
    "1": { id: 1, name: "Test Start", classesStart: ["Test"], stats: [], connections: [{ id: 2 }] },
    "2": { id: 2, name: "Life", stats: ["+10 to maximum Life"], connections: [{ id: 1 }, { id: 3 }] },
    "3": { id: 3, name: "Damage", stats: ["20% increased Damage"], connections: [{ id: 2 }, { id: 4 }] },
    "4": { id: 4, name: "More Life", stats: ["+20 to maximum Life"], connections: [{ id: 3 }, { id: 5 }] },
    "5": { id: 5, name: "Dex", stats: ["+5 to Dexterity"], connections: [{ id: 4 }] },
    "10": { id: 10, name: "Asc Start", isAscendancyStart: true, ascendancyName: "Asc", connections: [{ id: 11 }] },
    "11": { id: 11, name: "Asc Damage", ascendancyName: "Asc", stats: ["20% increased Damage"], connections: [{ id: 10 }, { id: 12 }] },
    "12": { id: 12, name: "Asc Life", ascendancyName: "Asc", stats: ["+10 to maximum Life"], connections: [{ id: 11 }] },
  },
  classes: { "1": { id: 1, name: "Test", integerId: 1 } },
  groups: {},
};

interface Fake extends TreeLua {
  committed: Array<number | string>;
  measured: Array<Array<number | string>>;
}

function fakeLua(dpsById: Record<string, number>, budget = 3): Fake {
  const committed: Array<number | string> = [];
  const measured: Array<Array<number | string>> = [];
  const dpsFor = (ids: Array<number | string> = []) =>
    ids.reduce<number>((sum, id) => sum + (dpsById[String(id)] ?? 0), 100);
  return {
    committed,
    measured,
    async getTree() {
      return { pointsBudget: budget, commonPointsUsed: committed.length, nodes: [...committed] };
    },
    async getStats() {
      const dex = 10 + (committed.includes(5) ? 5 : 0);
      return { Str: 10, Dex: dex, Int: 10 };
    },
    async calcWith(params) {
      const added = params.addNodes ?? [];
      measured.push(added);
      return {
        output: { TotalDPS: dpsFor([...committed, ...added]), TotalEHP: 1000 },
        base: { TotalDPS: dpsFor(committed), TotalEHP: 1000 },
      };
    },
    async updateTreeDelta(params) {
      for (const id of params.addNodes ?? []) committed.push(id);
      return { tree: { nodes: [...committed] } };
    },
  };
}

test("allocates only connected nodes, best gain first, and stops at the budget", async () => {
  const lua = fakeLua({ "2": 50, "3": 400, "4": 10 }, 3);
  const result = await growTree({
    lua,
    tree,
    className: "Test",
    classId: 1,
    maxSteps: 10,
  });
  expect(result.nodes).toEqual([1, 2, 3]);
  expect(result.stoppedBecause).toBe("budget");
});

test("never allocates the same node twice and every step is adjacent", async () => {
  const lua = fakeLua({ "2": 50, "3": 400, "4": 10 }, 4);
  const result = await growTree({ lua, tree, className: "Test", classId: 1, maxSteps: 10 });
  expect(new Set(result.nodes).size).toBe(result.nodes.length);
  const edges = new Set(["1-2", "2-3", "3-4"]);
  const sorted = [...result.nodes].map(Number).sort((a, b) => a - b);
  for (let index = 1; index < sorted.length; index++) {
    expect(edges.has(`${sorted[index - 1]}-${sorted[index]}`)).toBe(true);
  }
});

test("measures no more than maxMeasuredPerStep candidates per step", async () => {
  const lua = fakeLua({ "2": 50, "3": 400, "4": 10 }, 4);
  await growTree({ lua, tree, className: "Test", classId: 1, maxMeasuredPerStep: 1, maxSteps: 10 });
  const maxStep = Math.max(...lua.measured.map((batch) => batch.length));
  expect(maxStep).toBeLessThanOrEqual(1);
});

test("stops when no candidate improves the metric", async () => {
  const lua = fakeLua({ "2": 0, "3": 0, "4": 0 }, 5);
  const result = await growTree({ lua, tree, className: "Test", classId: 1, minGain: 0.001, maxSteps: 10 });
  expect(result.stoppedBecause).toBe("min-gain");
  expect(result.nodes).toEqual([1]);
});

test("allocates ascendancy nodes from the chosen ascendancy start", async () => {
  const lua = fakeLua({ "2": 50, "3": 400, "4": 10, "11": 900, "12": 20 }, 3);
  const result = await growTree({
    lua,
    tree,
    className: "Test",
    classId: 1,
    ascendancy: "Asc",
    maxSteps: 10,
  });
  expect(result.nodes).toEqual(expect.arrayContaining([10, 11]));
  expect(result.steps.some((step) => step.node === 11)).toBe(true);
});

test("allocates attribute nodes until a requirement is met even with zero dps gain", async () => {
  const lua = fakeLua({ "2": 0, "3": 0, "4": 0, "5": 0 }, 6);
  const result = await growTree({
    lua,
    tree,
    className: "Test",
    classId: 1,
    requiredAttributes: { dex: 15 },
    minGain: 1000,
    maxSteps: 10,
  });
  expect(result.nodes).toContain(5);
});
