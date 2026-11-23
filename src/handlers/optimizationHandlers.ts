import { toFiniteNumber, type PoBLuaApiClient, type SearchedNode, type TreeState } from "../pobLuaBridge.js";
import { noteIgnoredError } from '../utils/errorHandling.js';
import type { BuildService } from "../services/buildService.js";
import type { TreeService } from "../services/treeService.js";
import type { OptimizationConstraints } from "../types/optimization.js";
import type { PassiveTreeData, PassiveTreeNode } from "../types.js";
import {
  DEFENSIVE_STAT_FIELDS,
  analyzeDefenses,
  formatDefensiveAnalysis,
  formatResistanceSweep,
} from "../defensiveAnalyzer.js";
import { runResistanceSweep } from "../services/resistanceSweep.js";
import { wrapHandler } from "../utils/errorHandling.js";
import { resolveBuildFile } from "../utils/pathSanitizer.js";
import { loadBuildIfDifferent, readNamedBuild } from "../utils/namedBuild.js";
import { checkPointBudget } from "../services/pointBudget.js";

/** PoB's blank level 1 character: 60 Life, no Energy Shield, no Ward. */
const BLANK_CHARACTER_POOL = 60;

interface OptimizationHandlerContext {
  buildService: BuildService;
  treeService: TreeService;
  pobDirectory: string;
  getLuaClient: () => PoBLuaApiClient | null;
  ensureLuaClient: () => Promise<void>;
}

function pointBudgetFor(tree: TreeState) {
  const pointsBudget = tree.pointsBudget ?? 123;
  const commonPointsUsed = tree.commonPointsUsed ?? (tree.nodes?.length ?? 0);
  return {
    pointsBudget,
    commonPointsUsed,
    ...checkPointBudget({
      commonPointsUsed,
      pointsBudget,
      ascendancyPointsUsed: tree.ascendancyPointsUsed ?? 0,
      secondaryAscendancyPointsUsed: tree.secondaryAscendancyPointsUsed ?? 0,
      ascendancyPointsMax: tree.ascendancyPointsMax,
      secondaryAscendancyPointsMax: tree.secondaryAscendancyPointsMax,
    }),
  };
}

function formatBudgetLine(tree: TreeState): string {
  const budget = pointBudgetFor(tree);
  return `Point budget: ${budget.commonPointsUsed}/${budget.pointsBudget} common (${budget.spare} spare), ` +
    `${tree.ascendancyPointsUsed ?? 0}/${tree.ascendancyPointsMax ?? 8} ascendancy` +
    (budget.legal ? "" : ` — ${budget.warnings.join("; ")}`);
}

function formatChange(before: number, after: number): string {
  if (before === 0) return `${Math.round(after)}`;
  const pct = ((after - before) / before) * 100;
  return `${Math.round(before)} → ${Math.round(after)} (${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%)`;
}

async function measureAllocation(
  luaClient: PoBLuaApiClient,
  pathIds: string[],
): Promise<{ dps: string; ehp: string; dpsDelta: number; ehpDelta: number } | null> {
  try {
    const { base, output } = await luaClient.calcWith({ addNodes: pathIds.map(Number) });
    const dpsBefore = toFiniteNumber(base.CombinedDPS) ?? toFiniteNumber(base.TotalDPS) ?? 0;
    const dpsAfter = toFiniteNumber(output.CombinedDPS) ?? toFiniteNumber(output.TotalDPS) ?? 0;
    const ehpBefore = toFiniteNumber(base.TotalEHP) ?? 0;
    const ehpAfter = toFiniteNumber(output.TotalEHP) ?? 0;
    return {
      dps: formatChange(dpsBefore, dpsAfter),
      ehp: formatChange(ehpBefore, ehpAfter),
      dpsDelta: dpsAfter - dpsBefore,
      ehpDelta: ehpAfter - ehpBefore,
    };
  } catch {
    return null;
  }
}

export async function handleAnalyzeDefenses(
  context: OptimizationHandlerContext,
  buildName?: string,
  sweepResistances?: boolean
) {
  return wrapHandler('analyze defenses', async () => {
    if (!buildName) {
      throw new Error('build_name is required. Please specify which build to analyze.');
    }

    await context.ensureLuaClient();

    const luaClient = context.getLuaClient();
    if (!luaClient) {
      throw new Error('Lua client not initialized.');
    }

    // Only reload from disk if a different build (or no build) is currently loaded.
    // If the same build is already loaded, preserve the current spec/item set selection.
    await loadBuildIfDifferent(luaClient, buildName, context.pobDirectory);

    // Ask for the fields by name: the default set carries no *MaximumHitTaken,
    // so the binding damage type is missing from a bare getStats().
    const stats = await luaClient.getStats([...DEFENSIVE_STAT_FIELDS]);

    // Chaos Inoculation sets Life to 1 and carries the pool as Energy Shield.
    const effectivePool = (toFiniteNumber(stats.Life) ?? 0) + (toFiniteNumber(stats.EnergyShield) ?? 0) + (toFiniteNumber(stats.Ward) ?? 0);
    if (effectivePool <= BLANK_CHARACTER_POOL) {
      throw new Error(
        `Build "${buildName}" appears to be in default/empty state. The build may not have loaded correctly.`
      );
    }

    // Collect active spec / item set context for the header
    let contextHeader = `Analyzing: ${buildName}`;
    try {
      const specsResult = await luaClient.listSpecs();
      const itemSetsResult = await luaClient.listItemSets();
      const activeSpec = specsResult?.specs?.find((s) => s.active);
      const activeItemSet = itemSetsResult?.itemSets?.find((s) => s.active);
      const parts: string[] = [];
      if (activeSpec && specsResult?.specs?.length > 1) {
        parts.push(`Spec ${activeSpec.index}/${specsResult.specs.length}: "${activeSpec.title}" (${activeSpec.nodeCount} nodes)`);
      }
      if (activeItemSet && itemSetsResult?.itemSets?.length > 1) {
        parts.push(`Item Set ${activeItemSet.id}/${itemSetsResult.itemSets.length}: "${activeItemSet.title}"`);
      }
      if (parts.length > 0) {
        contextHeader += `\n[${parts.join(' | ')}]`;
      }
    } catch (e) { noteIgnoredError('active spec/set context header (analysis unaffected)', e); }

    // Analyze defenses
    const analysis = analyzeDefenses(stats);

    let text = `${contextHeader}\n\n`;
    text += formatDefensiveAnalysis(analysis);

    const { binding, resistedBinding } = analysis.maxHits;
    if (sweepResistances) {
      if (!resistedBinding) {
        text += '\n**Resistance Sweep:** skipped. PoB reported no resisted max hit to sweep against.\n';
      } else {
        // The defensive analysis is already in hand; a failed sweep must not discard it.
        let sweep: Awaited<ReturnType<typeof runResistanceSweep>>;
        try {
          sweep = await runResistanceSweep(luaClient, resistedBinding.type);
        } catch (error) {
          sweep = { note: `Sweep failed: ${error instanceof Error ? error.message : String(error)}` };
        }
        const { summary, note } = sweep;
        if (summary) text += `\n${formatResistanceSweep(summary)}\n`;
        // A resistance cannot touch the physical max hit, so say so rather than
        // letting the sweep read as "this is what fixes the character".
        if (summary && binding && binding.type === 'Physical') {
          text += `\nPhysical still owns the overall floor at ${Math.round(binding.maxHit).toLocaleString()}. ` +
            'This sweep ranks resistance purchases against each other, not against the thing that kills you first.\n';
        }
        // Carries the reason when no sweep ran.
        if (note) text += `\n${note}\n`;
        if (!summary && !note) text += '\nSweep produced no result.\n';
      }
    }

    return {
      content: [
        {
          type: "text" as const,
          text,
        },
      ],
    };
  });
}

export async function handleSuggestOptimalNodes(
  context: OptimizationHandlerContext,
  buildName: string,
  goalString: string,
  pointsAvailable?: number
) {
  return wrapHandler('suggest optimal nodes', async () => {
    await context.ensureLuaClient();
    const luaClient = context.getLuaClient();
    if (!luaClient) throw new Error('Lua client not initialized');

    // Load build from disk if buildName refers to an existing file, otherwise
    // assume a build is already loaded in the Lua bridge (in-memory workflow)
    if (buildName) {
      const buildXml = await readNamedBuild(buildName, context.pobDirectory);
      await luaClient.loadBuildXml(buildXml, buildName, resolveBuildFile(buildName, context.pobDirectory));
    }

    const requestedPoints = pointsAvailable || 10;

    // Detect build archetype from active skills to improve relevance
    let buildKeywords: string[] = [];
    try {
      const skills = await luaClient.getSkills();
      const allGemNames: string[] = [];
      if (skills && skills.groups) {
        for (const group of skills.groups) {
          for (const gem of (group.gems || [])) {
            if (gem.name) allGemNames.push(gem.name.toLowerCase());
          }
        }
      }
      const gemText = allGemNames.join(' ');
      // Detect archetypes from gem names and inject relevant keywords
      if (gemText.includes('minion') || gemText.includes('summon') || gemText.includes('golem') || gemText.includes('skeleton') || gemText.includes('zombie')) {
        buildKeywords.push('minion');
      }
      if (gemText.includes('lightning') || gemText.includes('thunder') || gemText.includes('storm') || gemText.includes('arc ')) {
        buildKeywords.push('lightning');
      }
      if (gemText.includes('fire') || gemText.includes('flame') || gemText.includes('ignite') || gemText.includes('burning')) {
        buildKeywords.push('fire');
      }
      if (gemText.includes('cold') || gemText.includes('ice') || gemText.includes('freeze') || gemText.includes('frost')) {
        buildKeywords.push('cold');
      }
      if (gemText.includes('chaos') || gemText.includes('poison') || gemText.includes('blight')) {
        buildKeywords.push('chaos');
      }
      if (gemText.includes('spell') || gemText.includes('arcane') || gemText.includes('cast')) {
        buildKeywords.push('spell');
      }
      if (!gemText.includes('summon') && !gemText.includes('minion') &&
          (gemText.includes('strike') || gemText.includes('slash') || gemText.includes('attack'))) {
        buildKeywords.push('attack');
      }
    } catch (e) { noteIgnoredError("skill-type keywords from gem names (archetype heuristics weaker)", e); }

    // Map goal to search keywords, prioritising build archetype
    const goalKeywords: Record<string, string[]> = {
      damage: buildKeywords.length > 0
        ? [...buildKeywords.map(k => `${k} damage`), 'damage', 'critical']
        : ['damage', 'critical', 'elemental', 'spell'],
      dps: buildKeywords.length > 0
        ? [...buildKeywords, 'cast speed', 'critical']
        : ['damage', 'critical', 'cast speed'],
      defense: ['life', 'armour', 'evasion', 'block', 'energy shield'],
      life: ['life', 'maximum life', 'life regeneration'],
      es: ['energy shield', 'maximum energy shield'],
      resist: ['resistance', 'elemental resistance'],
      speed: ['attack speed', 'cast speed', 'movement speed'],
    };

    const goal = goalString.toLowerCase();
    const keywords = goalKeywords[goal] || (buildKeywords.length > 0 ? [...buildKeywords, goal] : [goal]);

    // Search for relevant notable/keystone nodes
    let allNodes: SearchedNode[] = [];
    for (const keyword of keywords.slice(0, 3)) {
      try {
        const results = await luaClient.searchNodes({
          keyword,
          nodeType: 'notable',
          maxResults: 10,
          includeAllocated: false,
        });
        if (results && results.nodes) {
          allNodes.push(...results.nodes);
        }
      } catch (e) { noteIgnoredError("class keystone lookup for tree search (result set smaller)", e); }
    }

    // Also search for keystones
    try {
      const keystoneResults = await luaClient.searchNodes({
        keyword: keywords[0],
        nodeType: 'keystone',
        maxResults: 5,
        includeAllocated: false,
      });
      if (keystoneResults && keystoneResults.nodes) {
        allNodes.push(...keystoneResults.nodes);
      }
    } catch (e) { noteIgnoredError("ascendancy keystone lookup for tree search (result set smaller)", e); }

    // Deduplicate by id
    const seen = new Set<string>();
    const uniqueNodes = allNodes.filter(n => {
      const id = String(n.id);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });

    // Get current stats and the PoE2 budget for context.
    const stats = await luaClient.getStats();
    const tree = await luaClient.getTree();
    const budget = pointBudgetFor(tree);
    const points = Math.min(requestedPoints, budget.spare);
    const treeData = await context.treeService.getTreeData(tree.treeVersion);
    const allocatedIds = new Set((tree.nodes ?? []).map(String));

    let text = `=== Suggested Nodes for Goal: ${goalString} ===\n\n`;
    text += `Build: ${buildName}\n`;
    text += `Points to spend: ${points}` +
      (points < requestedPoints ? ` (requested ${requestedPoints}; capped by ${budget.spare} spare point(s))` : "") + `\n`;
    text += `${formatBudgetLine(tree)}\n\n`;

    // Show current relevant stats
    if (goal === 'life' || goal === 'defense') {
      text += `Current Life: ${stats.Life || 'N/A'}\n`;
    }
    if (goal === 'damage' || goal === 'dps') {
      text += `Current Total DPS: ${stats.TotalDPS ? Math.round(Number(stats.TotalDPS)).toLocaleString() : 'N/A'}\n`;
    }
    if (goal === 'es') {
      text += `Current Energy Shield: ${stats.EnergyShield || 'N/A'}\n`;
    }
    text += '\n';

    // Keep the candidate list honest: a global keyword hit that has no path
    // from the allocated tree is not a recommendation. Each surviving entry is
    // measured with calcWith, the same non-mutating path lua_simulate uses.
    const maxMeasurements = Math.min(points, 5);
    const measured: Array<{
      node: PassiveTreeNode;
      nodeId: string;
      pathCost: number;
      dps: string;
      ehp: string;
      dpsDelta: number;
      ehpDelta: number;
    }> = [];
    const tryMeasure = async (nodeId: string, node: PassiveTreeNode) => {
      if (measured.length >= maxMeasurements) return;
      const path = context.treeService.findShortestPaths(allocatedIds, nodeId, treeData)[0];
      if (!path || path.cost > budget.spare) return;
      const measurement = await measureAllocation(luaClient, path.nodes);
      if (!measurement) return;
      measured.push({ node, nodeId, pathCost: path.cost, ...measurement });
    };
    for (const searched of uniqueNodes) {
      if (measured.length >= maxMeasurements) break;
      const nodeId = String(searched.id);
      const node = treeData.nodes.get(nodeId);
      if (node) await tryMeasure(nodeId, node);
    }
    // Global keyword hits are often far away. Fall back to the reachable
    // frontier so the tool still answers with a measured, legal allocation.
    if (measured.length === 0) {
      const nearbyFilter = goal === 'damage' || goal === 'dps' ? 'damage'
        : goal === 'defense' || goal === 'life' ? 'life'
          : goal === 'es' ? 'energy shield'
            : undefined;
      for (const entry of context.treeService.findNearbyNodes(allocatedIds, treeData, 3, nearbyFilter)) {
        if (measured.length >= maxMeasurements) break;
        await tryMeasure(entry.nodeId, entry.node);
      }
    }
    const goalMetric = (entry: (typeof measured)[number]) =>
      goal === 'damage' || goal === 'dps' ? entry.dpsDelta
        : goal === 'defense' || goal === 'life' || goal === 'es' ? entry.ehpDelta
          : entry.dpsDelta + entry.ehpDelta;
    measured.sort((a, b) => goalMetric(b) - goalMetric(a));

    if (measured.length === 0) {
      text += `No unallocated node matching "${goalString}" has a measured path within ${budget.spare} spare point(s).\n`;
      text += `Try a different goal: damage, defense, life, es, resist, speed\n`;
    } else {
      text += `**Measured Nodes (top ${measured.length}, sorted by ${goal}):**\n\n`;
      for (const entry of measured) {
        const typeTag = entry.node.isKeystone ? ' [KEYSTONE]' : entry.node.isNotable ? ' [Notable]' : '';
        text += `**${entry.node.name || 'Unnamed'}**${typeTag}\n`;
        text += `  Node ID: ${entry.nodeId}\n`;
        text += `  Path cost: ${entry.pathCost} point(s)\n`;
        text += `  DPS: ${entry.dps}\n`;
        text += `  EHP: ${entry.ehp}\n`;
        if (entry.node.stats && entry.node.stats.length > 0) {
          for (const stat of entry.node.stats.slice(0, 3)) {
            text += `  - ${stat}\n`;
          }
        }
        text += '\n';
      }
      text += `\n💡 Use update_tree_delta with the chosen node IDs to allocate the path.\n`;
    }

    return {
      content: [{ type: "text" as const, text }],
    };
  });
}

export async function handleOptimizeTree(
  context: OptimizationHandlerContext,
  buildName: string,
  goalString: string,
  maxPoints?: number,
  constraints?: OptimizationConstraints
) {
  return wrapHandler('optimize tree', async () => {
    await context.ensureLuaClient();
    const luaClient = context.getLuaClient();
    if (!luaClient) throw new Error('Lua client not initialized');

    // Load build from disk if it exists, otherwise use the currently loaded Lua build
    if (buildName) {
      const buildXml = await readNamedBuild(buildName, context.pobDirectory);
      await luaClient.loadBuildXml(buildXml, buildName, resolveBuildFile(buildName, context.pobDirectory));
    }

    const requestedPoints = maxPoints || 10;
    const goal = (goalString || 'balanced').toLowerCase();

    // Get current stats
    const stats = await luaClient.getStats();

    // Get allocated nodes count and the PoE2 budget from PoB2 itself.
    const tree = await luaClient.getTree();
    const allocatedCount = tree?.nodes?.length || 0;
    const budget = pointBudgetFor(tree);
    const points = Math.min(requestedPoints, budget.spare);
    const budgetCapped = points < requestedPoints;

    // Get nearby notable/keystone recommendations via TreeService
    // For in-memory builds (no file on disk), fall back to the node IDs from the Lua bridge
    let allocatedNodes: Set<string>;
    let treeData: PassiveTreeData;
    try {
      const build = await context.buildService.readBuild(buildName);
      const allocatedNodeIds = context.buildService.parseAllocatedNodes(build);
      allocatedNodes = new Set<string>(allocatedNodeIds);
      const treeVersion = context.buildService.extractBuildVersion(build);
      treeData = await context.treeService.getTreeData(treeVersion);
    } catch (e) {
      // Build not on disk — use node IDs already loaded from Lua bridge
      noteIgnoredError("on-disk build for optimize (in-memory Lua tree used)", e);
      const luaNodeIds: string[] = (tree?.nodes ?? []).map((n) => String(n));
      allocatedNodes = new Set<string>(luaNodeIds);
      treeData = await context.treeService.getTreeData(undefined);
    }

    // Get nearby nodes within reach
    const goalFilter = goal === 'damage' || goal === 'dps' ? 'damage' :
                       goal === 'defense' ? 'life' :
                       goal === 'life' ? 'life' :
                       goal === 'es' ? 'energy shield' :
                       undefined;

    const nearbyNodes = context.treeService.findNearbyNodes(allocatedNodes, treeData, 3, goalFilter);

    // Constraints: protectedNodes is enforced by dropping protected nodes
    // from the recommendations. minLife/minES are evaluated against CURRENT
    // stats — suggestions are not stat-recalculated (that needs a full PoB
    // recompute), so "met" here means "the current build already satisfies
    // it", stated as such below.
    const protectedSet = new Set((constraints?.protectedNodes ?? []).map(String));
    const protectedSkipped = nearbyNodes.filter(({ nodeId }) => protectedSet.has(String(nodeId)));
    const candidateNodes = nearbyNodes.filter(({ nodeId }) => !protectedSet.has(String(nodeId)));

    let text = `=== Tree Optimization: ${buildName} ===\n\n`;
    text += `Goal: ${goalString}\n`;
    text += `Points to optimize: ${points}` +
      (budgetCapped ? ` (requested ${requestedPoints}; capped by ${budget.spare} spare point(s))` : "") + `\n`;
    text += `Currently allocated: ${allocatedCount} nodes\n`;
    text += `${formatBudgetLine(tree)}\n\n`;

    // Current stats summary
    text += `=== Current Stats ===\n`;
    text += `Life: ${stats.Life || 'N/A'}\n`;
    text += `Energy Shield: ${stats.EnergyShield || 'N/A'}\n`;
    text += `Total DPS: ${stats.TotalDPS ? Math.round(Number(stats.TotalDPS)).toLocaleString() : 'N/A'}\n`;
    text += `Fire/Cold/Lightning Resist: ${stats.FireResist || 0}%/${stats.ColdResist || 0}%/${stats.LightningResist || 0}%\n\n`;

    // Recommendations based on nearby nodes. Every entry is measured with the
    // same non-mutating calcWith path lua_simulate uses, so a suggestion that
    // cannot allocate or does not calculate is not printed.
    const measured: Array<{
      node: PassiveTreeNode;
      nodeId: string;
      pathCost: number;
      dps: string;
      ehp: string;
      dpsDelta: number;
      ehpDelta: number;
    }> = [];
    const unmeasured: Array<{ node: PassiveTreeNode; nodeId: string }> = [];
    const canMeasure = typeof luaClient.calcWith === "function" &&
      typeof context.treeService.findShortestPaths === "function";
    if (!canMeasure) {
      // Minimal/mock contexts (and older callers) still get the nearby list,
      // clearly marked as unmeasured rather than presented as a measured gain.
      for (const { node, nodeId } of candidateNodes.slice(0, points)) {
        unmeasured.push({ node, nodeId });
      }
    } else {
      for (const { node, nodeId } of candidateNodes) {
        if (measured.length >= points) break;
        const path = context.treeService.findShortestPaths(allocatedNodes, nodeId, treeData)[0];
        if (!path || path.cost > budget.spare) continue;
        const measurement = await measureAllocation(luaClient, path.nodes);
        if (!measurement) continue;
        measured.push({ node, nodeId, pathCost: path.cost, ...measurement });
      }
    }

    if (measured.length > 0) {
      text += `=== Measured Allocations (within 3 nodes) ===\n\n`;
      text += `Each entry is an independent alternative; DPS/EHP are measured by calcWith on the loaded build.\n\n`;
      for (let i = 0; i < measured.length; i++) {
        const entry = measured[i];
        const typeTag = entry.node.isKeystone ? ' [KEYSTONE]' : entry.node.isNotable ? ' [Notable]' : '';
        text += `${i + 1}. **${entry.node.name || 'Unnamed'}**${typeTag} [${entry.nodeId}]\n`;
        text += `   Path cost: ${entry.pathCost} point(s)\n`;
        text += `   DPS: ${entry.dps}\n`;
        text += `   EHP: ${entry.ehp}\n`;
        if (entry.node.stats && entry.node.stats.length > 0) {
          for (const stat of entry.node.stats.slice(0, 2)) {
            text += `   - ${stat}\n`;
          }
        }
      }
      text += `\n💡 Use lua_set_tree or update_tree_delta with the node IDs to apply a chosen path.\n`;
    } else if (unmeasured.length > 0) {
      text += `=== Nearby Allocations (not measured: no calcWith/path data in this context) ===\n\n`;
      for (let i = 0; i < unmeasured.length; i++) {
        const entry = unmeasured[i];
        const typeTag = entry.node.isKeystone ? ' [KEYSTONE]' : entry.node.isNotable ? ' [Notable]' : '';
        text += `${i + 1}. **${entry.node.name || 'Unnamed'}**${typeTag} [${entry.nodeId}]\n`;
      }
      text += `\n💡 Use get_nearby_nodes and lua_simulate to verify a choice before allocating.\n`;
    } else {
      text += `No nearby node could be measured within the ${budget.spare} spare point(s).\n`;
      text += `Try get_nearby_nodes for unfiltered nearby node suggestions.\n`;
    }

    if (constraints && (constraints.minLife || constraints.minES || constraints.protectedNodes)) {
      text += `\n=== Constraints ===\n`;
      if (constraints.minLife) {
        const lifeNow = toFiniteNumber(stats.Life) ?? 0;
        text += `- Min Life ${constraints.minLife}: currently ${lifeNow.toLocaleString()} — ${lifeNow >= constraints.minLife ? 'met by current build' : 'NOT met by current build'} (measured suggestions are not filtered by this constraint)\n`;
      }
      if (constraints.minES) {
        const esNow = toFiniteNumber(stats.EnergyShield) ?? 0;
        text += `- Min ES ${constraints.minES}: currently ${esNow.toLocaleString()} — ${esNow >= constraints.minES ? 'met by current build' : 'NOT met by current build'} (suggestions are not stat-recalculated)\n`;
      }
      if (protectedSet.size > 0) {
        text += `- Protected nodes (${protectedSet.size}): excluded from recommendations` +
          (protectedSkipped.length > 0 ? ` — ${protectedSkipped.length} matching suggestion(s) dropped` : '') + '\n';
      }
    }

    return {
      content: [{ type: "text" as const, text }],
    };
  });
}
