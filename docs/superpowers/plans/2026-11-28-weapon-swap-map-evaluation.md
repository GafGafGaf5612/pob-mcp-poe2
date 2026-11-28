# Weapon-Swap Map Evaluation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an MCP tool `evaluate_map` that measures both weapon sets of a PoE2 build, simulates a typical T15 map without deaths, and returns `T_clear`, `T_map`, boss DPS, EHP margin/score, gates, a risk matrix and a balanced score.

**Architecture:** PoB2 measures one active weapon set at a time. New Lua actions switch the active set, assign a skill group to a weapon slot, and measure every group in the set it belongs to, restoring the build snapshot afterwards. TypeScript services normalize groups to sets, build a deterministic map/rotation model from the measured stats, evaluate phase-specific EHP scenarios, combine persistent cross-set effects, and score the result. A thin MCP handler formats the report.

**Tech Stack:** Lua (PoB2 `pob_ops`), TypeScript ESM, Node 22, Jest, PoB2 0.23.1 / PoE2 0.5, existing `PoBLuaApiClient`, existing PoE2 client tables in `tools/poe2/`.

**Spec:** `docs/superpowers/specs/2026-11-28-weapon-swap-map-evaluation-design.md`

## Global Constraints

- Game is **PoE2 0.5**, PoB2 **0.23.1**. Do not port PoE1 constants, mods or boss presets.
- Every number that is not measured must be listed in `assumptions` or `not_modeled`; no silent zero.
- Do not edit `AGENTS.md` in this plan.
- Builds for experiments and tests go under `builds/2026-11-28_weapon-set-eval/`; do not touch user builds.
- Keep existing MCP tools and schemas working; `evaluate_map` is additive.
- Measurement actions (`measure_weapon_sets`) must snapshot/restore the in-memory build; a failed restore must return an error, not partial stats. State-changing actions (`set_weapon_set`, `set_skill_slot`) change only the stated state and must report the resulting state.
- `WeaponSwapSpeed = 0` in PoB2 0.23.1 is a known data gap; default to 250 ms and report the source.
- Base movement speed is 3.7 m/s (`Data/Misc.lua:243`, `base_speed = 37`, 10 units = 1 metre).
- T15 map level is 79; map boss HP is `LifeMultiplier` 250% of `DefaultMonsterStats(79)` — the median of 129 regular map bosses with `BossHealthBar` in `MonsterVarieties` (p25 250% / p75 288%), applied to the level-79 base. The map-boss hit is PoB2's `Boss` default (`monsterDamage × 1.5 × 4 / 4.4`, `Modules/Data.lua:290–291`), not the client `DamageMultiplier`. `MonsterMapDifficulty(79)` and `MonsterMapBossDifficulty(79)` are both 0%, which is why the level-79 base is used directly.
- EHP gate is phase-specific: clear set vs packs/rares/volley, boss set vs boss/slam/volley, swap window vs the worse set. Full matrix is reported as risk, not used as the gate. The gate threshold is `1 + ehpBuffer`; the `+30%` check is a **stress test** (`k* = margin / (1 + ehpBuffer)`), not a second gate.
- Balanced score uses three **disjoint** axes: `DPS_boss`, `R_score = min(EHP_margin, rSat)`, `T_clear` (map time without the boss). `T_map = T_clear + T_boss` is reported and gated but does not enter the score, so boss DPS is not counted twice.
- Unknown scenario → `risk`, never `pass`.
- Direct-damage builds only in v1; minion/totem/brand multi-entity builds are detected and refused explicitly.

## Review Focus

- **Imported builds have no group slots.** A wrong inference silently measures a crossbow skill with a staff and can report zero or wrong DPS. Every assigned group must carry a `reason`, and an unresolved group must be reported, not guessed.
- **Main-skill exception in PoB2.** A group whose slot belongs to the inactive set is still calculated if it is the main group. The measurement must skip inactive groups rather than trust the main-skill output.
- **`WeaponSwapSpeed = 0`.** Using PoB2's value literally removes all swap cost; the fallback and its source must be visible.
- **Unknown EHP scenarios.** A missing boss slam/ailment must produce `risk`, not a green gate.
- **Map boss outliers.** `LifeMultiplier` ranges 150–608% across regular map bosses and up to 1820% for pinnacles/unique maps; using an outlier changes `T_boss` by several times. The profile must use the documented median 250% life and print it; the hit is PoB2's `Boss` default, not the client `DamageMultiplier`.
- **Double counting DPS.** If `T_map` (which contains boss time) sits in the score next to `DPS_boss`, boss DPS is weighted twice. The score must use `T_clear`; `T_map` stays in the gate and the report.
- **Runaway EHP reward.** `ln(EHP_margin)` without saturation pays for stacking defense past the gate. The score uses `min(EHP_margin, rSat)`; the gate keeps the raw margin and the stress test reports `k*`.
- **Minion/totem/brand builds.** Treating a minion group as a player hit understates or zeroes DPS; detect and refuse explicitly in v1.

---

## File Structure

- `lua/pob_ops.lua` — new actions `set_weapon_set`, `set_skill_slot`, `measure_weapon_sets`.
- `lua/vanilla_stdio_bridge.lua` — register the three action handlers in the stdio whitelist.
- `src/pobLuaBridge.ts` — typed bridge methods and result types.
- `src/handlers/luaHandlers.ts` — MCP handlers for the two state-changing actions.
- `src/server/toolSchemas.ts` — `set_weapon_set`, `set_skill_slot`, `evaluate_map` schemas.
- `src/server/toolRouter.ts` — routing for the three tools.
- `src/index.ts` — register `evaluate_map` in the tool list.
- `src/types/weaponSet.ts` — shared measurement/assignment types.
- `src/services/weaponSetService.ts` — group→set/role assignment and measurement wrapper.
- `src/services/poe2MapData.ts` — T15 profile, map mods, target boss.
- `src/services/mapModel.ts` — coverage and map-time model.
- `src/services/ehpScenarios.ts` — phase-specific EHP margins/risk matrix.
- `src/services/crossSetEffects.ts` — DoT carryover, exposure/curse, ground, proliferation.
- `src/services/mapEvaluationService.ts` — orchestration, gates, score, report data.
- `src/handlers/mapEvaluationHandlers.ts` — MCP text report.
- `tests/unit/*.test.ts` — pure service tests.
- `tests/poe2/weapon-set-actions.mjs`, `tests/poe2/weapon-set-measure.mjs`, `tests/poe2/map-evaluation.mjs` — live PoB2 gates.

---

### Task 1: Lua `set_weapon_set` + bridge + MCP tool

**Files:**
- Modify: `lua/pob_ops.lua` (after `M.list_item_sets`)
- Modify: `lua/vanilla_stdio_bridge.lua` (register the handler near `handlers.list_item_sets`, line ~607)
- Modify: `src/pobLuaBridge.ts` (near `listItemSets`)
- Modify: `src/handlers/luaHandlers.ts` (near `handleListItemSets`)
- Modify: `src/server/toolSchemas.ts` (Lua schemas)
- Modify: `src/server/toolRouter.ts` (Lua cases)
- Test: `tests/poe2/weapon-set-actions.mjs`

**Interfaces:**
- Consumes: existing `M.list_item_sets`, `M.get_main_output`.
- Produces:
  - Lua `M.set_weapon_set({ useSecondWeaponSet: boolean })` → `list_item_sets()` shape or `nil, error`.
  - Bridge `setWeaponSet(useSecondWeaponSet: boolean): Promise<ItemSetList>`.
  - Handler `handleSetWeaponSet(context, useSecondWeaponSet: boolean)`.
  - Tool `set_weapon_set` with `use_second_weapon_set: boolean` required.

- [ ] **Step 1: Write the failing live test**

Create `tests/poe2/weapon-set-actions.mjs` following `tests/poe2/points.mjs`; skip when PoB2 or `builds/2026-11-28_weapon-set-eval/sticky-oil.xml` is missing. Load that XML with `client.loadBuildXml` before the assertions. Assert:

```js
const stats = ["Life", "TotalEHP"];
const close = (a, b) => Object.keys(b).every(k => Math.abs((a[k] ?? 0) - b[k]) <= 1e-6 * Math.max(1, Math.abs(b[k])));
const before = await client.getStats(stats);
const sets = await client.listItemSets();
assert.equal(sets.itemSets.find(s => s.active).useSecondWeaponSet, false);
const after = await client.setWeaponSet(true);
assert.equal(after.itemSets.find(s => s.active).useSecondWeaponSet, true);
const set2 = await client.getStats(stats);
assert.ok(!close(set2, before), "weapon set 2 must change at least one stat");
await client.setWeaponSet(false);
assert.ok(close(await client.getStats(stats), before), "A→B→A must restore the same stats");
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run build && node tests/poe2/weapon-set-actions.mjs`
Expected: FAIL because `setWeaponSet` is not a function.

- [ ] **Step 3: Implement the Lua action and bridge**

In `lua/pob_ops.lua`:

```lua
function M.set_weapon_set(params)
  if not build or not build.itemsTab or not build.itemsTab.activeItemSet then
    return nil, 'items not initialized'
  end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  local value = params.useSecondWeaponSet == true
  build.itemsTab.activeItemSet.useSecondWeaponSet = value
  if build.itemsTab.PopulateSlots then build.itemsTab:PopulateSlots() end
  if build.configTab and build.configTab.BuildModList then build.configTab:BuildModList() end
  build.buildFlag = true
  M.get_main_output()
  return M.list_item_sets()
end
```

Add `handlers.set_weapon_set = op(BuildOps.set_weapon_set, 'result')` in `lua/vanilla_stdio_bridge.lua` near `handlers.list_item_sets`; without this registration the stdio bridge answers `unknown action`.

Add `async setWeaponSet(value: boolean): Promise<ItemSetList>` in `src/pobLuaBridge.ts` calling action `set_weapon_set` with `{ useSecondWeaponSet: value }`.

Add `handleSetWeaponSet` in `src/handlers/luaHandlers.ts`; output `Active weapon set: 1|2`, item-set title and flag. Add schema `set_weapon_set` and router case.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run build && node tests/poe2/weapon-set-actions.mjs`
Expected: `PASS weapon-set action: ...`.

- [ ] **Step 5: Commit**

```bash
git add lua/pob_ops.lua lua/vanilla_stdio_bridge.lua src/pobLuaBridge.ts src/handlers/luaHandlers.ts src/server/toolSchemas.ts src/server/toolRouter.ts tests/poe2/weapon-set-actions.mjs
git commit -m "feat: switch active weapon set through MCP"
```

---

### Task 2: Lua `set_skill_slot` + bridge + MCP tool

**Files:**
- Modify: `lua/pob_ops.lua`
- Modify: `lua/vanilla_stdio_bridge.lua`
- Modify: `src/pobLuaBridge.ts`
- Modify: `src/handlers/luaHandlers.ts`
- Modify: `src/server/toolSchemas.ts`
- Modify: `src/server/toolRouter.ts`
- Test: `tests/poe2/weapon-set-actions.mjs` (extend Task 1 test)

**Interfaces:**
- Consumes: `build.skillsTab.skillSets`, `build.itemsTab.slots`.
- Produces:
  - Lua `M.set_skill_slot({ groupIndex: number, slot: string|nil })` → `{ groupIndex, slot, enabled }`.
  - Bridge `setSkillSlot(groupIndex: number, slot: string | null): Promise<{ groupIndex: number; slot: string | null }>`.
  - Handler `handleSetSkillSlot(context, groupIndex: number, slot: string | null)`.
  - Tool `set_skill_slot` with `group_index: number`, `slot: string | null`.
  - `M.get_skills()` / `getSkills()` gain `weaponTypes: string[][]`, `skillTypes: string[]` and `supportGems: string[]` per group, resolved as described in Task 3.

- [ ] **Step 1: Extend the failing live test**

```js
const skills = await client.getSkills();
const groupIndex = skills.groups[0].index;
assert.ok(Array.isArray(skills.groups[0].skillTypes), "get_skills must expose skillTypes");
assert.ok(Array.isArray(skills.groups[0].weaponTypes), "get_skills must expose weaponTypes");
assert.ok(Array.isArray(skills.groups[0].supportGems), "get_skills must expose supportGems");
await client.setSkillSlot(groupIndex, "Weapon 1");
assert.equal((await client.getSkills()).groups[0].slot, "Weapon 1");
await assert.rejects(() => client.setSkillSlot(groupIndex, "Not A Slot"));
await client.setSkillSlot(groupIndex, null);
assert.equal((await client.getSkills()).groups[0].slot, null);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/poe2/weapon-set-actions.mjs`
Expected: FAIL because `setSkillSlot` is not a function.

- [ ] **Step 3: Implement**

In `lua/pob_ops.lua`, find the active skill set, get `socketGroupList[groupIndex]`, validate `build.itemsTab.slots[slot]` when `slot` is non-nil, set `socketGroup.slot`, call `build.skillsTab:ProcessSocketGroup(socketGroup)` if present, `build.buildFlag = true`, `M.get_main_output()`, return `{ groupIndex, slot, enabled = socketGroup.enabled == true }`.

Also extend `M.get_skills()`: for each group, take `group.displaySkillList[group.mainActiveSkill or 1].activeEffect.grantedEffect`, collect `weaponTypes` as a list of the weapon-type names present in each entry of `grantedEffect.weaponTypes`, and `skillTypes` as the names of the `SkillType` enum values present in `grantedEffect.skillTypes` (build a reverse map from `pairs(SkillType)` once); collect `supportGems` as the `nameSpec` of every gem in `group.gemList` with `gem.skillId:find("Support")`. Groups without a granted effect get empty arrays, not `nil`.

Add `handlers.set_skill_slot = op(BuildOps.set_skill_slot, 'result')` in `lua/vanilla_stdio_bridge.lua`. Add bridge method, handler, schema and router case; update the `getSkills` result type with `weaponTypes: string[][]`, `skillTypes: string[]` and `supportGems: string[]`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run build && node tests/poe2/weapon-set-actions.mjs`
Expected: PASS, including the invalid-slot rejection.

- [ ] **Step 5: Commit**

```bash
git add lua/pob_ops.lua lua/vanilla_stdio_bridge.lua src/pobLuaBridge.ts src/handlers/luaHandlers.ts src/server/toolSchemas.ts src/server/toolRouter.ts tests/poe2/weapon-set-actions.mjs
git commit -m "feat: assign skill groups to weapon slots"
```

---

### Task 3: Lua `measure_weapon_sets` + bridge

**Files:**
- Modify: `lua/pob_ops.lua` (after `M.apply_batch`, so the local `finiteNumbers` at line ~1972 is in scope)
- Modify: `lua/vanilla_stdio_bridge.lua` (register `handlers.measure_weapon_sets`)
- Modify: `src/pobLuaBridge.ts`
- Create: `src/types/weaponSet.ts` (measurement types: `WeaponSet`, `DamageType`, `SetDefense`, `MeasuredSetStats`, `MeasuredWeaponGroup`, `WeaponSetMeasurement`; Task 4 adds `GroupRole`/`AssignedGroup`)
- Create: `tests/poe2/weapon-set-measure.mjs`

**Interfaces:**
- Consumes: `build:SaveDB`, `_G.loadBuildFromXML`, `M.get_main_output`.
- Produces:
  - Lua `M.measure_weapon_sets({ groups?, config? })` → JSON-safe table.
  - Bridge `measureWeaponSets(params): Promise<WeaponSetMeasurement>`.

`WeaponSetMeasurement` shape (also in `src/types/weaponSet.ts` in Task 4):

```ts
export interface WeaponSetMeasurement {
  groups: MeasuredWeaponGroup[];
  weaponTypes: Record<"1" | "2", string[]>;
  weaponSwapSpeedMs: number;
  weaponSwapSpeedMod: number;
  activeItemSetId: number;
  restored: boolean;
}
```

- [ ] **Step 1: Write the failing live test**

Create `tests/poe2/weapon-set-measure.mjs` following Task 1's setup; load `builds/2026-11-28_weapon-set-eval/sticky-oil.xml`, skip when PoB2 or the fixture is missing.

```js
const skills = await client.getSkills();
await client.setSkillSlot(skills.groups[0].index, "Weapon 1");
const stats = ["Life", "TotalEHP", "CombinedDPS"];
const close = (a, b) => Object.keys(b).every(k => Math.abs((a[k] ?? 0) - b[k]) <= 1e-6 * Math.max(1, Math.abs(b[k])));
const before = await client.getStats(stats);
const m = await client.measureWeaponSets({});
assert.ok(m.restored, "measurement must restore the build");
assert.ok(m.groups.length > 0);
assert.ok(Array.isArray(m.weaponTypes["1"]) && Array.isArray(m.weaponTypes["2"]),
  "measurement must report the equipped weapon types per set");
const g = m.groups.find(x => x.slot === "Weapon 1 Swap") ?? m.groups[0];
assert.ok(g.perSet["1"] && g.perSet["2"]);
assert.ok(g.perSet["1"].defense?.maximumHitTaken.Physical > 0, "defense must be measured per group");
assert.ok(Number.isFinite(g.perSet["1"].defense?.shockAvoidChance), "shock avoid chance must be measured");
const differs = m.groups.some(x =>
  Math.abs((x.perSet["1"].combinedDps ?? 0) - (x.perSet["2"].combinedDps ?? 0)) > 0.01);
assert.ok(differs, "at least one group must differ between weapon sets");
const slotted = m.groups.find(x => x.slot === "Weapon 1" || x.slot === "Weapon 1 Swap");
if (slotted) {
  const inactiveSet = slotted.slot.endsWith("Swap") ? "1" : "2";
  assert.equal(slotted.perSet[inactiveSet].available, false,
    "a group in the inactive weapon set must be skipped, not measured through the main-skill exception");
}
assert.ok(close(await client.getStats(stats), before), "measurement must restore the same stats");
await client.setSkillSlot(skills.groups[0].index, null);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/poe2/weapon-set-measure.mjs`
Expected: FAIL because `measureWeaponSets` is not a function.

- [ ] **Step 3: Implement the measurement action**

Snapshot `local snapshot = build:SaveDB('weapon-set-measure')`. If `params.config` is a table, call `M.set_config(params.config)` and fail if rejected.

For each set (`false`, `true`):
- Set `build.itemsTab.activeItemSet.useSecondWeaponSet`, `PopulateSlots`, `BuildModList`.
- Read set-level swap stats once from `M.get_main_output()`: `WeaponSwapSpeed`, `WeaponSwapSpeedMod`.
- Collect `weaponTypes[setIndex]` from equipped weapon slots: iterate `build.itemsTab.slots`, keep slots whose `slotName` starts with `Weapon` and whose `weaponSet == setIndex`, take `build.itemsTab.items[slot.selItemId].type` when `selItemId ~= 0`, dedupe and sort. Empty list means “no weapon”, not an error.
- For each group index in the active skill set:
  - If an explicit override slot is given, validate and set it temporarily.
  - If `group.slot` is non-nil and (`build.itemsTab.slots[group.slot]` is missing or its `weaponSet` is non-nil and `~= setIndex`), record `available=false`, `reason="inactive weapon set"` (or `"unknown slot"`), skip (do not set it as main).
  - Otherwise set `build.mainSocketGroup = groupIndex` **and** `build.calcsTab.input.skill_number = groupIndex` (the same pair `M.set_main_selection` uses), call `M.get_main_output()`, read the offensive keys listed in the design; record `weaponTypes`/`skillTypes` from `group.displaySkillList[group.mainActiveSkill or 1].activeEffect.grantedEffect` when present, and `supportGems` from `group.gemList` support gems. `skillTypes` in PoB2 is keyed by the numeric `SkillType` enum; map the keys back to names via `pairs(SkillType)` before returning them. `weaponTypes` is keyed by weapon-type names already.
  - Read the group's defense from the same output: `PhysicalMaximumHitTaken`/`FireMaximumHitTaken`/`ColdMaximumHitTaken`/`LightningMaximumHitTaken`/`ChaosMaximumHitTaken`, `PhysicalDotEHP`/`FireDotEHP`/`ColdDotEHP`/`LightningDotEHP`/`ChaosDotEHP`, `TotalNumberOfHits`, `EffectiveMovementSpeedMod`, `ManaRegenRecovery`, `ManaLeechGainRate`, `LifeRegenRecovery`, `LifeLeechGainRate`, `ShockAvoidChance`, `FreezeAvoidChance`; store as `defense`. `MaximumHitTaken` depends on enemy damage multipliers (`CalcDefence.lua:3734–3774`), not on a configured hit amount, so no per-type defense configs are needed.
  - Each group entry uses **camelCase keys exactly matching `MeasuredSetStats`**: `combinedDps`, `totalDps`, `averageDamage`, `speed`, `areaOfEffectRadiusMetres`, `projectileCount`, `chainMax`, `pierceCount`, `totalDotDps`, `igniteDps`, `igniteDuration`, `manaCost`, `manaPerSecondCost`, `manaUnreserved`, `manaRegenRecovery`, `manaLeechGainRate`, `lifeCost`, `lifePerSecondCost`, `lifeUnreserved`, plus the `defense` block described above; do not leak raw PoB keys.
  - Do not mutate the group's `slot` unless an override was supplied; restore overrides after the loop.
- Save `originalMainSocketGroup = build.mainSocketGroup` and `originalSkillNumber = build.calcsTab.input.skill_number` before the loop. Restore snapshot via `pcall(_G.loadBuildFromXML, snapshot, buildName)`, then set `build.mainSocketGroup` and `build.calcsTab.input.skill_number` back to the saved values and call `M.get_main_output()`; verify with the existing `finiteNumbers` pattern from `M.apply_batch` (`lua/pob_ops.lua:2069–2100`): every pre-measurement stat must match within `1e-6`; on mismatch return `nil, 'ROLLBACK FAILED …'` instead of `restored=true`. `restored=true` only when the verification passes.
- Return `groups`, `weaponTypes`, `weaponSwapSpeedMs`, `weaponSwapSpeedMod`, `activeItemSetId`, `restored`.

Add `measureWeaponSets` to the bridge with the result type, and register `handlers.measure_weapon_sets = op(BuildOps.measure_weapon_sets, 'result')` in `lua/vanilla_stdio_bridge.lua`. No MCP tool is required in this task.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run build && node tests/poe2/weapon-set-measure.mjs`
Expected: `PASS weapon-set measure: groups=... restored=true`.

- [ ] **Step 5: Commit**

```bash
git add lua/pob_ops.lua lua/vanilla_stdio_bridge.lua src/pobLuaBridge.ts src/types/weaponSet.ts tests/poe2/weapon-set-measure.mjs
git commit -m "feat: measure both weapon sets in one Lua call"
```

---

### Task 4: `weaponSetService` — types, roles, set assignment

**Files:**
- Modify: `src/types/weaponSet.ts` (add `GroupRole` and `AssignedGroup`)
- Create: `src/services/weaponSetService.ts`
- Test: `tests/unit/weaponSetService.test.ts`

**Interfaces:**
- Consumes: `WeaponSetMeasurement`, `ItemSetList`, item list.
- Produces:
  - `detectGroupRole(group: MeasuredWeaponGroup): GroupRole`
  - `assignGroups(input: { groups: MeasuredWeaponGroup[]; weaponTypes: Record<"1" | "2", string[]> }): AssignedGroup[]`
  - `measureBuildWeaponSets(client: PoBLuaApiClient, params?: { config?: Record<string, unknown> }): Promise<WeaponSetMeasurement>`

- [ ] **Step 1: Write failing unit tests**

Cover:
- explicit slot `"Weapon 1 Swap"` → set 2, reason `explicit slot`;
- explicit slot `"Helmet"` does not pin a set; the group falls through to the weapon/DPS rule;
- no slot, `group.weaponTypes: [["Crossbow"]]`, `weaponTypes["2"] = ["Crossbow"]` → set 2;
- no slot/weapon match, set 1 DPS 100, set 2 DPS 250 → set 2, reason `higher dps`;
- tie → set 1, reason `tie default`;
- `skillTypes: ["Movement"]` → `move`; `"AppliesCurse"` → `utility`; high area DPS → `clear`; high single-target DPS → `boss`;
- `skillTypes: ["Minion"]`/`["SummonsTotem"]`/`["Brand"]`/`["Triggered"]` → role `unknown` with reason `v1 unsupported entity/trigger skill`; `["Totemable"]` alone stays a direct-damage role;
- `measureBuildWeaponSets` throws when the bridge returns `restored=false`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/weaponSetService.test.ts --runInBand`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement the types and service**

`src/types/weaponSet.ts` already has the measurement types from Task 3; add `GroupRole` and `AssignedGroup`. The full type block below is the canonical shape (Task 3 created the subset):

```ts
export type WeaponSet = 1 | 2;
export type DamageType = "Physical" | "Fire" | "Cold" | "Lightning" | "Chaos";
export type GroupRole = "clear" | "boss" | "move" | "utility" | "unknown";

export interface SetDefense {
  maximumHitTaken: Record<DamageType, number>;
  dotEhp: Record<DamageType, number>;
  totalNumberOfHits: number;
  effectiveMovementSpeedMod: number;
  manaRegenRecovery: number;
  manaLeechGainRate: number;
  lifeRegenRecovery: number;
  lifeLeechGainRate: number;
  shockAvoidChance: number;
  freezeAvoidChance: number;
}

export interface MeasuredSetStats {
  available: boolean;
  reason?: string;
  combinedDps?: number;
  totalDps?: number;
  averageDamage?: number;
  speed?: number;
  areaOfEffectRadiusMetres?: number;
  projectileCount?: number;
  chainMax?: number;
  pierceCount?: number;
  totalDotDps?: number;
  igniteDps?: number;
  igniteDuration?: number;
  manaCost?: number;
  manaPerSecondCost?: number;
  manaUnreserved?: number;
  manaRegenRecovery?: number;
  manaLeechGainRate?: number;
  lifeCost?: number;
  lifePerSecondCost?: number;
  lifeUnreserved?: number;
  defense?: SetDefense;
}

export interface MeasuredWeaponGroup {
  groupIndex: number;
  label: string;
  slot: string | null;
  weaponTypes: string[][];
  skillTypes: string[];
  supportGems: string[];
  perSet: Record<"1" | "2", MeasuredSetStats>;
}

export interface WeaponSetMeasurement {
  groups: MeasuredWeaponGroup[];
  weaponTypes: Record<"1" | "2", string[]>;
  weaponSwapSpeedMs: number;
  weaponSwapSpeedMod: number;
  activeItemSetId: number;
  restored: boolean;
}

export interface AssignedGroup extends MeasuredWeaponGroup {
  set: WeaponSet | null;
  role: GroupRole;
  reason: string;
}
```

`detectGroupRole` rules in order, using the client's `SkillType` names (`Data/Global.lua:345`):
1. any `skillTypes` containing `Movement`/`Travel`/`Blink` → `move`;
2. `Aura`/`Herald`/`Banner`/`Guard`/`Warcry`/`AppliesCurse`/`Hex`/`Mark` and no offensive DPS → `utility`;
3. `Minion`/`SummonsTotem`/`Brand`/`RemoteMined`/`Trapped`/`Triggered`/`InbuiltTrigger` → `unknown` (v1 refusal); `Totemable`/`Mineable`/`Trappable` alone are support permissions, not entity/trigger skills, and do not trigger refusal;
4. highest `combinedDps` with `Area`/`Projectile`/`Chains`/`Nova` → `clear`;
5. else highest `combinedDps` → `boss`;
6. no DPS → `utility`.

`assignGroups` applies the design's four-step order and fills `reason`. Only weapon slots (`Weapon 1`, `Weapon 2`, `Weapon 1 Swap`, `Weapon 2 Swap`) pin a set; `Helmet`/`Body Armour`/`Gloves`/`Boots`/jewellery slots are available in both sets and fall through to the weapon/DPS rules. An unresolved group gets `set: null`, `role: "unknown"` and a reason, and is excluded from the rotation.

`measureBuildWeaponSets` calls `client.measureWeaponSets({ config: params?.config })` and throws if `restored !== true`; a measurement that could not restore the build must never be used.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest tests/unit/weaponSetService.test.ts --runInBand`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/types/weaponSet.ts src/services/weaponSetService.ts tests/unit/weaponSetService.test.ts
git commit -m "feat: assign weapon sets and roles to skill groups"
```

---

### Task 5: `poe2MapData` + `mapModel`

**Files:**
- Create: `src/services/poe2MapData.ts`
- Create: `src/services/mapModel.ts`
- Test: `tests/unit/mapModel.test.ts`

**Interfaces:**
- Produces:
  - `getMapProfile(input: { tier: number; mods: MapModProfile }): MapProfile`
  - `getTargetBoss(query: string, resistances?: { fire: number; cold: number; lightning: number; chaos: number }): TargetBoss`
  - `MAP_MOD_PROFILE: MapModProfile`
  - `packCoverage(clear: ClearSkillModel, packSize: number): number`
  - `simulateMapTime(input: MapTimeInput): MapTimeBreakdown`

```ts
export interface MapModProfile {
  fecundLifePct: number;          // 45
  savageDamagePct: number;        // 24
  resistantElementalPct: number;  // 40
  resistantChaosPct: number;      // 25
  titansBossLifePct: number;      // 35
  burningPhysAsFirePct: number;   // 100
  bufferedEsPct: number;          // 45
}

export interface MapProfile {
  level: number;
  monsterLife: number;
  monsterDamage: number;
  monsterHit: number;
  monsterElementalResist: number;
  monsterChaosResist: number;
  bossLife: number;
  bossHit: number;
  monsterLifeMultiplier: number;
  bossLifeMultiplier: number;
  monsterDamageMultiplier: number;
  packCount: number;
  packSize: number;
  rareCount: number;
  pathLengthUnits: number;
  baseMoveSpeedMps: number;
}
```

`monsterElementalResist`/`monsterChaosResist` are the **map-mod** deltas (+40/+25), not total monster resistance: base `MonsterResistances` tiers are not decoded in `tools/poe2/data/monsters.mjs`, so the profile assumes base 0 and prints that in `notModeled`. `level = 64 + tier` for the standard map ladder (T1 = 65, T15 = 79); `getMapProfile` clamps to the `DefaultMonsterStats` range and throws if the row is missing.

`MapTimeInput` includes `{ profile; movementSpeedMod; hasMovementSkill; movementSkillBonusMps; clear: ClearSkillModel; bossDps; swapsClear; swapsBoss; swapMs; utilityCastSeconds }`. `ClearSkillModel` is `{ dps: number; castTime: number; radius: number; projectiles: number; chains: number; pierce: number }`. `utilityCastSeconds` is the sum of pre-boss utility casts from `crossSet.utilityActions` (0 when none). `monsterLife`/`bossLife`/`monsterDamage`/`monsterHit`/`bossHit` are base values; multipliers are applied by `simulateMapTime` and the EHP scenario builder.

`MapTimeBreakdown` includes `{ moveSeconds; packsSeconds; raresSeconds; bossSeconds; swapsClearSeconds; swapsBossSeconds; swapsSeconds; utilitySeconds; clearSeconds; totalSeconds; totalMinutes }`, where `clearSeconds = moveSeconds + packsSeconds + raresSeconds + swapsClearSeconds` and `totalSeconds = clearSeconds + bossSeconds + swapsBossSeconds + utilitySeconds`. The caller passes the clear-phase swap count and the boss-phase swap count separately (`swapsClear`, `swapsBoss`) so the two phases never share a swap.

`TargetBoss` includes `name`, `level`, `hp`, `damage`, `fireResist`, `coldResist`, `lightningResist`, `chaosResist`, `resistanceSource`. `getTargetBoss` reads the encounter list and HP from `tools/poe2/pinnacle.mjs`; import it with the same `ROOT` + `pathToFileURL` pattern as `src/services/poe2BossData.ts:35–52`, because the built server runs from `dist/` and a bare relative import would not resolve. Boss-specific resistances are **not** decoded by tier; `getTargetBoss` uses PoB2's `Pinnacle` preset defaults 50/50/50/0 (`ConfigOptions.lua:2094–2098`), and `evaluateMap` uses the `Boss` defaults 30/30/30/0 for the map boss (`ConfigOptions.lua:2011–2015`); a caller override sets `resistanceSource = "override"`. The report still lists "boss-specific resistances not decoded" in `notModeled`. It must throw when the name is unknown, not fall back silently. A campaign-only encounter (`campaign: true` in `pinnacle.mjs`) is rejected with a clear "use a pinnacle encounter" error, because its `WorldAreas` row is not endgame-scaled. The pinnacle config uses `enemyLevel = max(82, targetBoss.level)` because PoB2 enforces a minimum of 82 for pinnacles (`ConfigOptions.lua:2100`); `DPS_ref` keeps the HP derived from the encounter row.

- [ ] **Step 1: Write failing unit tests**

Assert T15:
```ts
const p = getMapProfile({ tier: 15, mods: MAP_MOD_PROFILE });
assert.equal(p.level, 79);
assert.equal(p.monsterLife, 24852);
assert.equal(p.monsterDamage, 324.19);
assert.equal(p.monsterHit, 110.52); // 324.19 * 1.5 / 4.4
assert.equal(p.bossLife, 62130); // 24852 * 2.5
assert.equal(p.bossHit, 442.08); // 324.19 * 1.5 * 4 / 4.4
assert.equal(p.monsterLifeMultiplier, 2.1025); // Fecund 1.45 × Buffered 1.45
assert.equal(p.bossLifeMultiplier, 2.838375); // × Titan's 1.35
assert.equal(p.monsterDamageMultiplier, 1.24); // Savage
assert.equal(p.monsterElementalResist, 40); // map-mod delta only; base resistance not modelled
assert.equal(p.monsterChaosResist, 25);
```
Assert coverage: radius 4 / 8-pack → 8; radius 1 → 1; 4 projectiles → 4; radius 1 + 4 projectiles → 4.25 (union, not sum).
Assert time: doubling clear DPS halves the DPS-dependent part of `packs` (the `+0.3` per-pack overhead does not halve); doubling boss DPS halves the DPS-dependent part of `boss` (the `+3` ramp does not halve); `swapsClear: 2` adds exactly `2 * swapMs / 1000` to `clearSeconds` and nothing to `bossSeconds`; `swapsBoss: 1` adds one swap to `totalSeconds` only; `utilityCastSeconds: 2` adds exactly 2 s to `totalSeconds`; movement scales with `EffectiveMovementSpeedMod`; `hasMovementSkill: true` reduces `move` by the 0.5 m/s bonus; a 250 ms swap adds 0.25 s per swap, matching the fallback used by the service; `totalSeconds === clearSeconds + bossSeconds + swapsBossSeconds + utilitySeconds`.
Assert target boss: `getTargetBoss("The Arbiter of Ash").hp > 0`; `getTargetBoss("The Arbiter of Ash").resistanceSource === "pob2-default"`; its `fireResist === 50` and `chaosResist === 0`; `getTargetBoss("The Arbiter of Ash", { fire: 10, cold: 20, lightning: 30, chaos: 5 }).resistanceSource === "override"` and `fireResist === 10`; an unknown name throws.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/mapModel.test.ts --runInBand`
Expected: FAIL because the modules do not exist.

- [ ] **Step 3: Implement**

`poe2MapData.ts` reads `DefaultMonsterStats` through `tools/poe2/data/monsters.mjs` (dynamic import via the `ROOT` + `pathToFileURL` pattern from `poe2BossData.ts:35–52`), reads `mapDifficulty(79)`/`bossDifficulty(79)` and applies their `map_hidden_monster_life_+%_final`/`map_hidden_monster_damage_+%_final` stats (0 at level 79 in 0.5.5h, but not hardcoded), rounds `monsterDamage`/`monsterHit`/`bossHit` to 2 decimals, then applies `MAP_MOD_PROFILE`, with `mapModEffect = 1` and the T3 roll taken at its midpoint (`Data/ModMap.lua:33–120`):
- `Fecund` (T3 40–49% more life, mid-roll 45%): monster life × 1.45;
- `Savage` (T3 22–25% increased damage, mid-roll 24%): monster damage × 1.24;
- `Resistant` (T3): +40% elemental, +25% chaos;
- `Titan's` (T3 35% increased unique-boss life, 70% increased AoE): boss life × 1.35; the AoE half is `notModeled`;
- `Burning` (T3 90–110% extra physical as fire, mid-roll 100%): boss/monster fire hit += physical hit;
- `Buffered` (T3 40–49% of maximum life as extra maximum ES, mid-roll 45%): effective monster/boss pool × 1.45 (report as `effectiveLifeMultiplier`; the ES is not mitigated differently from life in this model).
- `monsterHit`/`bossHit` are PoB2's default single hits (`Modules/Data.lua:290–291`: `normalEnemyDPSMult = 1 / 4.4`, `stdBossDPSMult = 4 / 4.4`): `monsterHit = round(monsterDamage × 1.5 / 4.4)`, `bossHit = round(monsterDamage × 1.5 × 4 / 4.4)`. `monsterDamage` is the base table value, not a hit; do not use it directly in the EHP gate.
- `bossLife` = `monsterLife × 2.5` × `bossDifficulty(79)` life stats (0 at 79); `bossHit` is the map-boss hit before `monsterDamageMultiplier` and includes `bossDifficulty(79)` damage stats (0 at 79).
The profile prints all six names, tiers, chosen rolls and multipliers; unmapped mods go to `notModeled`.

`mapModel.ts` implements `packCoverage` and `simulateMapTime`:
- `coverage = clamp(packSize * (1 - (1 - areaFraction) * (1 - projectileFraction) * (1 - chainFraction)), 1, packSize)` — union coverage, so area and projectiles do not double-count the same pack;
- `areaFraction = min(1, (radius / 4) ** 2)`;
- `projectileFraction = min(1, projectiles / packSize)`;
- `chainFraction = min(1, (chainMax + pierceCount) / packSize)`;
- `tPack = max(clear.castTime, (monsterLife * monsterLifeMultiplier * packSize) / (clear.dps * coverage)) + 0.3`; `clear.castTime` is `1 / speed` from the measured skill;
- `tRare = max(clear.castTime, (monsterLife * bossLifeMultiplier * 2.5) / clear.dps) + 0.5` — `bossLifeMultiplier` carries `Titan's`, which the client applies to `RareOrUnique`, not only the unique boss; the 2.5 rare-life factor is a model parameter; the rare is a single-target check of the clear skill, so `T_clear` stays disjoint from `DPS_boss`;
- `tBoss = (bossLife * bossLifeMultiplier) / bossDps + 3`;
- `tMove = pathLengthUnits / ((baseMoveSpeedMps + (hasMovementSkill ? movementSkillBonusMps : 0)) * movementSpeedMod)`; `movementSkillBonusMps` defaults to 0.5 and is printed as an assumption;
- `tSwapsClear = swapsClear * swapMs / 1000`, `tSwapsBoss = swapsBoss * swapMs / 1000`, `tSwaps = tSwapsClear + tSwapsBoss`;
- return `{ moveSeconds, packsSeconds, raresSeconds, bossSeconds, swapsClearSeconds, swapsBossSeconds, swapsSeconds, utilitySeconds, clearSeconds, totalSeconds, totalMinutes }`; assert `totalSeconds === clearSeconds + bossSeconds + swapsBossSeconds + utilitySeconds`; the service reports `tBossSeconds = bossSeconds + swapsBossSeconds + utilitySeconds` and `tMapMinutes = totalMinutes`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest tests/unit/mapModel.test.ts --runInBand`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/services/poe2MapData.ts src/services/mapModel.ts tests/unit/mapModel.test.ts
git commit -m "feat: add T15 map profile and time model"
```

---

### Task 6: `ehpScenarios` — phase-specific margins and risk matrix

**Files:**
- Create: `src/services/ehpScenarios.ts`
- Test: `tests/unit/ehpScenarios.test.ts`

**Interfaces:**
- Produces:
  - `evaluateEhpPhase(input: EhpPhaseInput): EhpPhaseResult`
  - `EhpPhaseInput`: `{ set: WeaponSet; maxHit: Record<DamageType, number>; dotEhp: Record<DamageType, number>; totalNumberOfHits: number; incomingHits: Record<DamageType, number>; incomingDotDps: Record<DamageType, number>; volleyHits: number; buffer: number; hasShockImmunity: boolean; hasFreezeImmunity: boolean }`
  - `EhpPhaseResult`: `{ margin: number; matrix: EhpCell[]; flags: string[]; failed: boolean; risk: boolean; breakingMultiplier: number; stressStatus: "pass" | "risk" | "fail" }`
  - `EhpCell`: `{ scenario: string; margin: number | null; status: "pass" | "fail" | "risk" }`.

- [ ] **Step 1: Write failing unit tests**

```ts
const base = { maxHit: { Physical: 10000, Fire: 12000, Cold: 12000, Lightning: 12000, Chaos: 8000 },
  dotEhp: { Physical: 20000, Fire: 20000, Cold: 20000, Lightning: 20000, Chaos: 12000 },
  totalNumberOfHits: 20,
  incomingHits: { Physical: 8000, Fire: 0, Cold: 0, Lightning: 0, Chaos: 0 },
  incomingDotDps: { Physical: 0, Fire: 0, Cold: 0, Lightning: 0, Chaos: 0 },
  volleyHits: 7, buffer: 0.2, hasShockImmunity: true, hasFreezeImmunity: true };
assert.equal(evaluateEhpPhase({ ...base, set: 1 }).failed, false); // 10000/8000 = 1.25
assert.equal(evaluateEhpPhase({ ...base, incomingHits: { ...base.incomingHits, Physical: 9000 }, set: 1 }).failed, true); // 1.11
assert.equal(evaluateEhpPhase({ ...base, dotEhp: { ...base.dotEhp, Physical: 10000 }, incomingDotDps: { ...base.incomingDotDps, Physical: 5000 }, set: 1 }).failed, true); // 10000/(5000*2)=1.0
assert.equal(evaluateEhpPhase({ ...base, totalNumberOfHits: 6, set: 1 }).failed, true); // 7-projectile volley
```

Also assert: `breakingMultiplier === margin / (1 + buffer)`; `stressStatus` is `pass` at `k* >= 1.3`, `risk` in `[1.0, 1.3)`, `fail` below `1.0`; shock/freeze flags are `risk` but not `failed`; `matrix` has one cell per damage type/scenario; the threshold is `1 + buffer` and the `+30%` factor is not multiplied into it.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/ehpScenarios.test.ts --runInBand`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement**

`margin = min(maxHit[type] / incomingHits[type])` over non-zero incoming hits; `dotMargin = min(dotEhp[type] / (incomingDotDps[type] * 2))`; the gate threshold is `1 + buffer`; volley requires `totalNumberOfHits >= volleyHits`, otherwise `failed=true` with a `volley` flag. `breakingMultiplier = margin / (1 + buffer)`; `stressStatus` is `fail` when `breakingMultiplier < 1.0`, `risk` when `< 1.3`, else `pass`. `flags` includes `shock_risk`/`freeze_risk` only when PoB2 has no immunity; the caller passes `hasShockImmunity`/`hasFreezeImmunity` booleans. Missing incoming data sets `risk=true`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest tests/unit/ehpScenarios.test.ts --runInBand`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/services/ehpScenarios.ts tests/unit/ehpScenarios.test.ts
git commit -m "feat: phase-specific EHP margins"
```

---

### Task 7: `crossSetEffects` — DoT carryover, exposure/curse, ground, proliferation

**Files:**
- Create: `src/services/crossSetEffects.ts`
- Test: `tests/unit/crossSetEffects.test.ts`

**Interfaces:**
- Produces:
  - `combineBossDps(input: CrossSetInput): CrossSetResult`
  - `CrossSetInput`: `{ groups: AssignedGroup[]; primaryGroupIndex: number; primaryDps?: number }`. When `primaryDps` is set, it replaces the primary group's measured `combinedDps` (used after an exposure/curse re-measure).
  - `UtilityAction`: `{ groupIndex: number; label: string; effect: "curse" | "exposure" | "ground" | "proliferation"; castTime: number; swap: boolean }`.
  - `CrossSetResult`: `{ dps: number; dotDps: number; appliedEffects: string[]; notModeled: string[]; resistanceDelta: number; resistanceElement?: "Fire" | "Cold" | "Lightning" | "Chaos"; clearCoverageMultiplier: number; utilityActions: UtilityAction[] }` — `resistanceElement` is set for exposure (from the support name) and omitted for a generic curse (applies to all elements); `clearCoverageMultiplier` is 1 when no proliferation is present.

- [ ] **Step 1: Write failing unit tests**

- primary `combinedDps` 1000, other group `totalDotDps` 200, `igniteDuration` 4 → `dps === 1200`;
- duration 2 → `dps === 1100` (uptime 0.5);
- utility group with `skillTypes: ["AppliesCurse"]` → `appliedEffects` contains `curse`, `resistanceDelta < 0`;
- utility group with `supportGems: ["Fire Exposure"]` → `appliedEffects` contains `exposure` (support-gem family, not a build-specific skill name);
- utility group with `skillTypes: ["CreatesGroundEffect"]` → `appliedEffects` contains `ground`, and `utilityActions` contains one action with `castTime` and `swap`;
- utility group with unsupported effect → `notModeled` contains its label and no DPS;
- ground effect with duration → `utilityActions` contains one action with `castTime` and `swap` flag (same group as above);
- proliferation group with `supportGems: ["Ignite Proliferation"]` → `appliedEffects` contains `proliferation`, `clearCoverageMultiplier > 1`, and no single-target DPS change.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/crossSetEffects.test.ts --runInBand`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement**

Use `totalDotDps` only from groups other than the primary; groups with `set: null` are skipped. Uptime `min(1, igniteDuration / 4)` (4s reference window, printed as assumption). Detection is data-driven from `skillTypes`/`supportGems`: `AppliesCurse`/`Hex` → curse; a support whose name contains `Exposure` → exposure; `CreatesGroundEffect` → ground; a support whose name contains `Proliferation` or `Fan the Flames` → proliferation. Exposure/curse uses a fixed 20% resistance delta in v1 (printed as an assumption; the measured group carries no parsed magnitude). Proliferation sets `clearCoverageMultiplier` (e.g. 1.25, printed as assumption) but does not change single-target DPS. Do not apply unparsed buffs; list them in `notModeled`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest tests/unit/crossSetEffects.test.ts --runInBand`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/services/crossSetEffects.ts tests/unit/crossSetEffects.test.ts
git commit -m "feat: combine persistent cross-set effects"
```

---

### Task 8: `mapEvaluationService` — orchestration, gates, score

**Files:**
- Create: `src/services/mapEvaluationService.ts`
- Test: `tests/unit/mapEvaluationService.test.ts`

**Interfaces:**
- Consumes: `measureBuildWeaponSets`, `assignGroups`, `getMapProfile`, `simulateMapTime`, `evaluateEhpPhase`, `combineBossDps`.
- Produces:
  - `evaluateMap(client: PoBLuaApiClient, options: EvaluateMapOptions): Promise<EvaluateMapResult>`
  - `scoreFor(metrics: { dpsBoss: number; rScore: number; tClearMinutes: number; dpsRef: number; tClearRefMinutes: number }): number`

```ts
export interface EvaluateMapOptions {
  buildName?: string;
  mapTier: number;                 // default 15
  mapMods: number;                 // default 6
  boss: string;                    // "map" or a pinnacle name; default "The Arbiter of Ash"
  bossResistances?: { fire: number; cold: number; lightning: number; chaos: number }; // default 0, notModeled
  targetMapMinutes: number;        // default 8
  targetClearMinutes?: number;     // default targetMapMinutes - (boss === "map" ? targetMapBossSeconds : targetBossSeconds) / 60
  maxMapMinutes: number;           // default 16
  targetBossSeconds: number;       // default 30
  targetMapBossSeconds: number;    // default 10
  ehpBuffer: number;               // default 0.2
  rSat: number;                    // default 2.0
  policy: "auto" | {
    clearGroup?: number;
    bossGroup?: number;
    moveGroup?: number;
    utilityGroups?: number[];
  };
}

export interface EvaluateMapResult {
  verdict: "pass" | "fail" | "risk";
  score: number;
  metrics: {
    tMapMinutes: number;
    tClearMinutes: number;
    tMoveSeconds: number;
    tPacksSeconds: number;
    tRaresSeconds: number;
    tBossSeconds: number;
    tSwapsSeconds: number;
    tUtilitySeconds: number;
    dpsBoss: number;
    mapBossDps: number;
    ehpMargin: number;
    rScore: number;
    weaponSwapSpeedMs: number;
  };
  stressTest: {
    breakingMultiplier: number;
    threshold: number;
    status: "pass" | "risk" | "fail";
  };
  sets: Array<{
    set: 1 | 2;
    items: string[];
    groups: AssignedGroup[];
    dpsBoss: number;
    ehpMargin: number;
  }>;
  gates: Array<{ id: string; status: "pass" | "fail" | "risk"; detail: string }>;
  riskMatrix: Array<{ state: "A" | "B" | "A→B" | "B→A"; scenario: string; margin: number | null; status: "pass" | "fail" | "risk" }>;
  assumptions: string[];
  notModeled: string[];
  limitingFactor: string;
}
```

- [ ] **Step 1: Write failing unit tests**

Use a mocked `PoBLuaApiClient` returning a synthetic `WeaponSetMeasurement`:
- fast map + low boss DPS → `verdict === "fail"` (boss gate);
- fast map + low EHP → `verdict === "fail"` (EHP gate);
- slow map > `max_map_minutes` → `fail`;
- missing scenario data → `risk`;
- all gates pass → `pass` and finite score;
- a single DPS group with `Area` is used for both clear and boss; `dpsBoss` is not zero and `assumptions` records `boss = clear fallback`;
- `scoreFor` is monotone in each axis;
- the pinnacle `dpsBoss` does not change `tClearMinutes` (rares use the clear skill's single-target DPS, not boss DPS), and clear DPS does not change `dpsBoss` (disjoint axes);
- `R_score` saturates at `rSat` while `ehpMargin` in the gate keeps growing;
- `weaponSwapSpeedMs = 0` uses 250 ms and adds the fallback source to `assumptions`; `weaponSwapSpeedMs = 0` with `weaponSwapSpeedMod = 1.25` uses 200 ms;
- a policy with an explicit `bossGroup` uses it; a policy group unavailable in its set fails with an explicit reason;
- a stress-test `k*` in `[1.0, 1.3)` gives `verdict = "risk"`, not `fail` and not `pass`;
- a build whose only combat group is minion/totem/brand/trigger produces `verdict = "fail"` with an explicit reason; a secondary unknown group is excluded and listed in `notModeled` instead of failing the build;
- a clear or boss group with `combinedDps = 0` produces `verdict = "fail"` with an explicit reason, not `T_map = Infinity`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/mapEvaluationService.test.ts --runInBand`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement**

Flow:
1. `clearMeasurement = measureBuildWeaponSets(client, { config: clearConfig })` with `enemyIsBoss: "None"`, `enemyLevel: profile.level`, `enemyFireResist`/`enemyColdResist`/`enemyLightningResist` = `profile.monsterElementalResist`, `enemyChaosResist` = `profile.monsterChaosResist`; base monster resistance is assumed 0 and that assumption is listed in both `assumptions` and `notModeled`.
2. `bossMeasurement = measureBuildWeaponSets(client, { config: bossConfig })`. If `options.boss === "map"`, `bossConfig` is the map-boss config below and `targetBoss = { name: "map", level: profile.level, hp: profile.bossLife * profile.bossLifeMultiplier, damage: profile.bossHit * profile.monsterDamageMultiplier, fireResist: 30 + profile.monsterElementalResist, coldResist: 30 + profile.monsterElementalResist, lightningResist: 30 + profile.monsterElementalResist, chaosResist: 0 + profile.monsterChaosResist, resistanceSource: "pob2-default" }`. Otherwise `targetBoss = getTargetBoss(options.boss, options.bossResistances)`, `bossConfig` uses `enemyIsBoss: "Pinnacle"`, `enemyLevel: Math.max(82, targetBoss.level)`, and the four resistances from `targetBoss`; when no override is given, `notModeled` says boss-specific resistances are not decoded.
2b. `mapBossMeasurement = measureBuildWeaponSets(client, { config: mapBossConfig })` where `mapBossConfig = { ...clearConfig, enemyIsBoss: "Boss", enemyFireResist: 30 + profile.monsterElementalResist, enemyColdResist: 30 + profile.monsterElementalResist, enemyLightningResist: 30 + profile.monsterElementalResist, enemyChaosResist: 0 + profile.monsterChaosResist }`; use its matching boss group's `combinedDps` as `mapBossDps` for `T_boss`, so a level-74 pinnacle measurement is not reused for a level-79 map boss. When `options.boss === "map"`, `bossMeasurement` and `mapBossMeasurement` are the same call.
2c. `volleyMeasurement = measureBuildWeaponSets(client, { config: { ...clearConfig, enemyPhysicalDamage: profile.monsterHit * profile.monsterDamageMultiplier, enemyFireDamage: 0, enemyColdDamage: 0, enemyLightningDamage: 0, enemyChaosDamage: 0 } })`; its `defense.totalNumberOfHits` is the number of one-projectile hits the build can take, used for the 7-projectile volley gate. `TotalNumberOfHits` depends on the configured hit amount (`CalcDefence.lua:3217–3334`), so it must be read in this config, not in the clear config.
3. `assignGroups({ groups: clearMeasurement.groups, weaponTypes: clearMeasurement.weaponTypes })`; exclude groups with role `unknown` (minion/totem/brand/trigger) from the rotation and list them in `notModeled`. If `options.policy !== "auto"`, use its `clearGroup`/`bossGroup`/`moveGroup`/`utilityGroups` instead of the auto roles; a policy group that is unavailable in its set fails with an explicit reason. If no valid `clear`/`boss` group remains, return `verdict="fail"` with an explicit reason. If no `boss` group is assigned, reuse the `clear` group for the boss phase; if no `clear` group, reuse `boss`; record the fallback in `assumptions` (a single-DPS build must not produce a zero boss DPS). Fill `sets[].items` from `client.getItems()`: `Weapon 1`/`Weapon 2` → set 1, `Weapon 1 Swap`/`Weapon 2 Swap` → set 2; an empty slot is omitted, not guessed. If the chosen clear or boss group has `combinedDps <= 0`, return `verdict="fail"` with an explicit reason instead of an infinite time. If the chosen clear or boss group has `combinedDps <= 0`, return `verdict="fail"` with an explicit reason instead of an infinite time.
4. `DPS_boss`: build `bossGroups` by replacing each assigned group's `perSet` with the matching `groupIndex` from `bossMeasurement` (skip groups with `set: null`; the clear measurement only supplies roles); primary boss group + `combineBossDps(bossGroups)`; if exposure/curse applied, re-measure the primary with the adjusted `enemy<Element>Resist` (`resistanceElement` when set, otherwise all four) and use the new DPS; other groups' DoT is not re-measured under the debuff and that is recorded in `assumptions`.
5. `T_map`: policy groups (clear/boss/move/utility), `swapsClear`/`swapsBoss`, `simulateMapTime` with `bossDps: mapBossDps`. `clear` uses the clear group's `clearMeasurement` stats (`combinedDps`, radius, projectiles, chains, pierce, `1 / speed`); multiply its coverage by `crossSet.clearCoverageMultiplier` when the proliferation group is assigned to the clear phase; `movementSpeedMod` comes from `clearGroup.perSet[clearSet].defense.effectiveMovementSpeedMod`; `hasMovementSkill` is true when a `move` role is assigned; `swapMs = measurement.weaponSwapSpeedMs > 0 ? measurement.weaponSwapSpeedMs : 250 / (measurement.weaponSwapSpeedMod > 0 ? measurement.weaponSwapSpeedMod : 1)` and the fallback is recorded in `assumptions`; `movementSkillBonusMps = 0.5` is recorded as an assumption. Count one clear-phase swap per phase where the clear action changes set, one boss-phase swap per phase where the boss action changes set; a utility cast just before the boss that lands in the clear set is part of `swapsClear`. `T_clear = T_move + T_packs + T_rares + T_swaps_clear`; `T_boss = bossSeconds + T_swaps_boss + utilitySeconds`; `T_map = T_clear + T_boss`. `utilityCastSeconds = crossSet.utilityActions.reduce((sum, a) => sum + a.castTime, 0)` for pre-boss utility casts only.
6. `EHP`: phase-specific clear/boss/swap margins from the assigned groups' `defense`; full matrix. Scenario construction, with all assumptions printed:
   - clear hits: physical = `monsterHit × monsterDamageMultiplier`; fire = `Burning ? monsterHit × monsterDamageMultiplier : 0`; cold/lightning/chaos = 0; volley = 7 projectiles, using `volleyMeasurement`'s `defense.totalNumberOfHits` for the phase group and requiring `>= 7`; the volley uses the clear-config enemy damage for both sets (boss-config damage modifiers are not applied to it) and that is recorded in `assumptions`;
   - boss hits: physical = `bossHit × monsterDamageMultiplier`; fire = `Burning ? bossHit × monsterDamageMultiplier : 0`; slam = `bossHit × monsterDamageMultiplier × 2.0` (proxy; PoE2 client tables carry no boss skill damage);
   - if `options.boss !== "map"`, add a `target_boss` scenario using `targetBoss.damage` from `pinnacle.mjs` (a normal-monster hit, not skill damage) and `targetBoss.damage × 2.0` as the slam proxy;
   - DoT: `monsterHit × monsterDamageMultiplier × 0.1` per second for 2 s on fire/chaos; this is a proxy, not a client table; bleeding is not modelled in v1 and its matrix cell is marked `notModeled` rather than passing silently;
   - shock/freeze: `hasShockImmunity = defense.shockAvoidChance >= 100`, `hasFreezeImmunity = defense.freezeAvoidChance >= 100`; otherwise `shock_risk`/`freeze_risk` flags, not a hit gate.
   - states `A`, `B`, `A→B`, `B→A`; the swap states use the worse of the two sets; “after a heavy phase” is `notModeled`.
   - `mapMods` is a count, not a mod list: v1 always evaluates the fixed six-mod profile from Task 5. `mapMods > 6` adds `notModeled: mods 7+ are not modelled`; `mapMods < 6` keeps all six as a conservative profile and prints that in `assumptions`.
   - `ehpMargin = min` over gate cells; `stressTest = { breakingMultiplier: min across phases, threshold: 1 + ehpBuffer, status: worst of the phase statuses }` from `evaluateEhpPhase`; `k*` in `[1.0, 1.3)` makes the verdict `risk`.
7. Gates: EHP (`ehpMargin >= 1 + ehpBuffer`), boss kill time (`bossSeconds <= targetMapBossSeconds` for the map, `targetBoss.hp / dpsBoss <= targetBossSeconds` for the pinnacle), map time (`tMapMinutes <= maxMapMinutes`), legality/sustain (`ManaCost <= ManaUnreserved` and `ManaPerSecondCost <= manaRegenRecovery + manaLeechGainRate`; when `lifeCost > 0`, also `LifeCost <= LifeUnreserved` and `LifePerSecondCost <= lifeRegenRecovery + lifeLeechGainRate`). `assumptions` always includes: `T_map` is a model estimate, not a measured map time; compare variants, not absolute minutes. `verdict = "fail"` if any gate fails; else `"risk"` if any gate is `risk` or `stressTest.status === "risk"`; else `"pass"`.
8. Score: `1/3 ln(dpsBoss/dpsRef) + 1/3 ln(rScore) + 1/3 ln(tClearRefMinutes/tClearMinutes)`, clamped to `[-100, 100]` so a failed gate still yields a finite JSON number; `rScore = min(ehpMargin, rSat)`; `dpsRef = targetBoss.hp / (boss === "map" ? targetMapBossSeconds : targetBossSeconds)`; `tClearRefMinutes = options.targetClearMinutes ?? targetMapMinutes - (boss === "map" ? targetMapBossSeconds : targetBossSeconds) / 60`. Pinnacle DPS is measured at `enemyLevel 82` (PoB2 minimum) while `dpsRef` uses the encounter row's HP, which is conservative; record it in `assumptions`. `T_boss` for the map uses `mapProfile.bossLife * mapProfile.bossLifeMultiplier / mapBossDps`, not `dpsBoss` and not the target boss HP; `T_boss` and `T_map` are reported and gated but do not enter the score.
9. `limitingFactor` = the failed gate's axis when any gate fails; otherwise the disjoint axis with the largest negative log contribution among `dpsBoss`, `rScore`, `tClearMinutes`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest tests/unit/mapEvaluationService.test.ts --runInBand`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/services/mapEvaluationService.ts tests/unit/mapEvaluationService.test.ts
git commit -m "feat: evaluate weapon-swap map build"
```

---

### Task 9: MCP tool `evaluate_map`

**Files:**
- Create: `src/handlers/mapEvaluationHandlers.ts`
- Modify: `src/server/toolSchemas.ts`
- Modify: `src/server/toolRouter.ts`
- Modify: `src/index.ts`
- Test: `tests/unit/mapEvaluationHandler.test.ts`
- Test: `tests/poe2/map-evaluation.mjs`

**Interfaces:**
- Consumes: `evaluateMap`, existing `LuaHandlerContext`.
- Produces:
  - `handleEvaluateMap(context, args: EvaluateMapArgs): Promise<{ content: [{ type: "text"; text: string }] }>`
  - `EvaluateMapArgs` is the snake_case MCP shape: `build_name?`, `map_tier?`, `map_mods?`, `boss?`, `boss_resistances?`, `target_map_minutes?`, `target_clear_minutes?`, `max_map_minutes?`, `target_boss_seconds?`, `target_map_boss_seconds?`, `ehp_buffer?`, `r_sat?`, `policy?` where `policy` is `"auto"` or `{ clear_group?, boss_group?, move_group?, utility_groups? }`; the handler maps it to `EvaluateMapOptions`.
  - Tool `evaluate_map` with the input from the design.

- [ ] **Step 1: Write failing handler test**

Use a Jest module mock for `mapEvaluationService.evaluateMap` returning a synthetic `EvaluateMapResult`, and mock `getLuaClient` to return a stub `PoBLuaApiClient`. Assert the text contains `T_map`, `T_clear`, `DPS_boss`, `DPS_map_boss`, `EHP_margin`, `R_score`, `stress_test`, `score`, `assumptions`, and `not_modeled`. Assert `build_name` optional; when omitted it uses the current client.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/mapEvaluationHandler.test.ts --runInBand`
Expected: FAIL because the handler/tool does not exist.

- [ ] **Step 3: Implement handler/schema/router/registration**

Add `evaluate_map` to `getToolSchemas()` or a new `getMapToolSchemas()` exported and spread in both `src/index.ts` places that assemble tool lists (`allToolSchemas()` and the per-capability list). Add `case "evaluate_map"` in `toolRouter.ts`. The handler returns a clear error when `getCapabilities().game !== "poe2"`. The handler loads `build_name` via `readNamedBuild`/`client.loadBuildXml` when provided; otherwise uses the current build. Format a Markdown report with the three axes, gates, set breakdown, swap count, assumptions, and not-modeled list.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest tests/unit/mapEvaluationHandler.test.ts --runInBand && npm run build`
Expected: PASS and TypeScript build succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/handlers/mapEvaluationHandlers.ts src/server/toolSchemas.ts src/server/toolRouter.ts src/index.ts tests/unit/mapEvaluationHandler.test.ts
git commit -m "feat: add evaluate_map MCP tool"
```

---

### Task 10: Live gate and documentation

**Files:**
- Create: `tests/poe2/map-evaluation.mjs`
- Modify: `docs/QUICK_REFERENCE.md` (new tool section)
- Create: `docs/superpowers/reports/2026-11-28-weapon-swap-map-evaluation.md` (report template/result)

**Interfaces:**
- Consumes: built MCP/bridge, `builds/2026-11-28_weapon-set-eval/sticky-oil.xml`.
- Produces: a live PASS log with `T_map`, `DPS_boss`, `EHP_margin`, `score`, `gates`.

- [ ] **Step 1: Write the live test**

Skip when PoB2 or `builds/2026-11-28_weapon-set-eval/sticky-oil.xml` is missing. Load that build, call `evaluateMap(client, { mapTier: 15, boss: "The Arbiter of Ash", targetMapMinutes: 8, targetBossSeconds: 30 })`; assert finite metrics, `verdict` in `pass|fail|risk`, non-empty `assumptions`, `metrics.tMapMinutes === metrics.tClearMinutes + metrics.tBossSeconds / 60` within 0.01, and that `metrics.tClearMinutes > 0`, `metrics.dpsBoss > 0`, `metrics.mapBossDps > 0`, `metrics.ehpMargin > 0`, `metrics.rScore <= rSat`.

- [ ] **Step 2: Run test to verify it fails if no implementation**

Run: `npm run build && node tests/poe2/map-evaluation.mjs`
Expected: FAIL before Task 8/9; PASS after.

- [ ] **Step 3: Run the full verification set**

```bash
npm run build
npm run test:unit
node tests/poe2/weapon-set-actions.mjs
node tests/poe2/weapon-set-measure.mjs
node tests/poe2/map-evaluation.mjs
node tools/poe2/points_check.mjs builds/2026-11-23_poe2-port/reference/reference.xml
```

Expected: all PASS or explicit SKIP for missing local fixtures; no silent failure.

- [ ] **Step 4: Update docs**

Add `evaluate_map` to `docs/QUICK_REFERENCE.md` with the input/exit fields and the three-axis formula (`DPS_boss`, `R_score`, `T_clear`, disjoint; `T_map` and stress test are reported and gated). Add a short report template listing assumptions, not-modeled items, the phase-specific EHP rule, and the `k*` stress test.

- [ ] **Step 5: Commit**

```bash
git add tests/poe2/map-evaluation.mjs docs/QUICK_REFERENCE.md docs/superpowers/reports/2026-11-28-weapon-swap-map-evaluation.md
git commit -m "test: live weapon-swap map evaluation gate"
```

## Review revisions (2026-11-28)

- Task 2/3: PoB2 stores `weaponTypes` as a flat map (`{ ["Crossbow"] = true }`); the implementation returns one inner array and reads it with `pairs`.
- Task 7: the fixed -20 curse/exposure delta is not applied: PoB2 already applies an enabled persistent curse (747,377.83 vs 434,708.58 with group 12 disabled on the fixture). Manual curses and exposure are `not_modeled`. Proliferation is a 1.25 coverage assumption; a ground DoT needs `IgniteDuration` or it is `not_modeled`. `measure_weapon_sets` also returns `enabled`; a disabled group is not treated as active, and inactive ground/curse is `not_modeled`.
- Task 8: auto clear is the highest clear-config DPS (the plan did not name the metric); a different clear skill is selected with `policy.clear_group`. `sets[].ehpMargin` is `null` for an unavailable set. The A/B matrix is built only for available sets; the swap window remains one conservative cell.
- Task 8: legality is limited to mana/life sustain in v1; resistance caps, attributes, sockets and a death simulation are `not_modeled`.
- The report `docs/superpowers/reports/2026-11-28-weapon-swap-map-evaluation.md` is the source of the final live numbers.

- Consultation (Opus 5.5): no-data is `null`, not 0; statuses include `n/a`; `score` is null on a hard gate; `measure_weapon_sets` applies a fixed `baseline` before `config`; `sanity_warnings` and `axis_shares` are part of the result; `tools/poe2/sensitivity.mjs`; tracked fixture `tests/fixtures/weapon-swap.xml` and `REQUIRE_LIVE=1`; metamorphic and curse-ablation tests.