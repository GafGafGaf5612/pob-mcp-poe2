# PoE2 derived data JSON (rest of §4.3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish spec §4.3 data: `tree05.json`, `gems_poe2.json`, `monster_dmg_poe2.json`, `rates_poe2.json`, and record why `campaign_route_poe2.json` cannot be generated from PoB2.

**Architecture:** `scripts/generate-poe2-derived.mjs` writes the tree, gems and monster tables from the committed generated TS snapshots plus PoB2 `Data/Misc.lua`, with a manifest of source/output hashes and `--check`. `scripts/generate-poe2-rates.mjs` fetches the PoE2 poe.ninja economy feed and writes a dated chaos-based rates file.

**Tech Stack:** Node 22 ESM, existing `build/data/tree05.generated.js`, `build/data/gems05.generated.js`, `build/services/poeNinjaClient.js`, `node:crypto`.

**Spec:** `docs/superpowers/specs/2026-11-23-poe2-port-design.md` §4.3.

## Global Constraints

- PoE2 only; no game install writes. Derived JSON lives in `tools/data/`.
- Deterministic files (`tree05`, `gems_poe2`, `monster_dmg_poe2`) are byte-checked; `rates_poe2.json` is a dated live snapshot and is not byte-checked.
- Actual counts replace the spec's stale numbers: the 0.5 tree has **18** jewel sockets (not 31), gems **966** (not 967).
- `campaign_route_poe2.json` is not generated: PoB2 has no campaign route. The report says so.
- No `AGENTS.md` edits.

## Verified facts

- `TREE05` (4912 nodes, 8 classes, 18 jewel sockets) and `GEMS05` (966 gems) are committed generated snapshots.
- PoB2 `Data/Misc.lua` `monsterLifeTable` / `monsterDamageTable` have 101 values; levels 1–100 match the client `DefaultMonsterStats` exactly.
- PoE2 poe.ninja feed: `https://poe.ninja/poe2/api/economy/exchange/current/overview?league=…&type=Currency`; primary `divine`, secondary `chaos`; `unitsPerPrimary(x)` = units of X per 1 divine.
- Chaos-based rates: `chaosPerUnit(x) = unitsPerPrimary(chaos) / unitsPerPrimary(x)`; `chaos === 1`.

## Review Focus

1. **Determinism.** The three derived files must not depend on `pairs()`/network order.
2. **Level indexing.** Monster arrays are 1-based by level; row 0 = level 1.
3. **Rates direction.** Units per primary vs chaos per unit; mixing them inverts prices.
4. **Source truth.** Tree/gems come from the committed snapshots; monster/rates from their own sources; no duplicated hand lists.
5. **Stale spec counts.** The report must state 18 sockets / 966 gems and not repeat 31/967.

---

### Task 1: Tree, gems, monster tables

**Files:**
- Create: `scripts/generate-poe2-derived.mjs`
- Test: `tests/poe2/data-json.mjs`

**Interfaces:**
- Writes `tools/data/tree05.json`, `tools/data/gems_poe2.json`, `tools/data/monster_dmg_poe2.json`, `tools/data/poe2-derived.manifest.json`.
- `--check` re-writes to a temp dir and compares bytes (CRLF-tolerant) plus source hashes.

- [ ] **Step 1: Write the failing test**

Append to `tests/poe2/data-json.mjs`:
```js
const tree = JSON.parse(readFileSync("tools/data/tree05.json", "utf8"));
assert.equal(tree._meta.nodeCount, 4912);
assert.equal(tree.sockets.length, 18);
assert.equal(tree.nodes["64601"].name, "Hollow Palm Technique");

const gems = JSON.parse(readFileSync("tools/data/gems_poe2.json", "utf8"));
assert.equal(gems._meta.count, 966);
assert.equal(Object.values(gems.gems).find((gem) => gem.name === "Lightning Arrow").tier, 1);

const monster = JSON.parse(readFileSync("tools/data/monster_dmg_poe2.json", "utf8"));
assert.equal(monster.damage.length, 100);
assert.equal(monster.life[0], 15);
assert.equal(monster.life[99], 56106);
assert.ok(Math.abs(monster.damage[0] - 9.16) < 0.01);

console.log("PASS data-json: derived tables");
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/data-json.mjs`
Expected: FAIL — `tools/data/tree05.json` missing.

- [ ] **Step 3: Implement the generator**

Import `TREE05`/`GEMS05` from `../build/data/*.generated.js`; read `Data/Misc.lua` from the configured PoB2; write compact JSON + a trailing newline; manifest records the SHA-256 of `src/data/tree05.generated.ts`, `src/data/gems05.generated.ts`, `TreeData/0_5/tree.lua`, `Data/Gems.lua`, `Data/Misc.lua`, and of each output. `--check` normalizes CRLF and verifies the sources.

- [ ] **Step 4: Generate and check**

Run: `node scripts/generate-poe2-derived.mjs`
Expected: `poe2 derived: wrote 3 files (tree=4912/18 sockets, gems=966, monster=100 levels)`.
Run: `node scripts/generate-poe2-derived.mjs --check`
Expected: `poe2 derived: up to date (3 files)`.

- [ ] **Step 5: Commit**

```bash
git add scripts/generate-poe2-derived.mjs tools/data/tree05.json tools/data/gems_poe2.json tools/data/monster_dmg_poe2.json tools/data/poe2-derived.manifest.json tests/poe2/data-json.mjs package.json
git commit -m "feat(poe2): derive tree, gems and monster tables as json"
```

---

### Task 2: Rates

**Files:**
- Create: `scripts/generate-poe2-rates.mjs`
- Modify: `tests/poe2/data-json.mjs`
- Modify: `package.json`

**Interfaces:**
- Writes `tools/data/rates_poe2.json`: `{ _meta: { league, generatedAt, source, primary, secondary }, chaos: 1, divine: N, … }` in chaos units.
- League from `POE2_LEAGUE` or `Forbidden Rites`.

- [ ] **Step 1: Write the failing test**

Append:
```js
const rates = JSON.parse(readFileSync("tools/data/rates_poe2.json", "utf8"));
assert.equal(rates.chaos, 1);
assert.ok(rates.divine > 0);
assert.equal(rates._meta.primary, "divine");
assert.equal(rates._meta.secondary, "chaos");
console.log("PASS data-json: rates");
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/data-json.mjs`
Expected: FAIL — `rates_poe2.json` missing.

- [ ] **Step 3: Implement the rates generator**

Use `PoeNinjaClient.getExchangeMap(league)`; for each entry with a finite positive value compute `chaosPerUnit = unitsPerPrimary("chaos") / unitsPerPrimary(id)`; write sorted keys, `chaos: 1`, `_meta` with the source URL and timestamp. A feed error exits non-zero with the message.

- [ ] **Step 4: Generate and run the test**

Run: `node scripts/generate-poe2-rates.mjs`
Expected: `poe2 rates: wrote rates_poe2.json (league …, 1 divine = N chaos)`.
Run: `node tests/poe2/data-json.mjs`
Expected: five PASS lines.

- [ ] **Step 5: Commit**

```bash
git add scripts/generate-poe2-rates.mjs tools/data/rates_poe2.json tests/poe2/data-json.mjs package.json
git commit -m "feat(poe2): snapshot poe.ninja rates"
```

---

### Task 3: Gate, docs and report

**Files:**
- Modify: `package.json` (`test:poe2` adds `node scripts/generate-poe2-derived.mjs --check`; scripts `generate:poe2-derived`, `generate:poe2-rates`)
- Modify: `tools/data/README-poe2.md`
- Modify: `docs/superpowers/reports/2026-11-24-poe2-data-json-report.md`

- [ ] **Step 1: Add the gate and run it**

`test:poe2` includes `generate-poe2-derived.mjs --check`; `npm run test:poe2` expected `{"ok":91,"notSupported":13,"skipped":9}`.

- [ ] **Step 2: Document the four files and the campaign-route gap**

README: shapes, counts (18 sockets, 966 gems), rates direction, and "no campaign route in PoB2".

- [ ] **Step 3: Report and push**

Record counts, sizes, hashes, the chaos conversion formula, and the stale spec numbers. Commit and push.

## Acceptance

- [ ] `generate-poe2-derived --check` and the data test pass.
- [ ] `tree05.json` has 4912 nodes and 18 sockets; `gems_poe2.json` 966 gems; monster arrays 100 levels.
- [ ] `rates_poe2.json` has `chaos: 1`, `divine > 0`, `_meta` with league/primary/secondary.
- [ ] README/report state why `campaign_route_poe2.json` is absent.
- [ ] `npm run test:poe2` is green.
