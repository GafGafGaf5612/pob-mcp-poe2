# PoE2 `points_check` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Validate any PoE2 build XML against PoB2's point accounting without starting PoB2: allocated nodes, asc/weapon-set counts, the 99 + quest-point budget, the minimum level, and a `--ceiling` gate.

**Architecture:** A module parses `<Spec>` / `<WeaponSet1>` / `<WeaponSet2>` node lists and the `<Build level>`, classifies every node with the compiled `TREE05` snapshot (`build/data/tree05.generated.js`), and reproduces `PassiveSpecClass:CountAllocNodes` semantics. A CLI prints a summary or JSON and exits non-zero on violations.

**Tech Stack:** Node 22 ESM, `TREE05` from the generated tree snapshot, `node:assert/strict`.

**Spec:** `docs/superpowers/specs/2026-11-23-poe2-port-design.md`. Counting rules: PoB2 `Classes/PassiveSpec.lua:992`; budget: `Modules/Build.lua:1003-1011`.

## Global Constraints

- PoE2 only; the tool reads an XML and the tree snapshot compiled from the committed `src/data/tree05.generated.ts` (run `npm run build` first), never the game install or PoB2 at runtime.
- Raw client indices are not renumbered; node ids are the tree ids from `TREE05`.
- Quest points default to **24** for 0.5 (PoB2 `maxWeaponSets`); `--quest-points` and `--extra` override.
- A build that violates a rule exits non-zero; `--json` still prints the full report.
- No `AGENTS.md` edits.

## Verified facts (reference build)

`builds/2026-11-23_poe2-port/reference/reference.xml`: level **93**, `<Spec nodes>` 152, `<WeaponSet1>` 24, `<WeaponSet2>` 24 (disjoint, both inside Spec). Classification with `TREE05`: 1 class start, 1 ascendancy start, 8 ascendancy, 1 multiple-choice option, 141 normal, 6 sockets. `141 − min(24,24) = 117` = PoB2 `get_tree.commonPointsUsed`; `pointsBudget` 123; `weaponSet1Used/2Used` 24/24; `ascendancyPointsUsed` 8.

Budget and level from PoB2 (`Modules/Build.lua:1003-1011`):

- `usedMax = 99 + maxWeaponSets + extra`, `maxWeaponSets` = total quest points (24).
- `normalPassives = PointsUsed − min(weaponSet1Used, weaponSet2Used)`.
- `minimumLevel = PointsUsed + 1 − questPoints − extra − min(weaponSet1Used, weaponSet2Used)`.
- Reference: `minimumLevel = 141 + 1 − 24 − 24 = 94`, so the level-93 fixture is one level short. That is a real finding, not a test fixture to hide.

## Review Focus

1. **Count parity with PoB2.** Class starts, ascendancy starts, multiple-choice options and free nodes must not enter the counts; weapon-set nodes must not be double-counted against the common budget.
2. **Index vs id.** `<Spec nodes>` holds tree ids; a lookup by array position must not be used.
3. **Weapon-set membership.** Every `<WeaponSet1/2>` node must also be in `<Spec>`; a stray node is a corrupt build.
4. **Level arithmetic.** `minimumLevel` uses `PointsUsed` (including both weapon sets) minus one set; using `common` instead gives a wrong level.
5. **Ceiling honesty.** `--ceiling` must fail on spare points, missing ascendancy points, or level < 100; it is a gate, not a report.

---

### Task 1: Parse, classify, count

**Files:**
- Create: `tools/poe2/points_check.mjs`
- Test: `tests/poe2/points-check.mjs`

**Interfaces:**
- Produces:
  - `checkBuild(xml: string, { questPoints = 24, extra = 0 } = {}) -> { level, specNodes, weaponSet1, weaponSet2, classStarts, ascendancyStarts, ascendancyPoints, secondaryAscendancyPoints, multipleChoiceOptions, sockets, pointsUsed, commonPoints, usedMax, spare, minimumLevel, ascendancyMax, secondaryAscendancyMax, errors: string[], warnings: string[] }`
  - CLI: `node tools/poe2/points_check.mjs <build.xml> [--ceiling] [--quest-points N] [--extra N] [--json]`
- Classification follows `Classes/PassiveSpec.lua:992`: skip `classesStart`/`isAscendancyStart`; `ascendancyName` counts as asc unless `isMultipleChoiceOption`; `isJewelSocket` counts sockets but stays in `pointsUsed`.

- [ ] **Step 1: Write the failing test**

`tests/poe2/points-check.mjs`:
```js
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkBuild } from "../../tools/poe2/points_check.mjs";

const xml = readFileSync("builds/2026-11-23_poe2-port/reference/reference.xml", "utf8");
const report = checkBuild(xml);
assert.equal(report.level, 93);
assert.equal(report.specNodes, 152);
assert.equal(report.weaponSet1, 24);
assert.equal(report.weaponSet2, 24);
assert.equal(report.classStarts, 1);
assert.equal(report.ascendancyStarts, 1);
assert.equal(report.ascendancyPoints, 8);
assert.equal(report.secondaryAscendancyPoints, 0);
assert.equal(report.multipleChoiceOptions, 1);
assert.equal(report.sockets, 6);
assert.equal(report.pointsUsed, 141);
assert.equal(report.commonPoints, 117);
assert.equal(report.usedMax, 123);
assert.equal(report.spare, 6);
assert.equal(report.minimumLevel, 94);
assert.deepEqual(report.errors, []);
console.log("PASS points-check: reference counts");
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/points-check.mjs`
Expected: FAIL — cannot find `tools/poe2/points_check.mjs`.

- [ ] **Step 3: Implement the parser and classifier**

Read `<Build ... level="N">`, `<Spec ... nodes="...">`, `<WeaponSet1 nodes="...">`, `<WeaponSet2 nodes="...">` with regexes (the XML is single-line, PoB-generated). Split on `,`, drop empties, dedupe while keeping order. A node missing from `TREE05.nodes` adds an error `unknown node <id>` and does not count.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node tests/poe2/points-check.mjs`
Expected: `PASS points-check: reference counts`.

- [ ] **Step 5: Commit**

```bash
git add tools/poe2/points_check.mjs tests/poe2/points-check.mjs
git commit -m "feat(poe2): count allocated nodes from a build xml"
```

---

### Task 2: Budget, level and ceiling checks

**Files:**
- Modify: `tools/poe2/points_check.mjs`
- Modify: `tests/poe2/points-check.mjs`

**Interfaces:**
- `errors` is non-empty when any of: common points over budget, weapon set over quest points, ascendancy > 8, secondary > 8, level < `minimumLevel`, weapon-set node not in `<Spec>`, unknown node.
- `--ceiling` adds an error unless level is 100, `spare === 0`, and `ascendancyPoints === 8`.
- CLI exit code is 1 when `errors.length > 0`, 0 otherwise.

- [ ] **Step 1: Write the failing tests**

Append to `tests/poe2/points-check.mjs`:
```js
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

// The fixture is one level short: minimum 94, recorded 93.
assert.match(report.errors.join("\n"), /needs level 94/);

const lowLevel = xml.replace(/level="93"/, 'level="90"');
assert.match(checkBuild(lowLevel).errors.join("\n"), /needs level 94/);

const unknown = xml.replace(/nodes="([0-9]+)/, 'nodes="$1,999999999');
assert.match(checkBuild(unknown).errors.join("\n"), /unknown node 999999999/);

const stray = xml.replace(/<WeaponSet1 nodes="/, '<WeaponSet1 nodes="999999998,');
assert.match(checkBuild(stray).errors.join("\n"), /weapon set node 999999998/);

const ceiling = spawnSync(process.execPath, [resolve("tools/poe2/points_check.mjs"), "--ceiling", "builds/2026-11-23_poe2-port/reference/reference.xml"], { encoding: "utf8" });
assert.equal(ceiling.status, 1);
assert.match(ceiling.stdout, /spare 6/);

const json = spawnSync(process.execPath, [resolve("tools/poe2/points_check.mjs"), "--json", "builds/2026-11-23_poe2-port/reference/reference.xml"], { encoding: "utf8" });
assert.equal(json.status, 1, "fixture is one level short");
assert.equal(JSON.parse(json.stdout).commonPoints, 117);
console.log("PASS points-check: budget, level, ceiling");
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/points-check.mjs`
Expected: FAIL — `checkBuild` returns no `errors` yet / CLI missing.

- [ ] **Step 3: Implement the checks and the CLI**

Summary line: `level 93, points 141 (common 117/123, spare 6), weapon sets 24/24 of 24, asc 8/8, secondary 0/8, minimum level 94`. Errors print one per line and set exit 1. `--json` prints the full report object.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node tests/poe2/points-check.mjs`
Expected: both PASS lines.

- [ ] **Step 5: Commit**

```bash
git add tools/poe2/points_check.mjs tests/poe2/points-check.mjs
git commit -m "feat(poe2): enforce point budget, level and ceiling"
```

---

### Task 3: PoB2 cross-check, gate and docs

**Files:**
- Modify: `tests/poe2/points-check.mjs`
- Modify: `package.json` (`test:poe2` adds `node tests/poe2/points-check.mjs` before parity)
- Create: `tools/poe2/points_check.md`
- Create: `docs/superpowers/reports/2026-11-24-poe2-points-check-report.md`

- [ ] **Step 1: Cross-check the counts against `get_tree`**

When the PoB2 install exists, load the reference XML through `PoBLuaApiClient` (same pattern as `tests/poe2/points.mjs`) and assert `tree.commonPointsUsed === report.commonPoints`, `tree.weaponSet1Used === report.weaponSet1`, `tree.weaponSet2Used === report.weaponSet2`, `tree.ascendancyPointsUsed === report.ascendancyPoints`, `tree.pointsBudget === report.usedMax`. Skip with a `SKIP` line when absent.

- [ ] **Step 2: Run the test**

Run: `node tests/poe2/points-check.mjs`
Expected: `PASS points-check: reference counts`, `PASS points-check: budget, level, ceiling`, `PASS points-check: matches PoB2 get_tree` (or SKIP).

- [ ] **Step 3: Add the gate**

`test:poe2` becomes `… && node tests/poe2/points-check.mjs && node tests/poe2/parity.mjs`. Run `npm run test:poe2`; expected `{"ok":91,"notSupported":13,"skipped":9}`.

- [ ] **Step 4: Document**

`tools/poe2/points_check.md`: the formula, the reference numbers, why level 93 < 94 is reported, `--ceiling` semantics, and that connectivity/orphan checks and act-clamped level estimation are out of scope.

- [ ] **Step 5: Report and commit**

Report: the reference table, the 1-level finding, the PoB2 cross-check, and the limits. Then:
```bash
git add package.json tools/poe2/points_check.md tests/poe2/points-check.mjs docs/superpowers/reports/2026-11-24-poe2-points-check-report.md
git commit -m "docs(poe2): document the point checker"
git push origin poe2-port-foundation
```

## Acceptance

- [ ] Reference: level 93, 152 nodes, 141 points, common 117/123, spare 6, ws 24/24, asc 8/8, minimum level 94.
- [ ] `errors` contains `needs level 94` for the fixture.
- [ ] Unknown node id, stray weapon-set node, low level and `--ceiling` all exit 1 with the right message.
- [ ] `--json` is valid JSON with the same numbers.
- [ ] PoB2 `get_tree` agrees with all five counts (or the check is SKIPped without PoB2).
- [ ] `npm run test:poe2` is green.
