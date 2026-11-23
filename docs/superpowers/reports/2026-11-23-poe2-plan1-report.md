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
           Witch/Infernalist mapping ok; unknown class rejected;
           Lightning Arrow + Rapid Attacks I TotalDPS=229.9341096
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
- gem tabs: **13** (11 skill-set entries; some entries contain two tabs)
- jewels: **5**

PoB2 after import (`reference.xml`, 40 245 bytes):

> The file's SHA256 is **not stable across imports**: PoB2 writes XML attributes in
> Lua table order, so two imports of the same character differ in attribute order
> (verified: `FC4B03…` vs `FB187A…`, byte comparison; the parsed content is the same).
> The gate therefore pins the parsed numbers, not the file hash.

- `<Spec nodes>`: **152** (102 common + 24 + 24 + class/ascendancy starts)
- `<WeaponSet1>`: **24**, `<WeaponSet2>`: **24**
- item slots returned by `get_items`: **113** (all slots in the tab, including empty
  jewel sockets and weapon-swap slots; the source equipment count is 15)
- skill groups returned by `get_skills`: **13** (matches the source's 13 gem tabs; the 11
  skill-set entries with `gemTabs` are not the tab count)
- stats: Life **2 807**, Mana **708**, Spirit **100**, TotalEHP **10 378.47467312**
- `getBuildInfo`: Mercenary / Gemling Legionnaire, level 93, `treeVersion "0_5"`
- stats `_meta.treeVersion`: **0_5**
- `reference.expected.json` pins the same stats and info; the gate compares live values
  to it with a 1e-6 relative tolerance and checks that rune lines survive save/load.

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

1. The copied `node_modules` initially had no Windows `.cmd` shims, so the gate uses
   `node node_modules/typescript/bin/tsc` and `node node_modules/jest/bin/jest.js`.
   The directory was later restored with `npm ci --prefer-offline` (the worktree cleanup
   deleted it through a junction), which recreated the shims: `npm run build` now works.
   The direct-node form is kept because it does not depend on the shims.
   Cost if wrong: none observed.
2. The real zlib `Inflate` stays in `vanilla_stdio_bridge.lua` (it loads the wrapper, then
   overrides the stub). Cost if wrong: a standalone wrapper lacks real `Inflate`.
3. The PoE2 9-argument `ImportFromNodeList` signature was fixed during Task 3 because
   `new_build` with a class already exercised it; Task 7 still owns the weapon-set model.
4. The reference gate asserts source counts (102/24/24, 15 equipment, 13 gem tabs)
   separately from PoB2 tab counts (152 spec nodes, 113 item slots, 13 groups). Cost if
   wrong: the gate is stricter than the plan text but matches the real character.
5. `updateTreeDelta` weapon-set test uses 58714 (Grenadier, a degree-1 leaf in set 2),
   not a common connector. Moving a connector into a set can disconnect its common
   dependents; `setTree` with the full list is the correct cross-set operation.
6. `get_items` returns slots, not equipped items; the reference gate counts populated
   slots (`id > 0`) and asserts at least the source's 15 equipment entries.
7. Legacy PoE1 Jest tests are pinned to `POB_GAME=poe1` via `jest.config.cjs`
   `setupFiles: tests/setup.poe1.cjs`. Without that, the new PoE2 default made 16 of
   them fail (treeService 5, affixRealData 8, affixHandlers 3). Cost if wrong: the legacy
   suite runs in PoE1 mode while the production server defaults to PoE2.

## Legacy PoE1 suite (not Plan 1 acceptance)

After the review fixes, `node node_modules/jest/bin/jest.js --runInBand` reports
**6 failed suites / 14 failed tests / 585 passed / 13 skipped** (612 total):

`tests/unit/defensiveAnalyzer.test.ts`, `tests/unit/analyzeDefensesHandler.test.ts`,
`tests/unit/simulateHandler.test.ts`, `tests/unit/ailmentHandler.test.ts`,
`tests/unit/connectNodesHandler.test.ts`, `tests/unit/luaReloadBuild.test.ts`.

These 14 failures are **pre-existing and verified at the baseline**: a worktree at
`e65437de` (before any Plan 1 commit) run with the same six suites reports the same
14 failed / 46 passed (`build/baseline-jest.log`). They are Windows formatting
(`18.642` vs `18,642`) and POSIX path (`/builds/...`) expectations in code this plan
never touched.

The earlier version of this report listed 30 failures and said they might be
pre-existing. The review found the cause: the PoE2 default in
`resolveConfiguredPoBLayout()` made 16 of them fail (`treeService` 5,
`affixRealData` 8, `affixHandlers` 3). They are fixed by pinning the legacy suite to
`POB_GAME=poe1` (`tests/setup.poe1.cjs`); those three files now pass.
The remaining 14 are a Plan 2 cleanup, tracked rather than hidden.

## Review fixes (post-acceptance)

Independent whole-branch review of `e65437d..cf946e0` returned "with fixes"; all six
Important findings were fixed and covered by tests:

1. **Legacy-suite misattribution** — `tests/setup.poe1.cjs` + `jest.config.cjs`
   `setupFiles`; baseline run proves the remaining 14 failures pre-exist (above).
2. **Weapon sets through the MCP interface** — `lua_set_tree` now accepts the
   `lua_get_tree` shape (`weaponSet1`/`weaponSet2`) and forwards it; the reference gate
   calls `handleLuaSetTree` with that shape and asserts 24/24 survive.
3. **Version pin enforced** — `resolveConfiguredPoBLayout()` calls `assertPob2Version`,
   and `PoBLuaApiClient.start()` resolves the PoE2 layout (paths + version) instead of
   the PoE1 checkout rules. Unit test: a 0.22.0 install is a hard error.
4. **Reference gate pins numbers** — live stats and build info are compared with
   `reference.expected.json` at 1e-6 relative tolerance; rune lines must survive
   save/load; the stale fixture was regenerated (`treeVersion 0_5`).
5. **Gem-tab count** — source gem tabs are counted as the sum of `gemTabs` arrays
   (13, matching PoB2's 13 groups); the earlier 11 was a mislabeled entry count.
6. **PoE2 class names in schemas** — `lua_new_build`/`lua_get_tree`/`lua_get_build_info`
   document PoE2 classes and ascendancies; the bridge rejects unknown class or
   ascendancy names instead of silently using id 0.

Minor findings also fixed: flask toggle names the slot when `flask_number` is absent;
`set_build_notes` falls back to the detected XML root (and errors on an unknown root);
default builds directory follows the PoE2 default; the repo wrapper is located from
`POB_REPO_ROOT`/module location instead of an unvalidated cwd; a no-op `add_nodes`
delta no longer promotes an allocated weapon-set node to the common pool; `unwrapBuild`
returns `PoBBuild`; `POE2_STAT_KEYS` is published in the `lua_get_stats` description;
gitignored fixtures moved to `tests/fixtures/poe2/`; `reference.mjs` skips (not
crashes) on a clone without the local reference character.

Not addressed (recorded, not judged): macOS PoB2 layouts are unverified (Windows is
the target); `headless_pob2.lua` keeps `continuousIntegrationMode = os.getenv("CI")`
(behaviourally identical to the plan's `nil` with CI unset); PoB2 checkout mode is
untested because only the release install is present.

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
