# PoE2 Port Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `E:\pobmcp2` a working PoE2 MCP server core: PoB2 0.23.1 boots headless, builds load/save as `<PathOfBuilding2>`, and stats/tree (including 24+24 weapon-set nodes)/gems/items/config round-trip through MCP with numbers that match PoB2 GUI.

**Architecture:** Keep the existing TypeScript MCP server + repo-owned Lua bridge. Add a PoE2 layout resolver, a vendored headless wrapper for the release install, PoE2 branches in `pob_ops.lua`, and a reference-build acceptance gate. No PoE1 mode in this repo.

**Tech Stack:** Node 22, TypeScript 5 (Node16 modules), MCP SDK, LuaJIT 2.1, PoB2 0.23.1 release at `%APPDATA%\Path of Building Community (PoE2)`, Jest + `.mjs` smoke scripts.

**Spec:** `docs/superpowers/specs/2026-11-23-poe2-port-design.md`

## Global Constraints

- PoE2-only: `POB_GAME=poe2`; no PoE1 fallback or dual mode.
- PoB2 version pinned to `0.23.1`; never modify the install directory.
- Tree version `0_5`; new builds write `targetVersion="0_5"`, not PoB2's default `0_1`.
- All 113 MCP tool names stay unchanged; schema changes are additive only.
- Weapon-set passives are mandatory: 24 + 24 nodes must survive every round-trip.
- No fabricated numbers: each acceptance claim has a log/JSON under `builds/2026-11-23_poe2-port/`.
- Reference character data is local only: `builds/2026-11-23_poe2-port/reference/`, never in `tests/` or commits.
- Do not edit `AGENTS.md`, `CLAUDE.md`, or the running `E:\pobmcp` server.
- Windows paths; LuaJIT at `E:\pob-mcp\tools\luajit\luajit.exe` if `POB_CMD` is unset.

## Review Focus

1. **PoB2 release install has no `HeadlessWrapper.lua`** — the server must boot from the release layout by loading the repo-owned wrapper; a regression here kills every `lua_*` tool. Test: `tests/poe2/boot.mjs`.
2. **Build XML root is `<PathOfBuilding2>`** — parsers that look only for `PathOfBuilding` must return a clear error, not an empty build. Test: `tests/unit/poe2/buildService.test.ts`.
3. **Weapon sets 24 + 24** — a round-trip that merges or drops them produces wrong DPS/EHP and an over-budget tree. Test: `tests/poe2/reference.mjs`.
4. **Reference build has 11 skill groups, 15 items and runes** — item/gem parsing that silently drops sockets or groups makes every later number wrong. Test: `tests/poe2/reference.mjs`.
5. **PoE2 stat names differ** (`Spirit`, `DeflectChance`, `EffectiveBlockChance`, `EvadeChance`) — a PoE1 stat map returns `undefined`/0 and looks like a working build. Test: `tests/poe2/reference.mjs`.

---

## File Structure

**Create**
- `src/utils/pob2Environment.ts` — PoE2 root/layout/version resolution.
- `lua/headless_pob2.lua` — repo-owned bootstrapper for the release install.
- `tests/unit/poe2/pob2Environment.test.ts`
- `tests/unit/poe2/buildService.test.ts`
- `tests/poe2/boot.mjs` — engine smoke, writes `logs/boot.log`.
- `tests/poe2/reference.mjs` — end-to-end reference gate, writes `logs/reference.log`.
- `tools/poe2/import-character.mjs` — character JSON → build XML fixture generator.
- `builds/2026-11-23_poe2-port/logs/` — test logs (gitignored).

**Modify**
- `src/utils/pobLayout.ts` — `game`, `wrapper`, PoE2 layouts.
- `src/server/bootstrapBuild.ts` — `bootstrapBuildXml()`.
- `src/server/luaClientManager.ts` — PoE2 bootstrap XML, version gate.
- `src/pobLuaBridge.ts` — `importCharacterJson()`.
- `src/services/buildService.ts` — root unwrap, PoE2 slots/spec.
- `src/utils/pobXml.ts` — root helper, weapon-set parser.
- `src/utils/buildXml.ts` — preserve `<PathOfBuilding2>`.
- `src/types.ts` — PoE2 build/spec/weapon-set types.
- `src/services/statMapper.ts` — PoE2 stat keys.
- `src/handlers/luaHandlers.ts` — weapon-set + import-character passthrough.
- `src/server/toolSchemas.ts` — additive `weaponSets`/`weaponSet`/`slot_name` fields.
- `lua/vanilla_stdio_bridge.lua` — load `headless_pob2.lua`, new actions.
- `lua/pob_ops.lua` — PoE2 branches for info/tree/gems/items/flasks.
- `package.json` — `test:poe2` scripts.

---

### Task 0: Repository baseline

**Files:**
- Create: `.gitignore`
- Modify: none
- Test: `git status --short`

**Interfaces:**
- Produces: a commit point for every later task.

- [ ] **Step 1: Check whether git is initialized**

Run: `git rev-parse --is-inside-work-tree`
Expected: prints `true`. If it errors, run `git init` and continue.

- [ ] **Step 2: Create `.gitignore`**

Content: `node_modules/`, `build/`, `dist/`, `coverage/`, `builds/`, `.poe-session.env`, `.mcp.json`, `*.log`.

- [ ] **Step 3: Commit the baseline**

```bash
git add -A
git commit -m "chore: import PoE1 pob-mcp baseline for PoE2 port"
```

Expected: one commit containing the unchanged copy and the design/plan.

---

### Task 1: PoE2 layout + version gate

**Files:**
- Create: `src/utils/pob2Environment.ts`
- Modify: `src/utils/pobLayout.ts`
- Test: `tests/unit/poe2/pob2Environment.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type PoE2LayoutKind = "release" | "checkout";
  export interface PoE2Layout {
    kind: PoE2LayoutKind;
    root: string;
    src: string;
    luaPath: string[];
    luaCPath: string[];
    wrapper: string;
    version: string | null;
  }
  export function readPob2Version(root: string): string | null;
  export function resolvePoE2Layout(explicitRoot?: string): PoE2Layout;
  export function assertPob2Version(layout: PoE2Layout, required?: string): void;
  ```
- `src/utils/pobLayout.ts` `PoBLayout` gains `game: "poe1" | "poe2"` and `wrapper?: string`.

- [ ] **Step 1: Write the failing test**

`tests/unit/poe2/pob2Environment.test.ts`:
```ts
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolvePoE2Layout, readPob2Version, assertPob2Version } from "../../../src/utils/pob2Environment.js";

test("release layout points at root, lua/ modules and the repo wrapper", () => {
  const root = mkdtempSync(join(tmpdir(), "pob2-"));
  mkdirSync(join(root, "Modules"));
  mkdirSync(join(root, "lua"));
  writeFileSync(join(root, "Launch.lua"), "--");
  writeFileSync(join(root, "manifest.xml"), '<PoBVersion><Version number="0.23.1"/></PoBVersion>');
  const layout = resolvePoE2Layout(root);
  expect(layout.kind).toBe("release");
  expect(layout.src).toBe(root);
  expect(layout.luaPath).toContain(join(root, "lua", "?.lua"));
  expect(layout.luaPath).toContain(join(root, "lua", "?", "init.lua"));
  expect(layout.luaCPath).toContain(join(root, "?.dll"));
  expect(layout.wrapper.endsWith(join("lua", "headless_pob2.lua"))).toBe(true);
  expect(readPob2Version(root)).toBe("0.23.1");
});

test("version mismatch is a hard error", () => {
  const root = mkdtempSync(join(tmpdir(), "pob2-"));
  mkdirSync(join(root, "Modules"));
  mkdirSync(join(root, "lua"));
  writeFileSync(join(root, "Launch.lua"), "--");
  writeFileSync(join(root, "manifest.xml"), '<PoBVersion><Version number="0.22.0"/></PoBVersion>');
  expect(() => assertPob2Version(resolvePoE2Layout(root))).toThrow(/0\.23\.1/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/poe2/pob2Environment.test.ts --runInBand`
Expected: FAIL with "Cannot find module .../pob2Environment".

- [ ] **Step 3: Implement `src/utils/pob2Environment.ts`**

Release detection: `Launch.lua` + `Modules/` + `lua/` present. Checkout detection: root ends in `src` or has a sibling `runtime/`; then `src = root`, `root = dirname(root)`, `luaPath = [runtime/lua/?.lua, runtime/lua/?/init.lua]`, `luaCPath = [runtime/?.dll]`.
Version: regex `Version number="([^"]+)"` from `manifest.xml`; `null` if absent.
Wrapper: `path.resolve(POB_REPO_ROOT ?? process.cwd(), "lua", "headless_pob2.lua")`, with `POB_REPO_ROOT` fallback to the module location.
`assertPob2Version` throws `Expected PoB2 0.23.1 at <root>, found <version|missing>. Update the install or set POB2_ALLOW_VERSION_MISMATCH=true.`

- [ ] **Step 4: Wire `pobLayout.ts`**

`resolveConfiguredPoBLayout()`: if `(process.env.POB_GAME ?? "poe2") === "poe2"`, return `{ ...resolvePoE2Layout(process.env.POB2_ROOT || process.env.POB_PATH), game: "poe2" }`. Otherwise keep the old checkout/macos path with `game: "poe1"`.

- [ ] **Step 5: Run tests and build**

Run: `npx jest tests/unit/poe2/pob2Environment.test.ts --runInBand && npm run build`
Expected: PASS; `tsc` exits 0.

- [ ] **Step 6: Commit**

```bash
git add src/utils/pob2Environment.ts src/utils/pobLayout.ts tests/unit/poe2/pob2Environment.test.ts
git commit -m "feat(poe2): resolve release/checkout layout and pin engine version"
```

---

### Task 2: Headless bootstrapper + engine smoke

**Files:**
- Create: `lua/headless_pob2.lua`
- Modify: `lua/vanilla_stdio_bridge.lua`
- Test: `tests/poe2/boot.mjs`

**Interfaces:**
- Produces: a Lua process that answers `{ok:true,ready:true}` on stdout, then `ping`, `new_build`, `get_stats`.
- Consumes: `POB2_ROOT`, `POB_GAME=poe2`, `POB_WRAPPER` (optional), `POB_COMPAT` (optional).

- [ ] **Step 1: Write the failing smoke test**

`tests/poe2/boot.mjs`:
```js
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { PoBLuaApiClient } from "../../build/pobLuaBridge.js";

const root = process.env.POB2_ROOT || join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
if (!root || !existsSync(root)) { console.log("SKIP: POB2_ROOT not found"); process.exit(0); }
const client = new PoBLuaApiClient({
  cwd: root,
  cmd: process.env.POB_CMD || "luajit",
  args: [resolve("lua/vanilla_stdio_bridge.lua")],
  env: { POB_GAME: "poe2", POB2_ROOT: root },
  timeoutMs: 180000,
});
await client.start();
if (!(await client.ping())) throw new Error("no ping");
await client.newBuild();
const stats = await client.getStats(["Life", "Mana", "Spirit"]);
if (stats.Life !== 65 || stats.Mana !== 50 || stats.Spirit !== 100) {
  throw new Error(`unexpected level-1 stats: ${JSON.stringify(stats)}`);
}
await client.stop();
console.log("PASS boot");
```

At the top of the test, create `builds/2026-11-23_poe2-port/logs/` and define `log(...)` that
appends to `logs/boot.log`; call it for the PASS line and any failure. Do not rely on `tee`
(not available in PowerShell).

Use `existsSync` from `node:fs`; write the log to `builds/2026-11-23_poe2-port/logs/boot.log` with `tee` in the npm script.

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/poe2/boot.mjs`
Expected: FAIL — `dofile('HeadlessWrapper.lua')` cannot open the file, or `require('xml')` fails.

- [ ] **Step 3: Create `lua/headless_pob2.lua`**

Copy `builds/2026-11-23_poe2-port/HeadlessWrapper.upstream.lua` (upstream, no `#@` line). Add at the top:
```lua
local root = assert(os.getenv("POB2_ROOT"), "POB2_ROOT is required")
package.path = root .. "/lua/?.lua;" .. root .. "/lua/?/init.lua;" .. package.path
package.cpath = root .. "/?.dll;" .. package.cpath
```
Keep `dofile("Launch.lua")`; set `mainObject.continuousIntegrationMode = nil`; keep `newBuild`/`loadBuildFromXML`.
Move the zlib FFI `Inflate` block from `lua/vanilla_stdio_bridge.lua` into this wrapper.
Leave `Deflate` stubbed for Plan 1; Plan 2 adds it together with build codes.

- [ ] **Step 4: Modify `lua/vanilla_stdio_bridge.lua`**

Replace `dofile('HeadlessWrapper.lua')` with:
```lua
local wrapper = os.getenv('POB_WRAPPER')
if wrapper == nil or wrapper == '' then wrapper = ADAPTER_DIR .. 'headless_pob2.lua' end
dofile(wrapper)
```
Keep the existing `pob_compat` call before it. Remove the now-duplicated `Inflate` patch only if the wrapper defines it; otherwise keep the guard.

- [ ] **Step 5: Run test to verify it passes**

Run: `node tests/poe2/boot.mjs`
Expected: prints `PASS boot`. If it fails with `module 'sha1' not found`, add `<root>/lua/?/init.lua` to `package.path` (the wrapper does this).

- [ ] **Step 6: Commit**

```bash
git add lua/headless_pob2.lua lua/vanilla_stdio_bridge.lua tests/poe2/boot.mjs
git commit -m "feat(poe2): boot the release install with a repo-owned headless wrapper"
```

---

### Task 3: PoE2 bootstrap build + capabilities

**Files:**
- Modify: `src/server/bootstrapBuild.ts`, `src/server/luaClientManager.ts`, `lua/vanilla_stdio_bridge.lua`
- Test: `tests/unit/poe2/bootstrapBuild.test.ts`, `tests/poe2/boot.mjs`

**Interfaces:**
- Produces: `bootstrapBuildXml(game: "poe2" | "poe1", level?: number): string`.
- `get_capabilities` returns `{ game: "poe2", pobVersion: string, treeVersion: string, actions: string[] }`.

- [ ] **Step 1: Write the failing unit test**

`tests/unit/poe2/bootstrapBuild.test.ts`:
```ts
import { bootstrapBuildXml } from "../../../src/server/bootstrapBuild.js";

test("PoE2 bootstrap uses PathOfBuilding2 and tree 0_5", () => {
  const xml = bootstrapBuildXml("poe2", 1);
  expect(xml).toContain("<PathOfBuilding2>");
  expect(xml).toContain('targetVersion="0_5"');
  expect(xml).toContain('className="Ranger"');
  expect(xml).not.toContain("<PathOfBuilding>");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/poe2/bootstrapBuild.test.ts --runInBand`
Expected: FAIL with "bootstrapBuildXml is not a function".

- [ ] **Step 3: Implement `bootstrapBuildXml`**

In `src/server/bootstrapBuild.ts`, return the exact XML from `builds/2026-11-23_poe2-port/probe-new-build.xml`'s `<Build>` line:
`<?xml version="1.0" encoding="UTF-8"?><PathOfBuilding2><Build level="1" targetVersion="0_5" className="Ranger"/></PathOfBuilding2>`.
`luaClientManager.initClient` resolves `cwd` from `resolveConfiguredPoBLayout()` (so `POB2_ROOT`
works without `POB_PATH`) and passes `bootstrapBuildXml(game, 1)` instead of its hardcoded PoE1 string.

- [ ] **Step 4: Replace the hardcoded PoE1 class/ascendancy maps**

`lua/vanilla_stdio_bridge.lua` maps `className`/`ascendancy` through `CLASS_IDS` and
`ASCENDANCY_IDS`, which are PoE1-only (Scion/Marauder/…). Add `buildClassMaps()`:
- PoE2: iterate `build.spec.tree.classes`; `classId = class.integerId`, name = `class.name`;
  for each `class.ascendancies`, `ascendId = array index`, name = `a.name`.
- Fallback: the existing static maps when `build.spec.tree.classes` is absent.
Use the maps in `handlers.new_build`. Add `lua_new_build({className:"Witch", ascendancy:"Infernalist"})`
to `tests/poe2/boot.mjs` and assert `get_build_info()` returns those names.

- [ ] **Step 5: Extend `get_capabilities`**

In `lua/vanilla_stdio_bridge.lua`, add a local reader and fields:
```lua
local function readPob2Version()
  local root = os.getenv('POB2_ROOT')
  local f = root and io.open(root .. '/manifest.xml', 'rb')
  if not f then return nil end
  local s = f:read('*a'); f:close()
  return s:match('Version number="([^"]+)"')
end
```
Add to the `get_capabilities` response: `game = 'poe2'`,
`pobVersion = readPob2Version()`,
`treeVersion = build and build.spec and build.spec.treeVersion or nil`.

- [ ] **Step 6: Run tests**

Run: `npx jest tests/unit/poe2/bootstrapBuild.test.ts --runInBand && node tests/poe2/boot.mjs`
Expected: PASS, then `PASS boot`; extend the smoke to assert `capabilities.game === "poe2"`.

- [ ] **Step 7: Commit**

```bash
git add src/server/bootstrapBuild.ts src/server/luaClientManager.ts lua/vanilla_stdio_bridge.lua tests/unit/poe2/bootstrapBuild.test.ts
git commit -m "feat(poe2): bootstrap builds on tree 0_5 and report capabilities"
```

---

### Task 4: `<PathOfBuilding2>` XML model

**Files:**
- Modify: `src/utils/pobXml.ts`, `src/services/buildService.ts`, `src/utils/buildXml.ts`, `src/types.ts`
- Test: `tests/unit/poe2/buildService.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function unwrapBuild(parsed: unknown): any | undefined; // PathOfBuilding2 || PathOfBuilding
  export function buildXmlRootName(xml: string): "PathOfBuilding2" | "PathOfBuilding" | null;
  export function weaponSetsOf(spec: any): { 1: number[]; 2: number[] };
  ```
- `PoBBuild.Build` gains `targetVersion?: string`; `TreeSpec` gains `WeaponSet1?: { nodes?: string }`, `WeaponSet2?: { nodes?: string }`.

- [ ] **Step 1: Write the failing test**

`tests/unit/poe2/buildService.test.ts`:
```ts
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { XMLParser } from "fast-xml-parser";
import { unwrapBuild, weaponSetsOf } from "../../../src/utils/pobXml.js";

test("PoE2 root is accepted and weapon sets are read", () => {
  const xml = readFileSync(resolve("builds/2026-11-23_poe2-port/probe-new-build.xml"), "utf8");
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" });
  const parsed = parser.parse(xml);
  const build = unwrapBuild(parsed);
  expect(build?.Build?.["@_className"]).toBe("Ranger");
  expect(build?.Tree?.Spec?.["@_treeVersion"]).toBe("0_5");
  const sets = weaponSetsOf({ WeaponSet1: { "@_nodes": "1,2" }, WeaponSet2: { "@_nodes": "3" } });
  expect(sets).toEqual({ 1: [1, 2], 2: [3] });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/poe2/buildService.test.ts --runInBand`
Expected: FAIL with "unwrapBuild is not a function".

- [ ] **Step 3: Implement the helpers**

`unwrapBuild`: `parsed?.PathOfBuilding2 ?? parsed?.PathOfBuilding`.
`buildXmlRootName`: regex `/<(PathOfBuilding2?)[ >]/`.
`weaponSetsOf`: normalize `nodes` from `WeaponSet1/2` attributes into sorted number arrays.

- [ ] **Step 4: Wire the readers**

`buildService.readBuild` uses `unwrapBuild(parsed)`.
`buildXml` uses `buildXmlRootName` and preserves the root element on save.
`getActiveSpec`/`parseAllocatedNodes` unchanged except types.

- [ ] **Step 5: Run tests and build**

Run: `npx jest tests/unit/poe2/buildService.test.ts --runInBand && npm run build`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/utils/pobXml.ts src/services/buildService.ts src/utils/buildXml.ts src/types.ts tests/unit/poe2/buildService.test.ts
git commit -m "feat(poe2): read and write PathOfBuilding2 builds"
```

---

### Task 5: Reference fixture generator

**Files:**
- Modify: `lua/vanilla_stdio_bridge.lua`, `src/pobLuaBridge.ts`
- Create: `tools/poe2/import-character.mjs`
- Test: `tests/poe2/reference.mjs`

**Interfaces:**
- Produces: `PoBLuaApiClient.importCharacterJson(character: unknown): Promise<{ xml: string }>`.
- Produces: `builds/2026-11-23_poe2-port/reference/reference.xml` and `reference.expected.json`.

- [ ] **Step 1: Add the Lua action**

In `lua/vanilla_stdio_bridge.lua`:
```lua
handlers.import_character_json = function(params)
  if type(params) ~= 'table' or type(params.character) ~= 'table' then
    return { ok = false, error = 'character is required' }
  end
  build.importTab:ImportPassiveTreeAndJewels(params.character)
  build.calcsTab:BuildOutput()
  build.importTab:ImportItemsAndSkills(params.character)
  build.calcsTab:BuildOutput()
  return { ok = true, xml = build:SaveDB('imported-character') }
end
```
Add it to `LOAD_INDEPENDENT`? No — it needs a build; call after `new_build`.

- [ ] **Step 2: Add the TS method**

In `src/pobLuaBridge.ts`:
```ts
async importCharacterJson(character: unknown): Promise<{ xml: string }> {
  const res = await this.send({ action: "import_character_json", params: { character } });
  if (!res?.ok) throw new Error(res?.error ?? "import_character_json failed");
  return { xml: res.xml };
}
```

- [ ] **Step 3: Write the fixture generator**

`tools/poe2/import-character.mjs`: read `builds/2026-11-23_poe2-port/reference/poe_api_response.json`, spawn the bridge (same options as `tests/poe2/boot.mjs`), `newBuild()`, `importCharacterJson(character)`, write `reference.xml`, then `loadBuildXml`, `getTree`, `getItems`, `getSkills`, `getStats([...])`, write `reference.expected.json` with `{ tree, items, groups, stats }`.

- [ ] **Step 4: Run the generator**

Run: `node tools/poe2/import-character.mjs`
Expected: `reference.xml` exists; `reference.expected.json` has `tree.common=102`, `tree.weaponSet1=24`, `tree.weaponSet2=24`, `items=15`, `groups=11`.

- [ ] **Step 5: Write the reference test**

`tests/poe2/reference.mjs` loads `reference.xml` through the bridge and asserts:
- `getBuildInfo().treeVersion === "0_5"`;
- `getTree()` gives 102 common + 24 + 24 (compare to `reference.expected.json`);
- `getItems().length === 15`;
- `getSkills().groups.length === 11`;
- `getStats(["Life","TotalEHP","Spirit","DeflectChance"])` returns finite numbers;
- save to a temp file, reload, stats are identical (tolerance `1e-6`).

Append the same PASS/FAIL transcript to `builds/2026-11-23_poe2-port/logs/reference.log`.

- [ ] **Step 6: Commit**

```bash
git add lua/vanilla_stdio_bridge.lua src/pobLuaBridge.ts tools/poe2/import-character.mjs tests/poe2/reference.mjs
git commit -m "test(poe2): generate and gate on the live reference character"
```

---

### Task 6: Build info + PoE2 stat map

**Files:**
- Modify: `lua/pob_ops.lua`, `src/services/statMapper.ts`, `src/pobLuaBridge.ts`
- Test: `tests/poe2/reference.mjs`

**Interfaces:**
- `get_build_info` returns `treeVersion` from `build.spec.treeVersion`.
- `statMapper` exposes `POE2_STAT_KEYS` including `Spirit`, `SpiritUnreserved`, `DeflectChance`, `DeflectionRating`, `EffectiveBlockChance`, `EvadeChance`.
- `getStats()` default fields include `Spirit` and `TotalEHP`.

- [ ] **Step 1: Fix `get_build_info`**

In `lua/pob_ops.lua`:
```lua
treeVersion = build.spec and build.spec.treeVersion or build.targetVersion or nil,
```

- [ ] **Step 2: Add the PoE2 stat map**

In `src/services/statMapper.ts`, add `POE2_STAT_KEYS` with the keys above and merge them into the default `getStats` field list when `POB_GAME=poe2`.

- [ ] **Step 3: Run the reference test**

Run: `node tests/poe2/reference.mjs`
Expected: `info.treeVersion === "0_5"`; `stats.Spirit` and `stats.DeflectChance` are finite.

- [ ] **Step 4: Commit**

```bash
git add lua/pob_ops.lua src/services/statMapper.ts src/pobLuaBridge.ts
git commit -m "feat(poe2): report spec tree version and PoE2 stat keys"
```

---

### Task 7: Tree allocation with weapon sets

**Files:**
- Modify: `lua/pob_ops.lua` (`import_from_node_list`, `get_tree`, `set_tree`, `update_tree_delta`)
- Modify: `src/handlers/luaHandlers.ts`, `src/server/toolSchemas.ts`
- Test: `tests/poe2/reference.mjs`

**Interfaces:**
- `get_tree` returns `{ nodes: number[], weaponSet1: number[], weaponSet2: number[], ... }`.
- `set_tree` accepts `weaponSets?: { 1: number[]; 2: number[] }`.
- `update_tree_delta` accepts `weaponSet?: 1 | 2` for `addNodes`.
- Lua: `import_from_node_list(..., nodes, overrides, mastery, treeVersion, weaponSets)`.

- [ ] **Step 1: Fix the PoE2 `ImportFromNodeList` call**

In `pob_ops.import_from_node_list`, add `weaponSets` as the 9th argument. When `debug.getinfo(...).nparams >= 10` (self + 9), call:
```lua
spec:ImportFromNodeList(nil, classId, ascendId, secondaryId, nodes, weaponSets or {}, overrides or {}, mergedMastery, treeVersion)
```
Keep the 8-argument PoE1 branch for safety, but PoE2 is the only supported game in this repo.

- [ ] **Step 2: Read weapon sets in `get_tree`**

Iterate `spec.allocNodes`; append each `id` to `out.nodes` and, when `node.allocMode == 1/2`, to `out.weaponSet1/2`. Sort all three.

- [ ] **Step 3: Write weapon sets in `set_tree` / `update_tree_delta`**

Build `weaponSets[id] = 1|2` from `params.weaponSets`; for `update_tree_delta`, assign `params.weaponSet` to every added node that has no explicit set. Pass the map to `import_from_node_list`.

- [ ] **Step 4: Extend the tool schemas additively**

`lua_set_tree`: add optional `weaponSets` object with `1`/`2` arrays of numbers.
`update_tree_delta`: add optional `weaponSet` enum `[1, 2]`.
Handlers pass the new fields through; no existing field changes.

- [ ] **Step 5: Test 24 + 24 round-trip**

Extend `tests/poe2/reference.mjs`:
```js
const tree = await client.getTree();
assert(tree.weaponSet1.length === 24 && tree.weaponSet2.length === 24);
const restored = await client.setTree({ ...tree, weaponSets: { 1: tree.weaponSet1, 2: tree.weaponSet2 } });
assert(restored.weaponSet1.length === 24 && restored.weaponSet2.length === 24);
```
Then remove one set2 node via `updateTreeDelta`, assert 23, re-add with `weaponSet: 2`, assert 24.

- [ ] **Step 6: Run and commit**

Run: `node tests/poe2/reference.mjs`
Expected: PASS with 24/24 preserved.

```bash
git add lua/pob_ops.lua src/handlers/luaHandlers.ts src/server/toolSchemas.ts tests/poe2/reference.mjs
git commit -m "feat(poe2): preserve weapon-set passives across tree operations"
```

---

### Task 8: Skills, supports and main selection

**Files:**
- Modify: `lua/pob_ops.lua` (`add_gem`, `set_main_selection`, `get_skills`, `save_build`), `src/handlers/luaHandlers.ts`
- Test: `tests/poe2/reference.mjs`, `tests/poe2/boot.mjs`

**Interfaces:**
- `add_gem({ groupIndex, gemName, level, quality })` resolves via `build.skillsTab:FindSkillGem`.
- `set_main_selection({ mainSocketGroup, mainActiveSkill? })` reads `build.skillsTab.skillSets[activeSkillSetId].socketGroupList`.

- [ ] **Step 1: Fix `add_gem`**

Replace the `for _, gemData in pairs(build.data.gems)` lookup with:
```lua
local lookupErr, gemData = build.skillsTab:FindSkillGem(gemInstance.nameSpec)
if lookupErr then return nil, lookupErr end
gemInstance.gemId = gemData.id
gemInstance.skillId = gemData.grantedEffectId
gemInstance.gemData = gemData
```

- [ ] **Step 2: Fix `set_main_selection`**

Use the active skill set:
```lua
local skillSet = build.skillsTab.skillSets[build.skillsTab.activeSkillSetId or 1]
local g = skillSet and skillSet.socketGroupList[build.mainSocketGroup]
```

- [ ] **Step 3: Fix `get_skills` and `save_build`**

`get_skills`: iterate `build.skillsTab.skillSets[activeSkillSetId].socketGroupList` instead of
`build.skillsTab.socketGroupList`.
`save_build`: re-process every socket group in every skill set (PoE2 keeps groups per
`SkillSet`), not only `build.skillsTab.socketGroupList`.

- [ ] **Step 4: Add a synthetic support test**

In `tests/poe2/boot.mjs` (after the level-1 assertions), add the bow text from `builds/2026-11-23_poe2-port/trade2_item_text.txt`, `createSocketGroup`, `addGem("Lightning Arrow")`, `addGem("Rapid Attacks I")`, `setMainSelection`, then assert `TotalDPS > 0` (the probe measured 11.625 at level 90).

- [ ] **Step 5: Reference groups test**

In `tests/poe2/reference.mjs`, assert the 11 groups and that every group's `gemList` is non-empty where `reference.expected.json` says so.

- [ ] **Step 6: Run and commit**

Run: `node tests/poe2/boot.mjs && node tests/poe2/reference.mjs`
Expected: PASS.

```bash
git add lua/pob_ops.lua src/handlers/luaHandlers.ts tests/poe2/boot.mjs tests/poe2/reference.mjs
git commit -m "feat(poe2): resolve gems and main selection on skill sets"
```

---

### Task 9: Items, item text and flasks/charms

**Files:**
- Modify: `lua/pob_ops.lua` (`get_items`, `set_flask_active`, `NUM_FLASK_SLOTS`), `src/server/toolSchemas.ts`
- Test: `tests/poe2/boot.mjs`, `tests/poe2/reference.mjs`

**Interfaces:**
- `get_items` returns PoE2 slots, including `Charm 1..3`, `Ring 3`, `Arm/Leg`.
- `set_flask_active({ index?, slotName?, active })` toggles `Flask 1/2` or `Charm 1..3`.
- `add_item_text` remains unchanged; PoE2 text is parsed by PoB2.

- [ ] **Step 1: Fix flask slots**

Set `NUM_FLASK_SLOTS = 2`; add `NUM_CHARM_SLOTS = 3`. `set_flask_active` uses `params.slotName` when present; otherwise `Flask <index>`. For a charm, the slot name is `Charm <index>`.

- [ ] **Step 2: Extend the tool schema additively**

`toggle_flask`: add optional `slot_name`; keep `index` and `active`.

- [ ] **Step 3: Test items and item text**

In `tests/poe2/boot.mjs`, add the trade2 bow text to an empty build and assert `getItems()` contains a `Weapon 1` entry and `parse_item` returns `unparsed: []`.
In `tests/poe2/reference.mjs`, assert 15 equipped items and that toggling a flask/charm does not throw.

- [ ] **Step 4: Run and commit**

Run: `node tests/poe2/boot.mjs && node tests/poe2/reference.mjs`
Expected: PASS.

```bash
git add lua/pob_ops.lua src/server/toolSchemas.ts tests/poe2/boot.mjs tests/poe2/reference.mjs
git commit -m "feat(poe2): PoE2 item slots and flask/charm toggles"
```

---

### Task 10: Config (enemy, boss preset, PoE1-only keys)

**Files:**
- Modify: `lua/pob_ops.lua` (only if needed), `src/handlers/configHandlers.ts`
- Test: `tests/poe2/reference.mjs`

**Interfaces:**
- `get_config`/`set_config` accept `enemyIsBoss`, `enemyLevel`, `presetBossSkills`.
- `bandit`/`pantheon` requests return a clear `notSupported` error in PoE2.

- [ ] **Step 1: Add the guard**

In `src/handlers/configHandlers.ts`, before calling the bridge:
```ts
const poe1Only = new Set(["bandit", "pantheonMajorGod", "pantheonMinorGod"]);
if (poe1Only.has(varName)) throw new Error(`${varName} does not exist in PoE2`);
```

- [ ] **Step 2: Test**

In `tests/poe2/reference.mjs`, set `enemyIsBoss="Pinnacle"` and `enemyLevel=82`, assert `get_config` echoes them; assert `set_config("bandit")` throws `/does not exist in PoE2/`.

- [ ] **Step 3: Run and commit**

Run: `node tests/poe2/reference.mjs`
Expected: PASS.

```bash
git add src/handlers/configHandlers.ts tests/poe2/reference.mjs
git commit -m "feat(poe2): guard PoE1-only config keys"
```

---

### Task 11: End-to-end acceptance gate

**Files:**
- Modify: `tests/poe2/reference.mjs`, `package.json`
- Test: the gate itself

**Interfaces:**
- `npm run test:poe2` runs build + boot + reference.
- `npm run test:poe2:boot` and `npm run test:poe2:reference` run individually.

- [ ] **Step 1: Add package scripts**

```json
"test:poe2:boot": "node tests/poe2/boot.mjs",
"test:poe2:reference": "node tests/poe2/reference.mjs",
"test:poe2": "npm run build && node tests/poe2/boot.mjs && node tests/poe2/reference.mjs"
```

- [ ] **Step 2: Make the gate compare saved stats**

In `tests/poe2/reference.mjs`:
- load `reference.xml`, read `getStats` into `before`;
- `saveBuild` to `builds/2026-11-23_poe2-port/reference/round-trip.xml`;
- `loadBuildXml` that file;
- read `after`;
- assert every compared key differs by ≤ `1e-6` relative.

- [ ] **Step 3: Run the full gate**

Run: `npm run test:poe2`
Expected: boot PASS, reference PASS, `logs/reference.log` shows 102/24/24/15/11.

- [ ] **Step 4: Commit**

```bash
git add package.json tests/poe2/reference.mjs
git commit -m "test(poe2): end-to-end engine and reference-build gate"
```

---

### Task 12: Plan-1 acceptance report

**Files:**
- Create: `docs/superpowers/reports/2026-11-23-poe2-plan1-report.md`
- Logs: `builds/2026-11-23_poe2-port/logs/plan1-final.log` (gitignored)
- Test: none (report cites logs)

**Interfaces:**
- Produces: a report a reviewer can check without re-running anything.

- [ ] **Step 1: Write the report**

Include: PoB2 version/path, SHA256 of `reference.xml`, counts 102/24/24/15/11, stat keys, boot log path, reference log path, commands run, and every number with its log file.

- [ ] **Step 2: Re-run the gate and paste the tail**

Run: `npm run test:poe2 2>&1 | Tee-Object -FilePath builds/2026-11-23_poe2-port/logs/plan1-final.log`
Expected: PASS lines. Paste the tail into the report.

- [ ] **Step 3: Commit**

```bash
git add docs/superpowers/reports/2026-11-23-poe2-plan1-report.md
git commit -m "docs(poe2): plan-1 acceptance report"
```

---

## Self-Review

**Spec coverage:** Plan 1 implements design §3.2–3.5, §3.9–3.10, §4.1–4.3 (core), §4.5 (weapon sets), §5 Этап 1, §8.9–8.14. Items/trade/ninja/validation (design §3.6–3.7, §4.2 rows for trade/ninja/defence) are Plan 2; the PoE2 stat map is Task 6. B-tier tools are Plan 3. `tools/` data pipeline is Plan 4. Tier D is Plan 5.

**Step scan:** Each step names a file/signature or a test assertion; no "handle edge cases" placeholders. The zlib copy and the PoB2 `ImportFromNodeList` signature are the only code blocks the implementer cannot infer, and both are exact.

**Type consistency:** `PoE2Layout` fields are used by `pobLayout` and `luaClientManager`; `unwrapBuild`/`weaponSetsOf` are used by `buildService` and tests; `weaponSet1/2` naming matches `get_tree` and `reference.mjs`; `importCharacterJson` matches the Lua action name.

**Review Focus tests:** Release layout → Task 2; `<PathOfBuilding2>` → Task 4; weapon sets → Task 7; 11 groups/15 items → Tasks 5, 8, 9; PoE2 stat keys → Task 6.

**Proportion:** The plan is longer than the spec section it implements because it pins file paths, signatures and test assertions; it does not include implementation bodies except the two exact signatures above.
