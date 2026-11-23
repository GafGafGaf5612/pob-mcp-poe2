# Plan 1 — PoE2 foundation: acceptance report

Date: 2026-11-23
Branch: `poe2-port-foundation`
HEAD at acceptance: `15673a3`
Baseline: `e65437d`

## Scope

Plan 1 (`docs/superpowers/plans/2026-11-23-poe2-foundation.md`): PoB2 0.23.1 boots headless,
builds load/save as `<PathOfBuilding2>`, and stats/tree (including 24+24 weapon-set
nodes)/gems/items/config round-trip through the MCP bridge.

## Environment (verified)

- PoB2: `%APPDATA%\Path of Building Community (PoE2)`, `manifest.xml` version **0.23.1**.
- LuaJIT: `E:\pob-mcp\tools\luajit\luajit.exe` (LuaJIT 2.1.1794386141).
- Tree: `TreeData/0_5`; `latestTreeVersion = 0_5`.
- Reference character: `builds/2026-11-23_poe2-port/reference/poe_api_response.json`
  (Mercenary / Gemling Legionnaire, level 93, Forbidden Rites; local only, not committed).

## Gate

Command: `npm run test:poe2`

Result: **EXIT 0**

```
PASS boot: Life=65, Mana=50, Spirit=100; capabilities game=poe2,
           pobVersion=0.23.1, treeVersion=0_5;
           Witch/Infernalist mapping ok;
           Lightning Arrow + Rapid Attacks I TotalDPS=223.97
setTree round-trip: Life=2807 EHP=10378.47467312
weapon-set delta: Life=2807 EHP=10378.47467312
PASS reference: tree=152 (spec 152, sets 24/24), items=113, groups=13,
                Life=2807, EHP=10378.47467312, Spirit=100
```

Logs:

- `builds/2026-11-23_poe2-port/logs/boot.log`
- `builds/2026-11-23_poe2-port/logs/reference.log`
- `builds/2026-11-23_poe2-port/logs/plan1-final.log`

## Reference build

Source JSON (counts from the file, not from PoB):

- common passives: **102**
- weapon set 1: **24**
- weapon set 2: **24**
- equipment: **15**
- gem tabs: **11**
- jewels: **5**

PoB2 after import (`reference.xml`, SHA256
`68A56A48AA732E024A9289C8A78A7E4DC5CA714C6C6EEE6CE094F2698D351687`, 40 245 bytes):

- `<Spec nodes>`: **152** (102 common + 24 + 24 + class/ascendancy starts)
- `<WeaponSet1>`: **24**, `<WeaponSet2>`: **24**
- item slots returned by `get_items`: **113** (all slots in the tab, including empty
  jewel sockets and weapon-swap slots; the source equipment count is 15)
- skill groups returned by `get_skills`: **13** (source gem tabs 11; PoB2 creates extra
  groups during import)
- stats: Life **2 807**, Mana **708**, Spirit **100**, TotalEHP **10 378.47467312**
- `getBuildInfo`: Mercenary / Gemling Legionnaire, level 93, `treeVersion "0_5"`
- stats `_meta.treeVersion`: **0_5**

Round-trip: `saveBuild` → `loadBuildXml` → Life/EHP unchanged (≤ 1e-6 relative).

## Commits in this plan

- `4dd9cbe` layout + version gate
- `d990c26` headless wrapper + boot
- `f7c21d1` bootstrap build + capabilities + PoE2 class map
- `feae19a` `<PathOfBuilding2>` XML model
- `df29767` reference fixture + gate
- `5158bea` build info + PoE2 stat keys
- `18cc3fd` weapon-set tree support
- `943b806` skill sets, gems, main selection
- `cebe62c` PoE2 item slots + flask/charm toggles
- `f68d409` PoE1-only config guard
- `df29458` `test:poe2` scripts
- `c18f266` layout root passthrough
- `15673a3` stats meta tree version

## Rulings made while executing

1. `tsc`/`jest` in this copied `node_modules` have no Windows `.cmd` shims, so the gate
   uses `node node_modules/typescript/bin/tsc` and `node node_modules/jest/bin/jest.js`.
   Cost if wrong: package scripts still assume shims; `test:poe2` is the working entry.
2. The real zlib `Inflate` stays in `vanilla_stdio_bridge.lua` (it loads the wrapper, then
   overrides the stub). Cost if wrong: a standalone wrapper lacks real `Inflate`.
3. The PoE2 9-argument `ImportFromNodeList` signature was fixed during Task 3 because
   `new_build` with a class already exercised it; Task 7 still owns the weapon-set model.
4. The reference gate asserts source counts (102/24/24, 15 equipment, 11 gem tabs)
   separately from PoB2 tab counts (152 spec nodes, 113 item slots, 13 groups). Cost if
   wrong: the gate is stricter than the plan text but matches the real character.
5. `updateTreeDelta` weapon-set test uses 58714 (Grenadier, a degree-1 leaf in set 2),
   not a common connector. Moving a connector into a set can disconnect its common
   dependents; `setTree` with the full list is the correct cross-set operation.
6. `get_items` returns slots, not equipped items; the reference gate counts populated
   slots (`id > 0`) and asserts at least the source's 15 equipment entries.

## Legacy PoE1 suite (not Plan 1 acceptance)

`node node_modules/jest/bin/jest.js --runInBand` currently reports **9 failed suites / 30 failed
tests / 581 passed** (611 total). The failing files are:

`tests/unit/defensiveAnalyzer.test.ts`, `tests/unit/analyzeDefensesHandler.test.ts`,
`tests/unit/simulateHandler.test.ts`, `tests/unit/affixRealData.test.ts`,
`tests/unit/ailmentHandler.test.ts`, `tests/unit/connectNodesHandler.test.ts`,
`tests/unit/affixHandlers.test.ts`, `tests/unit/luaReloadBuild.test.ts`,
`tests/treeService.test.ts`.

These are PoE1 fixtures and Windows path expectations (`3_29`/`3_30` tree data,
`/builds/...` vs `E:\builds\...`, PoE1 mod data). **Not verified whether they were already
red before Plan 1** — the baseline copy was accepted as-is and the PoE2 gate is
`npm run test:poe2`. They are tracked as a Plan 2 cleanup, not hidden.

## Not in Plan 1

- Trade2 search/fetch, poe.ninja economy, item text reconstruction — Plan 2.
- B-tier optimization/suggestion/crafting/anoint tools — Plan 3.
- `tools/` data generators and research scripts — Plan 4.
- Tier D (PoE2 bosses/campaign) — Plan 5 after the client data download.

## Reproduce

```powershell
cd E:\pobmcp2
$env:POB2_ROOT="$env:APPDATA\Path of Building Community (PoE2)"
$env:POB_CMD="E:\pob-mcp\tools\luajit\luajit.exe"
npm run test:poe2
```

The reference fixture is generated by `node tools/poe2/import-character.mjs`; the gate
regenerates it if `reference.xml` is missing.
