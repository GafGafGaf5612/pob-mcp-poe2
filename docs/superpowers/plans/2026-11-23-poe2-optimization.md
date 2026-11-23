# Plan 3 — PoE2 optimisation, skills, anoint, parity

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every remaining MCP tool either work on PoE2 data or return `notSupported` with a reason, with tree search/optimisation, support-gem advice, anointing and the PoE2 point budget measured in PoB2.

**Architecture:** PoE2 passive-tree data is dumped from `TreeData/0_5/tree.lua` by LuaJIT into a committed snapshot, and `TreeService` reads that snapshot for `0_*` versions. Optimisation uses PoB2 measurements (`update_tree_delta` / `lua_simulate`) and the PoE2 point budget from `CountAllocNodes`/`EstimatePlayerProgress`, never the PoE1 `99 + 23` formula. Support-gem tools rank candidates by measured DPS change, not a hand-written support list. Tools whose data ships in a later plan return `notSupported`.

**Tech Stack:** TypeScript, Jest, MCP stdio, LuaJIT + PoB2 0.23.1, dkjson, poe.ninja/trade2 (Plan 2).

**Spec:** `docs/superpowers/specs/2026-11-23-poe2-port-design.md` (§3.9 points, §4.3 data, §4.4 PoE1-only tools, stage 3)

## Global Constraints

- PoE2 only; the PoE1 server stays in `E:\pobmcp`.
- PoB2 pinned at 0.23.1; never modify the install.
- No `AGENTS.md` edits.
- Every number comes from a PoB2 measurement, a PoB2 data file with file/line, or a named API response.
- Point budget is `99 + 24 + extra = 123 + extra` from `Build.lua`/`PassiveSpec`, verified per build; ascendancy 8 + 8.
- Schema changes additive; tool names unchanged.
- `notSupported` is used only when the mechanic/data really is absent; the reason names the data and the plan that adds it.
- Unit tests: `node node_modules/jest/bin/jest.js <path> --runInBand --cache=false`.
- Gate: `npm run test:poe2` (adds the parity gate).

## Review Focus

1. **Tree data fidelity.** A reasonable user expects `search_tree_nodes`/`get_nearby_nodes`/paths to use the same 0_5 nodes PoB2 allocates, including class starts and ascendancy starts. Test: 4912 nodes, 6 class starts, 22 ascendancy starts, Ranger `integerId=2`, node 65193 has its stats/connections.
2. **Point budget legality.** Optimisers must not spend more than `123 + extra` common points or 8+8 ascendancy; test on the reference and on a synthetic 100-level build.
3. **Measured, not guessed, optimisation.** Every suggestion must carry a before/after PoB2 number; test that removing the recommended node lowers the metric.
4. **Support advice matches PoE2 gem tags.** Test: a fire skill gets a fire-compatible support; an incompatible support is rejected by PoB2 and not recommended.
5. **No PoE1 leftovers.** Tree/optimisation/skill outputs must not mention oils, cluster jewels, links, bandits or pantheon; test with banned tokens.

---

### Task 1: Tool parity harness

**Files:**
- Create: `tools/poe2/tool-parity.mjs`
- Create: `tests/poe2/parity.mjs`
- Modify: `package.json` (`test:poe2:parity`, add to `test:poe2`)

**Interfaces:**
- Consumes: `tests/smoke/mcpClient.mjs` (`startMcpServer`) and the reference build in `builds/2026-11-23_poe2-port/reference/`.
- Produces: `tests/poe2/parity.mjs` exits 0 when every one of the 113 tools returns a result (normal text or `notSupported`), non-zero when any tool throws/ returns an unexpected error; writes `builds/2026-11-23_poe2-port/logs/parity.json`.

- [ ] **Step 1: Write the harness**

`tools/poe2/tool-parity.mjs`: start the server with `POB_GAME=poe2`, `POB2_ROOT`, `POB_DIRECTORY=<temp dir with reference.xml copied>`, `POE_TRADE_ENABLED=false`; call `lua_load_build` first; for each tool call the smallest valid argument set from a table; record `{tool, status: 'ok'|'notSupported'|'error', text}`; treat an `isError` whose text starts with `notSupported:` as ok. Include a `--list` mode.

Argument table must cover at least: tree tools (`search_tree_nodes {query:'life'}`, `get_nearby_nodes {node_id:50459,distance:2}`, `find_path_to_node {from_node:'50459',to_node:'50459'}`), optimisation (`optimize_tree {max_points:1}`, `suggest_optimal_nodes {limit:3}`, `suggest_masteries {}`, `get_passive_upgrades {limit:3}`), skills (`suggest_support_gems {build_name:'reference.xml'}`, `compare_gem_setups`, `validate_gem_quality`, `find_optimal_links`, `optimize_skill_links`, `analyze_skill_links`, `gem_upgrade_path`), anoint (`find_best_anointment {slot:'Amulet',max_results:3}`), affix/crafting (`classify_item_affixes`, `find_affix_tiers`, `list_craftable_mods`, `suggest_crafting`), leveling (`plan_leveling`, `create_budget_build`), boss (`check_boss_readiness`), cluster/watcher, timeless, and the builds/watch/config tools with the reference build.

- [ ] **Step 2: Run it and record the baseline**

Run: `node tests/poe2/parity.mjs`
Expected: FAIL with a JSON list of failing tools. This list is the task input for Tasks 3–7; save it.

- [ ] **Step 3: Commit**

```bash
git add tools/poe2/tool-parity.mjs tests/poe2/parity.mjs package.json
git commit -m "test(poe2): add a 113-tool parity harness"
```

---

### Task 2: PoE2 tree snapshot and TreeService

**Files:**
- Create: `scripts/dump-tree05.lua`
- Create: `scripts/generate-tree05.mjs`
- Create: `src/data/tree05.generated.ts`
- Modify: `src/services/treeService.ts`
- Modify: `src/types.ts` (additive node fields)
- Test: `tests/unit/poe2/treeService.poe2.test.ts`

**Interfaces:**
- Consumes: PoB2 `TreeData/0_5/tree.lua` via LuaJIT + `lua/dkjson.lua`.
- Produces: `TREE05: { classes: Record<string, TreeClass05>; groups: Record<string, {x:number;y:number}>; nodes: Record<string, Tree05Node> }`; `TreeService.getTreeData('0_5')` returns `PassiveTreeData` with 4912 nodes; `searchTreeNodes`, `findNearbyNodes`, `findShortestPath`, `analyzePathOptimizations` work unchanged.

- [ ] **Step 1: Write the dump script**

`scripts/dump-tree05.lua` (from the measured probe): `dofile(arg[1])`, project nodes (`id,name,stats,connections,group,orbit,orbitIndex,isNotable,isKeystone,isAscendancyStart,ascendancyName,classesStart,recipe,skill`), classes (`id,name,integerId,base_str/dex/int,ascendancies`), groups (`x,y`), encode with `dkjson`.

- [ ] **Step 2: Write the generator**

`scripts/generate-tree05.mjs`: resolve PoB2 root with `resolveConfiguredPoBLayout()`, run `POB_CMD` (default `luajit`) with the Lua path containing `<root>/lua/?.lua`, write `src/data/tree05.generated.ts` as `export const TREE05 = <json> as const;`. `--check` re-runs and compares. Fail if node count < 4500.

- [ ] **Step 3: Write the failing test**

```ts
import { TreeService } from '../../../src/services/treeService';
const service = new TreeService({} as never);
test('reads the PoE2 0_5 tree', async () => {
  const tree = await service.getTreeData('0_5');
  expect(tree.nodes.size).toBe(4912);
  const node = tree.nodes.get('65193');
  expect(node?.name).toBe('Viciousness');
  expect(node?.stats.length).toBe(2);
  const ranger = Object.values(tree.classes).find((c) => c.name === 'Ranger');
  expect(ranger?.integerId).toBe(2);
});
```

- [ ] **Step 4: Implement the adapter**

In `readTreeData(version)`: if `/^0_/.test(version)`, load `TREE05` (only `0_5` exists) and build the same `{nodes: Map, classes, groups}` shape; map `classesStart`/`isAscendancyStart` into a `type` (`ClassStart`/`AscendClassStart`) and expose `startNodeId` per class (matching `PassiveTree.lua:203-216`). Keep the Lua-file parser for PoE1 versions. Add node fields additively in `types.ts`.

- [ ] **Step 5: Run and commit**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/treeService.poe2.test.ts --runInBand --cache=false` → PASS.
`node scripts/generate-tree05.mjs --check` → up to date.

```bash
git add scripts/dump-tree05.lua scripts/generate-tree05.mjs src/data/tree05.generated.ts src/services/treeService.ts src/types.ts tests/unit/poe2/treeService.poe2.test.ts
git commit -m "feat(poe2): load the 0_5 passive tree from a PoB2 snapshot"
```

---

### Task 3: Tree tools on 0_5

**Files:**
- Modify: `src/handlers/treeHandlers.ts`, `src/handlers/watchHandlers.ts`, `src/handlers/exportHandlers.ts`
- Test: `tests/unit/poe2/treeHandlers.poe2.test.ts`, parity run

**Interfaces:**
- Produces: `search_tree_nodes`, `get_nearby_nodes`, `find_path_to_node`, `connect_nodes`, `compare_trees`, `refresh_tree_data`, `save_tree`, `suggest_masteries`, `get_passive_upgrades` working on `0_5`.

- [ ] **Step 1: Write failing handler tests** for search by stat text (`'increased Attack Speed'` finds 65193), nearby nodes from 50459, a path from 50459 to 65193 with a non-empty `nodes` list, and compare_trees between two adjacent nodes.
- [ ] **Step 2: Fix the handlers** where they assume PoE1 node fields (`name` vs `dn`, `stats` vs `sd`, `isNotable`, `classStart`). Use the TreeService model; never hardcode node ids.
- [ ] **Step 3: Run the tests and the relevant parity entries**; commit `feat(poe2): run tree tools on the 0_5 tree`.

---

### Task 4: PoE2 point budget and optimisers

**Files:**
- Modify: `lua/pob_ops.lua` (`get_tree` → `pointsAllocated`, `pointsBudget`, `ascendancyPoints`, `extraPoints` from `Build.lua`/`PassiveSpec`)
- Modify: `src/handlers/optimizationHandlers.ts`, `src/handlers/treeHandlers.ts`
- Test: `tests/unit/poe2/pointsBudget.poe2.test.ts`, parity run

**Interfaces:**
- Produces: `getTree()` exposes `pointsUsed`, `pointsBudget` (`99 + 24 + extra`), `ascendancyPointsUsed` (max 8), `secondaryAscendancyPointsUsed` (max 8); `optimize_tree`/`suggest_optimal_nodes` reject points beyond the budget and carry before/after DPS/EHP.

- [ ] **Step 1: Probe the Lua fields** with `probe_points.lua`/`get_tree` on the reference; record `usedMax`, `maxWeaponSets`, `questPoints`, `ascMax` (spec §3.9 values: 123 + extra, 8+8).
- [ ] **Step 2: Write failing tests**: reference build reports used ≤ budget; a synthetic 100-level build with 122 common points + 8 asc is legal; one extra point is flagged.
- [ ] **Step 3: Implement** the fields and the optimiser gate; every suggestion must include `dpsBefore/dpsAfter/ehpBefore/ehpAfter` from `update_tree_delta` + `get_stats`.
- [ ] **Step 4: Run tests + parity; commit** `feat(poe2): enforce the PoE2 point budget in optimisers`.

---

### Task 5: Support-gem tools from PoE2 data

**Files:**
- Create: `scripts/generate-gems05.mjs`, `src/data/gems05.generated.ts`
- Modify: `src/services/skillGemService.ts`, `src/handlers/skillGemHandlers.ts`, `src/handlers/advancedOptimizationHandlers.ts`
- Test: `tests/unit/poe2/skillGems.poe2.test.ts`, parity run

**Interfaces:**
- Produces: `GEMS05` entries `{name, tags, support, tier, naturalMaxLevel, reqLevel}` dumped from PoB2 `Data/Gems.lua`; `suggest_support_gems` ranks compatible supports by measured DPS delta (top 5), `compare_gem_setups` measures each setup, `validate_gem_quality` checks gem levels/quality, `find_optimal_links`/`optimize_skill_links` report support slots (no links).

- [ ] **Step 1: Dump gems** with a Lua script (same pattern as the tree) and assert ≥900 entries, includes `Lightning Arrow`, `Rapid Attacks I`.
- [ ] **Step 2: Write failing tests**: a fire skill is never offered an incompatible support; a known compatible support is offered with a positive measured delta; outputs contain no "links".
- [ ] **Step 3: Implement** the candidate filter by tags + measured `lua_simulate` deltas; use <5 alternatives per call to keep the run bounded.
- [ ] **Step 4: Run tests + parity; commit** `feat(poe2): suggest support gems from PoE2 gem data`.

---

### Task 6: Anointment and remaining tools

**Files:**
- Modify: `src/handlers/anointHandlers.ts`, `lua/vanilla_stdio_bridge.lua` (label "Emotions" for PoE2 recipe names)
- Modify: handlers for affix/crafting/leveling/boss/timeless/watcher/cluster (notSupported reasons)
- Test: `tests/unit/poe2/anoint.poe2.test.ts`, parity run

**Interfaces:**
- Produces: `find_best_anointment` labels recipes as distilled emotions and returns measured `dpsDelta/ehpDelta`; all still-unported tools return `notSupported: <tool> — <reason>`.

- [ ] **Step 1: Test the anoint path** on the reference: 736 candidates evaluated, top candidate has a non-zero EHP delta and a 3-emotion recipe; output says "Emotions", not "Oils".
- [ ] **Step 2: Add notSupported reasons** to `classify_item_affixes`, `find_affix_tiers`, `list_craftable_mods`, `plan_leveling`, `create_budget_build`, `check_boss_readiness`, `lua_get_timeless_jewels` (if no PoE2 timeless jewels), and any parity failure that is genuinely data-blocked; reasons name the missing data/plan.
- [ ] **Step 3: Run parity** until every tool is `ok` or `notSupported`, then commit `feat(poe2): anoint with distilled emotions and close the parity gaps`.

---

### Task 7: Final parity gate and report

**Files:**
- Modify: `package.json` (parity in `test:poe2`)
- Create: `docs/superpowers/reports/2026-11-23-poe2-plan3-report.md`

- [ ] **Step 1: Run `npm run test:poe2`** (boot + reference + trade2 + parity) and the full Jest suite; record exact numbers.
- [ ] **Step 2: Report** per-tool status counts, the tree/optimiser/anoint measurements, and every `notSupported` reason.
- [ ] **Step 3: Commit and push.**

## Acceptance

- [ ] Parity: all 113 tools return `ok` or `notSupported`; zero unexpected errors.
- [ ] Tree: 4912 nodes, 6 class starts, 22 ascendancy starts, 0_5; tree tools tested.
- [ ] Point budget: 123 + extra common points, 8 + 8 ascendancy, enforced in optimisers.
- [ ] Optimiser suggestions carry before/after PoB2 DPS/EHP numbers.
- [ ] Support suggestions are measured and tagged, not hand-listed; no "links" wording.
- [ ] Anoint works with distilled emotions on the reference.
- [ ] Every remaining PoE1 tool says `notSupported` with a data-specific reason.
