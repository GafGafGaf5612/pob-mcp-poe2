# PoE2 data JSON from PoB2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generate `bases_poe2.json`, `uniques_poe2.json` and `mods_poe2.json` from the installed PoB2 data, with a deterministic JSON encoder and a manifest of source/output hashes, so the files can be committed and checked.

**Architecture:** A LuaJIT dumper loads PoB2's declarative data files and writes deterministic JSON (keys sorted, arrays preserved). A Node generator resolves the PoB2 root, enumerates the base/unique files, runs the dumper for each mode, writes `tools/data/*.json` plus `poe2-data.manifest.json`, and `--check` re-runs and compares.

**Tech Stack:** Node 22 ESM, LuaJIT, PoB2 `lua/dkjson` only if needed (custom encoder for determinism), `node:crypto`.

**Spec:** `docs/superpowers/specs/2026-11-23-poe2-port-design.md` §4.3.

## Global Constraints

- PoE2 only; the game install is never touched. Inputs are PoB2 `Data/Bases/*.lua`, `Data/Uniques/*.lua`, and the six mod files.
- Deterministic output: every table key sorted before encoding, so `--check` compares bytes reliably.
- Manifest records the PoB2 version (if found), every source file SHA-256 and every output SHA-256/count.
- `Data/Uniques/Special/*.lua` are programmatic (they read `data.itemMods.Exclusive`, `data.gems`, `treeData`); they are **not** dumped and the manifest says so.
- No `AGENTS.md` edits.

## Verified facts

- `Data/Bases/*.lua` — 28 files, each `local itemBases = ...` then `itemBases["Name"] = { type, quality, socketLimit, tags, implicit, weapon, req, … }`.
- `Data/Uniques/*.lua` — 30 declarative files, each returns an array of item-text blocks (`return { [[…]], [[…]] }`); `Special/` has 3 programmatic files.
- `Data/ModItem.lua`, `ModRunes.lua`, `ModCharm.lua`, `ModFlask.lua`, `Essence.lua`, `LiquidEmotions.lua` return `{ [id] = { … , lines } }`; mod lines are the numeric array part.
- Anchors: base `Shortsword` (One Hand Sword, PhysicalMin 6), unique `The Anvil` in `amulet.lua`, mod `FlaskExtraCharges1` (group `FlaskIncreasedMaxCharges`, line `(23-30)% increased Charges`), essence `CurrencyLesserEssenceLife` (`Lesser Essence of the Body`).

## Review Focus

1. **Determinism.** `pairs()` order must not leak into the file; any unsorted map breaks `--check`.
2. **Mixed tables.** Mod entries have a numeric array part (lines) and named fields; splitting them wrongly drops the mod text.
3. **Text vs tables.** Uniques are raw item-text blocks, not parsed objects; keep them verbatim.
4. **Source completeness.** 28 base files and 30 unique files must all be read; a silent skip must be impossible (manifest lists each file).
5. **Numeric keys.** `tradeHashes` uses numeric keys; convert to strings explicitly for JSON.

---

### Task 1: Deterministic dumper

**Files:**
- Create: `scripts/dump-poe2-data.lua`
- Create: `scripts/generate-poe2-data.mjs`
- Test: `tests/poe2/data-json.mjs`

**Interfaces:**
- Lua CLI: `luajit scripts/dump-poe2-data.lua <bases|uniques|mods> <out.json> <pobRoot> <file...>`
  - `bases`: loads every file with an `itemBases` table, converts `tags` maps to sorted arrays, prints `bases=<n>`.
  - `uniques`: returns `{ "<file>.lua": ["<text>", …] }`, prints `uniques=<files>/<blocks>`.
  - `mods`: returns `{ "<File>": { "<id>": { lines: [...], …fields } } }`, prints `mods=<n>`.
- Generator: `node scripts/generate-poe2-data.mjs [--check]`, outputs `tools/data/bases_poe2.json`, `uniques_poe2.json`, `mods_poe2.json`, `poe2-data.manifest.json`.

- [ ] **Step 1: Write the failing test**

`tests/poe2/data-json.mjs`:
```js
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const bases = JSON.parse(readFileSync("tools/data/bases_poe2.json", "utf8"));
const shortsword = bases["Shortsword"];
assert.equal(shortsword.type, "One Hand Sword");
assert.equal(shortsword.weapon.PhysicalMin, 6);
assert.ok(shortsword.tags.includes("sword"));
assert.equal(bases["Golden Blade"].quality, 20);
assert.ok(bases["Golden Blade"].implicit.includes("Attributes"));

const uniques = JSON.parse(readFileSync("tools/data/uniques_poe2.json", "utf8"));
assert.ok(uniques["amulet.lua"].some((text) => text.startsWith("The Anvil\nBloodstone Amulet")));
assert.ok(Object.keys(uniques).length >= 30);

console.log("PASS data-json: bases and uniques");
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/data-json.mjs`
Expected: FAIL — files missing.

- [ ] **Step 3: Implement the dumper and the generator**

Lua: a recursive encoder with sorted keys, JSON string escaping, arrays detected by `#t > 0` with integer keys; bases loaded via `loadfile(file)(itemBases)`; uniques via `loadfile(file)()`; mods split into `lines` (numeric part) and named fields, `tradeHashes` keys stringified. Node: resolve the PoB2 root like `generate-gems05.mjs`, enumerate `Data/Bases/*.lua` and `Data/Uniques/*.lua` (skip `Special`), run the dumper, write the three files and the manifest.

- [ ] **Step 4: Generate and check**

Run: `node scripts/generate-poe2-data.mjs`
Expected: `poe2 data: wrote 3 files (bases=…, uniques=30 files/… blocks, mods=…)`.
Run: `node scripts/generate-poe2-data.mjs --check`
Expected: `poe2 data: up to date (3 files)`.
Run: `node tests/poe2/data-json.mjs`
Expected: `PASS data-json: bases and uniques`.

- [ ] **Step 5: Commit**

```bash
git add scripts/dump-poe2-data.lua scripts/generate-poe2-data.mjs tools/data/bases_poe2.json tools/data/uniques_poe2.json tools/data/poe2-data.manifest.json tests/poe2/data-json.mjs package.json
git commit -m "feat(poe2): dump item bases and uniques from PoB2"
```

---

### Task 2: Mods

**Files:**
- Modify: `scripts/dump-poe2-data.lua` (already includes the `mods` mode in Task 1)
- Modify: `tests/poe2/data-json.mjs`

**Interfaces:**
- `mods_poe2.json`: `{ "ModItem": { "<id>": { lines: [...], type, affix, level, group, statOrder, weightKey, weightVal, modTags, tradeHashes } }, … }`.

- [ ] **Step 1: Write the failing test**

Append:
```js
const mods = JSON.parse(readFileSync("tools/data/mods_poe2.json", "utf8"));
const flask = mods.ModCharm["FlaskExtraCharges1"];
assert.equal(flask.group, "FlaskIncreasedMaxCharges");
assert.equal(flask.level, 1);
assert.deepEqual(flask.lines, ["(23-30)% increased Charges"]);
assert.equal(mods.Essence["Metadata/Items/Currency/CurrencyLesserEssenceLife"].name, "Lesser Essence of the Body");
assert.ok(Object.keys(mods.ModItem).length > 1000);
assert.ok(Object.keys(mods.ModRunes).length > 100);

console.log("PASS data-json: mods");
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/data-json.mjs`
Expected: FAIL — `mods_poe2.json` missing.

- [ ] **Step 3: Implement the `mods` mode and regenerate**

Split each entry: numeric keys → `lines` (sorted by index), string keys → fields; `tradeHashes` → object keyed by `tostring(hash)`. Group by file basename.

- [ ] **Step 4: Run the generator and the test**

Run: `node scripts/generate-poe2-data.mjs --check` and `node tests/poe2/data-json.mjs`
Expected: `up to date` and three PASS lines.

- [ ] **Step 5: Commit**

```bash
git add tools/data/mods_poe2.json tools/data/poe2-data.manifest.json tests/poe2/data-json.mjs
git commit -m "feat(poe2): dump item mods from PoB2"
```

---

### Task 3: Gate, docs and report

**Files:**
- Modify: `package.json` (`test:poe2` adds `node tests/poe2/data-json.mjs` before parity; add `generate:poe2-data` scripts)
- Create: `tools/data/README-poe2.md`
- Create: `docs/superpowers/reports/2026-11-24-poe2-data-json-report.md`

- [ ] **Step 1: Add the gate and run it**

`test:poe2` runs the data test; `npm run test:poe2` expected `{"ok":91,"notSupported":13,"skipped":9}`.

- [ ] **Step 2: Document**

Counts, anchors, the deterministic encoder, the skipped `Special/` files and why, and the rule that the JSON is generated only from PoB2.

- [ ] **Step 3: Report and push**

Record the exact counts, sizes, hashes, anchors, and the PoB2 version. Commit and push.

## Acceptance

- [ ] `generate-poe2-data --check` → `up to date (3 files)`.
- [ ] `bases_poe2.json` has `Shortsword` (PhysicalMin 6) and `Golden Blade` (quality 20).
- [ ] `uniques_poe2.json` has ≥ 30 files and `The Anvil` in `amulet.lua`.
- [ ] `mods_poe2.json` has `ModCharm.FlaskExtraCharges1` with the right line and `Essence.CurrencyLesserEssenceLife`.
- [ ] Manifest lists every source file with SHA-256 and marks `Special/` skipped.
- [ ] `npm run test:poe2` is green.
