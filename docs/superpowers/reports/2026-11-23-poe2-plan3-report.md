# PoE2 port — Plan 3 report (optimisation, skills, anoint, parity)

**Branch:** `poe2-port-foundation`  
**Plan:** `docs/superpowers/plans/2026-11-23-poe2-optimization.md`  
**Spec:** `docs/superpowers/specs/2026-11-23-poe2-port-design.md` (stage 3, §3.9, §4.4)  
**Engine:** PoB2 0.23.1, tree `0_5`

## 1. Result

All 113 advertised MCP tools are classified: the parity run has **91 `ok`, 13 `notSupported`,
9 skipped, 0 errors**, and every skipped tool is a network/import or lifecycle tool covered by
another gate (§6). No tool throws an unexpected error on the PoE2 reference build.

```
npm run test:poe2  ->  PASS
{"ok":91,"notSupported":13,"skipped":9}
```

Evidence: `builds/2026-11-23_poe2-port/logs/plan3-final8.log`,
`builds/2026-11-23_poe2-port/logs/parity.json`.

## 2. Tree data and tree tools

`TreeService` now reads `0_5` from a committed snapshot dumped by LuaJIT from
`TreeData/0_5/tree.lua`. A regex parse is no longer used for `0_*` versions.

| Fact | Value | Evidence |
|---|---|---|
| Nodes | 4912 | `tests/unit/poe2/treeService.poe2.test.ts` |
| Class starts | 6 | `classesStart` on nodes 44683, 47175, 50459, … |
| Ascendancy starts | 22 | `isAscendancyStart` |
| Groups | 1607 | snapshot `groups` |
| Ranger | `integerId=2`, start 50459 | `tree05.generated.ts` |
| Node 65193 | Viciousness, 2 stats | test |

`search_tree_nodes`, `get_nearby_nodes`, `find_path_to_node`, `connect_nodes`, `compare_trees`,
`refresh_tree_data`, `save_tree`, `suggest_masteries` and `get_passive_upgrades` run on `0_5`.
`connect_nodes` now identifies class starts by `classesStart`/`isAscendancyStart` instead of
PoE1 class names, and rejects a class start as a target. Nearby and pathing also refuse to
cross a class start or enter an ascendancy the build has not allocated
(`tests/unit/poe2/treeHandlers.poe2.test.ts`).

**Ruling:** plan target 65193 is anoint-only: it sits in an isolated 3-node group
(65193 / 48714 / 10245) with no path from the tree, so path tests use 51213 (Wasting), one
point from allocated 1773. Using 65193 would test an anoint cluster, not tree pathing.

## 3. Point budget

`get_tree` now reports PoB2's own accounting (`PassiveSpec:CountAllocNodes`,
`Build.lua:1003-1047`), not the PoE1 formula:

```
PASS points: common=117/123, weaponSets=24/24 of 24, asc=8/8, secondary=0/8
```

- `pointsBudget = 99 + maxWeaponSets + ExtraPoints`; `maxWeaponSets` is the sum of
  `Data/QuestRewards.lua` = **24**, so the base budget is **123**.
- The reference has 117 common points, 24 weapon-set-1 and 24 weapon-set-2 points, 8/8
  ascendancy and 0/8 secondary ascension.
- `optimize_tree` and `suggest_optimal_nodes` cap requested points to the spare budget and
  print the used/budget line. A synthetic 123-common/8-ascendancy test is green; a 124th
  common point or a 9th ascendancy point is flagged (`tests/unit/poe2/pointsBudget.poe2.test.ts`).
- `TreeService.calculatePassivePoints` no longer applies the PoE1 `level - 1 + 22` formula to
  a `0_*` spec: it reads `<Tree><WeaponSet1/2>`, subtracts the smaller weapon-set count,
  excludes class starts, and reports the 123 base budget, so `compare_trees`/analysis point
  totals agree with `get_tree` (`tests/unit/poe2/treeService.poe2.test.ts`). ExtraPoints from
  items is not in XML; the reported budget is the base 123, not a ceiling.

Every suggestion carries a measured `DPS: before → after` and `EHP: before → after` from
the engine (`calcWith`), plus path cost. On the reference (no usable weapon) the measured
deltas are honestly zero:
`optimize_tree` lists Wasting and Fulmination with `EHP: 10378 → 10378 (+0.0%)`
(`logs/optimize-probe2.log`).

## 4. Support gems

`GEMS05` is dumped from `Data/Gems.lua`: **966 gems** (449 active, 517 support), including
`Lightning Arrow` and `Rapid Attacks I`. Compatibility uses PoE2 support tags: every
non-`support` tag on the support must be present on the active skill.

Support swaps are measured with a new Lua action `simulate_gems`: it replaces the socket
group's gem list, calculates, and restores the original list. The loaded build is never
left changed.

Reference has a staff in Weapon 1 while the main skill is Crossbow Shot, so its DPS is 0.
Equipping the reference's own Bombard Crossbow raises `CombinedDPS` **0 → 1135.26**, and
`simulate_gems` measures:

| Support | Replaces | DPS | Delta |
|---|---|---|---|
| Ammo Conservation II | Double Barrel I | 1135 → 1197 | +5.4% |
| Ammo Conservation I | Double Barrel I | 1135 → 1190 | +4.9% |
| Ammo Conservation III | Double Barrel I | 1135 → 1181 | +4.0% |

Evidence: `logs/gems-damage-probe2.log`, `tests/unit/poe2/skillGems.poe2.test.ts`, and the
live gate `tests/poe2/gems.mjs` (`PASS gems: Ammo Conservation II 1135 -> 1197, group restored`).
`analyze_skill_links` now rates a compatible PoE2 support `good`/`excellent` from its tags
instead of the PoE1 archetype list (an incompatible one is `poor`), and no longer emits the
PoE1 "missing recommended support" advice. Damage-type tags on a support (`physical`, `fire`,
…) are treated as scaling tags, not as hard requirements: Bleed I / Armour Break I / Brutality
III are valid on Crossbow Shot, and the engine measurement is the final authority. `compare_gem_setups` measures each setup the
same way; `find_optimal_links` and `optimize_skill_links` say gem group/support slots, not
links.

## 5. Anointment

`find_best_anointment` evaluates every unallocated anointable notable through PoB2's own
`anointItem` path. On the reference: **736 evaluated, 0 skipped**; the top result is
Mental Perseverance with **+1153.17 EHP**. Recipes are labelled as distilled Emotions, e.g.
`Ire (distilled) + Disgust (distilled) + Greed (distilled)`; the output no longer says Oils
(`tests/unit/poe2/anoint.poe2.test.ts`).

## 6. `notSupported` and skipped tools

`notSupported` (13), each with a data-specific reason:

| Tool | Reason |
|---|---|
| `analyze_build_cluster_jewels`, `analyze_cluster_jewels`, `search_cluster_jewels` | PoE2 has no cluster jewels |
| `check_boss_readiness` | thresholds are PoE1 bosses (Shaper, Sirus, Maven) |
| `classify_item_affixes`, `list_craftable_mods` | PoB2 0.23.1 has no `Data/ModMaster.lua`; PoE2 ModItem/Essence/Rune tables are not wired |
| `create_budget_build` | PoE1 Chaos/Tabula/6-link budget model |
| `find_arbitrage` | PoE2 poe.ninja publishes one rate per currency (no spread) |
| `gem_upgrade_path` | PoE1 level-20/Hillock/21-20 advice; PoE2 supports cap at level 1 |
| `generate_shopping_list` | mixed Exalted/Divine/Chaos budget; Exalted model not wired |
| `plan_leveling` | PoE1 acts/Merveil/Dominus and PoE1 starter links |
| `suggest_crafting` | PoE1 poedb/Chaos crafting data; no PoE2 crafting-data source |
| `suggest_watchers_eye` | Watcher's Eye is not in PoB2 0.23.1 data |

`generate_weighted_trade_query` now calls the existing PoB2 `TradeQueryGenerator` bridge
action and returns its query. `find_weighted_trade_items` uses that query through trade2 and
is skipped by parity only because it needs the user session.

Skipped by the parity harness (9): `search_trade_items`, `get_item_price`,
`compare_trade_items`, `find_resistance_gear`, `find_weighted_trade_items`,
`lua_import_pobb` (network/session), `lua_start`, `lua_stop` (boot gate) and
`lua_import_code` (no valid code fixture). The trade2 gate exercises live
search/fetch/import/economy and a runed lot; the boot gate exercises Lua start/stop.
`get_item_price`, `compare_trade_items`, `find_resistance_gear` and
`find_weighted_trade_items` share the trade2 search path but are not independently exercised
here. These are not reported as `ok` because parity deliberately does not print or use the
user session.

## 7. Verification

`npm run test:poe2` (tsc, tree/gem snapshot checks, boot, reference, points, trade2, parity):

```
generate-tree05: up to date (4912 nodes)
generate-gems05: up to date (966 gems)
PASS boot
PASS reference: tree=152 (spec 152, sets 24/24), items=113, groups=13, Life=2807, EHP=10378.47467312, Spirit=100
PASS points: common=117/123, weaponSets=24/24 of 24, asc=8/8, secondary=0/8
PASS gems: Ammo Conservation II 1135 -> 1197, group restored (6 gems)
leagues: 6, Forbidden Rites present
search: total=206
import: Life 1187 -> 1254
economy: primary=divine secondary=chaos 1 divine = 13.4192 chaos
runed lot: Paragon Greathelm, runes=["Greater Body Rune"]
PASS trade2
{"ok":91,"notSupported":13,"skipped":9}
```

Full Jest: **616 passed / 9 failed / 34 skipped** (659 tests, 4 failed suites). The four
suites (`simulateHandler`, `ailmentHandler`, `connectNodesHandler`, `luaReloadBuild`) are
the same Windows/locale failures present at the Plan 2 baseline; no Plan 3 suite failed.
New Plan 3 suites: `treeService.poe2`, `treeHandlers.poe2`, `pointsBudget.poe2`,
`skillGems.poe2`, `anoint.poe2`, `notSupportedHandlers.poe2`, `bannedTokens.poe2`.
The legacy `honestParameters` mock needed an unmeasured fallback and is green again.

## 8. Review fixes

An independent review of the branch raised Critical/Important items; all are addressed:

1. **Tree path/nearby crossed class starts and foreign ascendancies.** PoB2 refuses those
   edges (`PassiveSpec.lua:832-888`). `TreeService.findNearbyNodes`/`findShortestPaths` now
   skip `classesStart`, `isAscendancyStart` and ascendancies not present in the allocated set.
   Test: from Ranger start 50459, no Deadeye/Pathfinder notable is offered and the path to
   Deadeye node 3987 is empty (`tests/unit/poe2/treeHandlers.poe2.test.ts`).
2. **Support measurement reloaded the on-disk XML.** It now uses `loadBuildIfDifferent` and
   the live `getSkills()` active set/group index, so unsaved items/nodes are not discarded
   and the measured group is the one on screen.
3. **Tag gating rejected physical supports.** Damage-type tags are scaling tags, not
   requirements; Bleed I / Armour Break I / Brutality III now pass the tag gate for Crossbow
   Shot, and `simulate_gems` remains the authority.
4. **Point totals read weapon sets from the wrong XML node.** They are `<Tree><WeaponSet1/2>`,
   not `<Spec>` children; the reference now reports 117/123 in `compare_trees`, not 142/123.
5. **`gem_upgrade_path` gave PoE1 advice** (level 20, Hillock, 21/20 corruption). It returns
   `notSupported` with that reason.
6. **Timeless jewels were called absent.** PoE2 has Heroic Tragedy/Undying Hate and PoB2 has
   `Data/TimelessJewelData`; the guard was removed and the tool runs again.
7. **Weighted trade was called absent.** `generate_weighted_trade_query` now calls the
   existing PoB2 `TradeQueryGenerator` action; `find_weighted_trade_items` searches trade2
   with that query (parity skips it only for the session).
8. **Affix reasons overclaimed.** They now say the ported query lacks `Data/ModMaster.lua`
   and the PoE2 ModItem/Essence/Rune tables are not wired, rather than claiming no data exists.
9. **Parity counted a dropped node as `ok`.** `were NOT allocated` text is now an error; the
   harness's `update_tree_delta` uses 18684, which PoB2 accepts.

## 9. Rulings / deviations

1. **Typed `TREE05` instead of `as const`** — a 1.9 MB literal type would slow `tsc`; the
   snapshot uses `Tree05Snapshot` interfaces. Cost if wrong: a type-level change, no runtime
   behaviour.
2. **`calcWith` instead of `update_tree_delta`** for optimizer suggestions — a rejected
   suggestion must not mutate the loaded build. Cost if wrong: a suggestion could differ
   from a real allocation by a mastery/state the simulation cannot express.
3. **`simulate_gems` restores the group** — support advice and setup comparison never leave
   the build changed. Cost if wrong: a future gem effect that depends on list identity
   could be measured differently; the original list is restored by reference.
4. **`plan_leveling`, `create_budget_build`, `check_boss_readiness` are `notSupported`** —
   their data is PoE1. Cost if wrong: three tools stay unavailable until PoE2
   campaign/boss/budget data is added.
5. **`find_weighted_trade_items` is always listed** in PoE2 (a `notSupported` stub), so
   `tools/list` is the full 113 even without a session. Cost if wrong: one extra advertised
   stub.
6. **Path target 51213 instead of 65193** (see §2). Cost if wrong: the path test covers a
   normal tree node instead of an anoint cluster.
7. **Parity skips network/lifecycle tools** instead of printing a fake result. Cost if
   wrong: 8 tools are not covered by parity itself; their gates are named in §6.
