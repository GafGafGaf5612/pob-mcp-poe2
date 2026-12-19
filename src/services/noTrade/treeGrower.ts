/**
 * Greedy PoE2 tree grower for `assemble`.
 *
 * Starts at the class start node, expands one connected node at a time, and
 * measures each candidate with the non-mutating `calc_with` path before
 * committing the winner with `update_tree_delta`. The budget comes from PoB2's
 * own `TreeState`, not from a constant.
 */
import { type Tree05Node, type Tree05Snapshot } from "../../data/tree05.generated.js";
import { TREE10 } from "../../data/tree10.generated.js";

export interface TreeLua {
  getTree(): Promise<{
    pointsBudget?: number;
    commonPointsUsed?: number;
    ascendancyPointsUsed?: number;
    ascendancyPointsMax?: number;
    nodes?: Array<number | string>;
  }>;
  getStats(fields?: string[]): Promise<Record<string, number | string>>;
  calcWith(params: { addNodes?: Array<number | string> }): Promise<{
    output: Record<string, number | string>;
    base: Record<string, number | string>;
  }>;
  updateTreeDelta(params: { addNodes?: Array<number | string> }): Promise<{
    tree: { nodes?: Array<number | string> };
  }>;
}

export interface GrowArgs {
  lua: TreeLua;
  tree?: Tree05Snapshot;
  className?: string;
  classId?: number;
  ascendancy?: string;
  skillTags?: string[];
  maxMeasuredPerStep?: number;
  maxSteps?: number;
  minGain?: number;
  budget?: number;
  requiredAttributes?: { str?: number; dex?: number; int?: number };
  log?: (line: string) => void;
}

export interface GrowStep {
  node: number | string;
  gain: number;
}

export interface GrowResult {
  nodes: Array<number | string>;
  steps: GrowStep[];
  stoppedBecause: "budget" | "no-candidate" | "min-gain" | "max-steps";
}

const num = (value: number | string | undefined): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const score = (stats: Record<string, number | string>): number => {
  const dps = num(stats.TotalDPS) || num(stats.CombinedDPS);
  const ehp = num(stats.TotalEHP);
  if (dps <= 0 && ehp <= 0) return 0;
  return Math.log(Math.max(1, dps)) + 0.5 * Math.log(Math.max(1, ehp));
};

function relevance(node: Tree05Node, skillTags: string[]): number {
  let value = 0;
  const lowerTags = skillTags.map((tag) => tag.toLowerCase());
  for (const stat of node.stats ?? []) {
    const text = stat.toLowerCase();
    if (/life|resistance|armour|evasion|energy shield/.test(text)) value += 2;
    if (/damage|attack|spell|critical|speed|minion/.test(text)) value += 1;
    if (lowerTags.some((tag) => tag.length > 2 && text.includes(tag))) value += 1;
  }
  return value;
}

type Adjacency = Map<string, string[]>;

function buildAdjacency(tree: Tree05Snapshot): Adjacency {
  const adjacency: Adjacency = new Map();
  const link = (from: string, to: string) => {
    const list = adjacency.get(from);
    if (list) {
      if (!list.includes(to)) list.push(to);
    } else {
      adjacency.set(from, [to]);
    }
  };
  for (const [id, node] of Object.entries(tree.nodes)) {
    for (const connection of node.connections ?? []) {
      link(id, String(connection.id));
      link(String(connection.id), id);
    }
  }
  return adjacency;
}

function frontier(
  allocated: Set<string>,
  tree: Tree05Snapshot,
  adjacency: Adjacency,
  predicate: (node: Tree05Node) => boolean,
): Tree05Node[] {
  const result: Tree05Node[] = [];
  const seen = new Set<string>();
  for (const id of allocated) {
    for (const neighbour of adjacency.get(id) ?? []) {
      if (allocated.has(neighbour) || seen.has(neighbour)) continue;
      const candidate = tree.nodes[neighbour];
      if (!candidate || candidate.isOnlyImage || candidate.isGrantedPassive) continue;
      if (!predicate(candidate)) continue;
      seen.add(neighbour);
      result.push(candidate);
    }
  }
  return result;
}

function pathTo(
  allocated: Set<string>,
  tree: Tree05Snapshot,
  adjacency: Adjacency,
  predicate: (node: Tree05Node) => boolean,
): Array<number | string> | null {
  const previous = new Map<string, string>();
  const queue: string[] = [];
  for (const id of allocated) {
    for (const neighbour of adjacency.get(id) ?? []) {
      if (allocated.has(neighbour) || previous.has(neighbour)) continue;
      previous.set(neighbour, id);
      queue.push(neighbour);
    }
  }
  while (queue.length > 0) {
    const key = queue.shift() as string;
    const node = tree.nodes[key];
    if (!node) continue;
    if (predicate(node)) {
      const path: Array<number | string> = [];
      let current: string | undefined = key;
      while (current && !allocated.has(current)) {
        path.push(Number(current));
        current = previous.get(current);
      }
      return path.reverse();
    }
    for (const neighbour of adjacency.get(key) ?? []) {
      if (allocated.has(neighbour) || previous.has(neighbour)) continue;
      previous.set(neighbour, key);
      queue.push(neighbour);
    }
  }
  return null;
}

function startNode(
  tree: Tree05Snapshot,
  className: string | undefined,
  classId: number | undefined,
): Tree05Node | undefined {
  const resolvedName = className ?? (classId !== undefined ? tree.classes[String(classId)]?.name : undefined);
  return Object.values(tree.nodes).find((node) =>
    resolvedName
      ? (node.classesStart ?? []).some((name) => name.toLowerCase() === resolvedName.toLowerCase())
      : (node.classesStart ?? []).length > 0,
  );
}

export async function growTree(args: GrowArgs): Promise<GrowResult> {
  const tree = args.tree ?? TREE10;
  const lua = args.lua;
  const maxMeasured = args.maxMeasuredPerStep ?? 40;
  const maxSteps = args.maxSteps ?? 200;
  const minGain = args.minGain ?? 0.002;
  const skillTags = args.skillTags ?? [];

  const live = await lua.getTree();
  const allocated = new Set((live.nodes ?? []).map(String));
  const adjacency = buildAdjacency(tree);
  const budget = args.budget ?? live.pointsBudget ?? 122;
  let used = live.commonPointsUsed ?? allocated.size;
  const steps: GrowStep[] = [];

  if (allocated.size === 0) {
    const start = startNode(tree, args.className, args.classId);
    if (!start) return { nodes: [], steps, stoppedBecause: "no-candidate" };
    await lua.updateTreeDelta({ addNodes: [start.id] });
    allocated.add(String(start.id));
    used += 1;
  }

  let stoppedBecause: GrowResult["stoppedBecause"] = "budget";
  const commonCounter = { used };
  const commit = async (id: number | string): Promise<void> => {
    const committed = await lua.updateTreeDelta({ addNodes: [id] });
    allocated.clear();
    for (const nodeId of committed.tree.nodes ?? []) allocated.add(String(nodeId));
    if (allocated.size === 0) allocated.add(String(id));
  };

  const ATTRS = {
    str: { field: "Str", name: "Strength" },
    dex: { field: "Dex", name: "Dexterity" },
    int: { field: "Int", name: "Intelligence" },
  } as const;

  if (args.requiredAttributes) {
    const required = args.requiredAttributes;
    while (commonCounter.used < budget) {
      const stats = await lua.getStats(["Str", "Dex", "Int"]);
      const missing = (["str", "dex", "int"] as const).filter(
        (key) => (required[key] ?? 0) > num(stats[ATTRS[key].field]),
      );
      if (missing.length === 0) break;
      const grants = (node: Tree05Node): number =>
        missing.reduce((sum, key) => {
          const pattern = new RegExp(`to ${ATTRS[key].name}`);
          return sum + (node.stats ?? []).filter((stat) => pattern.test(stat)).length;
        }, 0);
      const path = pathTo(allocated, tree, adjacency, (node) => !node.ascendancyName && grants(node) > 0);
      if (!path || path.length === 0) {
        args.log?.(`tree: no attribute node reachable for ${missing.join(", ")}`);
        break;
      }
      for (const nodeId of path) {
        if (commonCounter.used >= budget) break;
        await commit(nodeId);
        const node = tree.nodes[String(nodeId)];
        commonCounter.used += node?.isFreeAllocate ? 0 : 1;
        steps.push({ node: nodeId, gain: 0 });
        args.log?.(`tree: +${nodeId} (${node?.name ?? "unnamed"}) for ${missing.join(", ")}`);
      }
    }
  }

  const growOnce = async (
    predicate: (node: Tree05Node) => boolean,
    limit: number,
    counter: { used: number },
  ): Promise<GrowResult["stoppedBecause"]> => {
    for (;;) {
      if (counter.used >= limit) return "budget";
      if (steps.length >= maxSteps) return "max-steps";
      const candidates = frontier(allocated, tree, adjacency, predicate);
      if (candidates.length === 0) return "no-candidate";
      const ranked = candidates
        .map((node) => ({ node, weight: relevance(node, skillTags) }))
        .filter((entry) => entry.weight > 0)
        .sort((a, b) => b.weight - a.weight)
        .slice(0, maxMeasured);
      if (ranked.length === 0) return "min-gain";

      let best: { node: Tree05Node; gain: number } | undefined;
      for (const entry of ranked) {
        const measured = await lua.calcWith({ addNodes: [entry.node.id] });
        const gain = score(measured.output) - score(measured.base);
        if (!best || gain > best.gain) best = { node: entry.node, gain };
      }
      if (!best || best.gain < minGain) return "min-gain";

      await commit(best.node.id);
      counter.used += best.node.isFreeAllocate ? 0 : 1;
      steps.push({ node: best.node.id, gain: best.gain });
      args.log?.(`tree: +${best.node.id} (${best.node.name ?? "unnamed"}) gain ${best.gain.toFixed(4)}`);
    }
  };

  stoppedBecause = await growOnce((node) => !node.ascendancyName, budget, commonCounter);

  if (args.ascendancy) {
    const ascendStart = Object.values(tree.nodes).find(
      (node) => node.isAscendancyStart && node.ascendancyName === args.ascendancy,
    );
    if (ascendStart && !allocated.has(String(ascendStart.id))) {
      const committed = await lua.updateTreeDelta({ addNodes: [ascendStart.id] });
      allocated.clear();
      for (const id of committed.tree.nodes ?? []) allocated.add(String(id));
      if (allocated.size === 0) allocated.add(String(ascendStart.id));
    }    await growOnce(
      (node) => node.ascendancyName === args.ascendancy,
      live.ascendancyPointsMax ?? 8,
      { used: live.ascendancyPointsUsed ?? 0 },
    );
  }

  return { nodes: [...allocated].map((id) => Number(id)).sort((a, b) => a - b), steps, stoppedBecause };
}
