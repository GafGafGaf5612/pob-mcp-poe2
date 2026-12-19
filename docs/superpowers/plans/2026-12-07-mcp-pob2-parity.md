# PoB2 parity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Добавить в MCP восемь инструментов, повторяющих наборы, миньонов, power report/breakdown, compare-сессию и конвертацию дерева PoB2.

**Architecture:** Все операции идут через существующий Lua-мост: `lua/pob_ops.lua` вызывает методы PoB2, `lua/vanilla_stdio_bridge.lua` регистрирует action, `src/pobLuaBridge.ts` даёт типизированный метод, `src/server/toolSchemas.ts` — схему, `src/server/toolRouter.ts` — маршрут, `src/handlers/pob2ParityHandlers.ts` — текст ответа. Тесты: unit с фейковым клиентом и живой `tests/poe2/pob2-parity.mjs`.

**Tech Stack:** TypeScript, Node MCP SDK, LuaJIT, PoB2 0.23.1, Jest, node:assert.

**Spec:** `docs/superpowers/specs/2026-12-07-mcp-pob2-parity-design.md`

## Global Constraints

- Не менять `POB_DIRECTORY`, не писать в билды пользователя, только `builds/`.
- Изменяющие инструменты пересчитывают билд и не сохраняют его без `lua_save_build`.
- Ответы — plain text, ошибки через `wrapHandler`, без выдуманных данных.
- Новые action обязаны появиться в `get_capabilities` автоматически.
- PoE1 не ломаем: при отсутствии метода — понятная ошибка/`notSupported`.
- Каждый task заканчивается зелёными `npm run build` и целевым тестом.

---

### Task 1: Task setup and probe

**Files:**
- Create: `builds/2026-12-07_mcp-pob2-parity/JOURNAL.md`
- Keep: `probe.lua`, `probe-*.json`, `probe-*.saved.xml`

**Interfaces:**
- Produces: подтверждённые имена полей PoB2 (`loadoutsList`, `itemSetOrderList`, `actor.breakdown`, `powerStatList`, `compareEntries`).

- [x] **Step 1: Run probe on reference and Raise Zombie builds**
- [x] **Step 2: Record JSON evidence in the task folder**
- [x] **Step 3: Write JOURNAL.md with what is verified and what is a guess**

### Task 2: Sets (item / skill / config)

**Files:**
- Modify: `lua/pob_ops.lua` (new `M.set_manage`)
- Modify: `lua/vanilla_stdio_bridge.lua` (`handlers.set_manage`)
- Modify: `src/pobLuaBridge.ts` (`setManage`)
- Create: `src/handlers/pob2ParityHandlers.ts` (`handlePob2Sets`)
- Modify: `src/server/toolSchemas.ts` (`pob2_sets` in `getLuaToolSchemas`)
- Modify: `src/server/toolRouter.ts` (`case "pob2_sets"`)
- Test: `tests/unit/pob2ParityHandlers.test.ts`, `tests/poe2/pob2-parity.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces: `setManage({kind, action, id?, name?, copyFrom?, activate?}) -> {kind, sets:[{id,title,active}], activeId}`.

- [x] **Step 1: Write the failing unit test** asserting `pob2_sets` routes `kind:"item", action:"create", name:"Probe"` to `setManage` and prints the new list.
- [x] **Step 2: Run it and see it fail** (`npx jest tests/unit/pob2ParityHandlers.test.ts -t "pob2_sets"`).
- [x] **Step 3: Implement `M.set_manage`** with methods from the spec; item = `itemSets`, skill = `skillSets`, config = `configSets`; delete rejects the last set; select recalculates.
- [x] **Step 4: Register handler, bridge method, schema and router case.**
- [x] **Step 5: Add live steps** in `tests/poe2/pob2-parity.mjs`: create, copy, rename, select, delete for `item`; list for all three.
- [x] **Step 6: Run unit + live, then commit** `feat(pob2): item, skill and config sets`.

### Task 3: Loadouts

**Files:**
- Modify: `lua/pob_ops.lua` (`M.loadout_manage`), bridge, handlers, schemas, router.
- Test: same files as Task 2.

**Interfaces:**
- Produces: `loadoutManage({action, name?, copyFrom?, nextName?, specId?, itemSetId?, skillSetId?, configSetId?}) -> {loadouts:[{name,specId,itemSetId,skillSetId,configSetId}], active?}`.

- [x] **Step 1: Unit test** for `create` → `NewLoadout` and `select` → `SetActiveLoadout`.
- [x] **Step 2: Run and fail.**
- [x] **Step 3: Implement** with `SyncLoadouts`, `NewLoadout`, `CopyLoadout`, `RenameLoadout`, `DeleteLoadout`, `GetLoadoutByName`, `SetActiveLoadout`; optional custom ids via `CustomLoadout`.
- [x] **Step 4: Live test**: create, list, select, rename, delete; save/reload and assert loadout is still listed.
- [x] **Step 5: Run and commit** `feat(pob2): loadouts`.

### Task 4: Minions

**Files:**
- Modify: `lua/pob_ops.lua` (`M.minion_options`, `M.minion_manage`), bridge, handlers, schemas, router.
- Test: same files as Task 2; use `builds/2026-12-05_act1-singletarget/stage2/Raise_Zombie_witch_b3_best.xml`.

**Interfaces:**
- Produces: `minionOptions() -> {activeSkill, minionList, minionSkills, statSets, itemSets, current}`; `minionManage({action, minionId?, skillIndex?, statSetIndex?, itemSetId?, itemText?, slot?}) -> updated options + `Minion.CombinedDPS`.

- [x] **Step 1: Unit test** for `select` writing both `skillMinion` and `skillMinionCalcs`.
- [x] **Step 2: Run and fail.**
- [x] **Step 3: Implement `minion_options`** by reading the main group/display skill exactly as `Build.lua:2008-2066`.
- [x] **Step 4: Implement `minion_manage`** for select/set_skill/set_stat_set/set_item_set; `equip_item` uses `AddItem(item, true)` + `EquipItemInSet`; `remove_item` clears the slot in the set.
- [x] **Step 5: Live test** on Raise Zombie: list contains `RaisedZombie`, select changes nothing harmful, `Minion.CombinedDPS > 0`, equip a white item into the minion item set and confirm the set's slot.
- [x] **Step 6: Run and commit** `feat(pob2): minion selection and minion items`.

### Task 5: Power report and breakdown

**Files:**
- Modify: `lua/pob_ops.lua` (`M.power_report`, `M.breakdown`), bridge, handlers, schemas, router.
- Test: same files as Task 2.

**Interfaces:**
- Produces: `powerReport({action:'list'|'report', stat?, limit?}) -> {stats?} | {stat, nodes:[{id,name,type,power,pathPower,pathDist,allocated}], ms}`; `breakdown({action:'list'|'get', key?, actor?}) -> {keys?} | {key, lines:[string], tables:[]}`.

- [x] **Step 1: Unit test** for `power_report action:"list"` returning `data.powerStatList` labels and for `breakdown action:"get"` on a missing key erroring with available keys.
- [x] **Step 2: Run and fail.**
- [x] **Step 3: Implement power report** by driving `coroutine.create(calcsTab.PowerBuilder)` to `dead`, then mirroring `TreeTab:BuildPowerReportList` filtering/formatting.
- [x] **Step 4: Implement breakdown** reading `calcsEnv.player.breakdown` / `.minion.breakdown`; copy numeric list entries as lines; expose table sections as rows.
- [x] **Step 5: Live test** on reference: report `Combined DPS` returns >0 nodes and `ms`; breakdown `Life` returns lines; list has >100 keys.
- [x] **Step 6: Run and commit** `feat(pob2): power report and stat breakdown`.

### Task 6: Compare session

**Files:**
- Modify: `lua/pob_ops.lua` (`M.compare_manage`), bridge, handlers, schemas, router.
- Test: same files as Task 2.

**Interfaces:**
- Produces: `compareManage({action, buildName?, code?, label?, index?, slot?, andUse?}) ->` action-specific result; summaries `{primary:{...}, compare:{...}, delta:{...}}`; config diff `[{key,label,primary,compare}]`.

- [x] **Step 1: Unit test** asserting `import_xml` reads the file through `buildService` only in the handler, and the Lua call receives XML text.
- [x] **Step 2: Run and fail.**
- [x] **Step 3: Implement import** via `build.compareTab:ImportBuild(xml,label)` and `ImportFromCode`; list/select/remove/clear on `compareEntries`.
- [x] **Step 4: Implement summary/config_diff/copy_item/copy_spec** with the methods named in the spec; resolve config labels from `Modules/ConfigOptions`.
- [x] **Step 5: Live test**: import reference twice, summary shows both combined DPS, config diff empty, copy a helmet slot (or skip when empty) and copy spec, then clear.
- [x] **Step 6: Run and commit** `feat(pob2): comparison session`.

### Task 7: Tree versions and conversion

**Files:**
- Modify: `lua/pob_ops.lua` (`M.list_tree_versions`, `M.convert_tree_version`), bridge, handlers, schemas, router.
- Test: same files as Task 2.

**Interfaces:**
- Produces: `treeVersions() -> {versions:[{id,display,latest,current}], latest, current}`; `convertTreeVersion({version, remove?}) -> {specs, activeVersion, removed}`.

- [x] **Step 1: Unit test** for unknown version error listing `0_1..0_5`.
- [x] **Step 2: Run and fail.**
- [x] **Step 3: Implement list/convert** with `treeVersionList`, `treeVersions`, `treeTab:ConvertToVersion`, recalc, and `list_specs`.
- [x] **Step 4: Live test**: list contains the current version; convert to an older version with `remove:false`, assert spec count +1 and active version changed; convert back.
- [x] **Step 5: Run and commit** `feat(pob2): tree version listing and conversion`.

### Task 8: Gates and documentation

**Files:**
- Modify: `tools/poe2/tool-parity.mjs` (args for new tools)
- Modify: `package.json` (`test:poe2:live` includes `node tests/poe2/pob2-parity.mjs`)
- Modify: `builds/2026-12-07_mcp-pob2-parity/REPORT.md`, `JOURNAL.md`
- Modify: `tools/poe2/parity` expectations if tool count is asserted.

- [x] **Step 1: Extend tool-parity args** for all eight tools.
- [x] **Step 2: Run `npm run build && npm run test:poe2` and fix failures.**
- [x] **Step 3: Write REPORT.md** with tool list, evidence JSON paths, what is verified, what is not.
- [x] **Step 4: Run `npm test`** and record the result.
- [x] **Step 5: Commit** `docs(pob2): parity report and live gate`.

## Second wave (2026-12-08, implemented)

- [x] `export_share_code` (Node zlib; headless `Deflate` is a stub)
- [x] `import_character` (existing `importCharacterJson`)
- [x] `pob2_calcs`, `pob2_item_db`, `pob2_runes`, `pob2_party`, `pob2_undo`, `pob2_audit`, `pob2_builds`
- [x] `pob2_sets` by name, `pob2_loadouts` sync/reorder, compare `copy_config`/`power_report`/`items`/`skills`, `convert_tree_version all`
- [ ] Craft/anoint/corrupt, import folder/site, spectre/beast library (separate probe)

## Review Focus

- Empty compare list and empty minion list: must return an explanatory list, not an error or fake rows.
- Deleting the last set / last spec / last loadout: must fail with the PoB2 reason.
- Power report on a build whose DPS is zero (minion build): the report must still return nodes or say the stat is zero, not hang.
- `lua_save_build` then reload: sets and loadouts must survive; compare session must not be expected to survive.
- PoE1 loaded build: these tools must not corrupt the build; unavailable methods must say so.
