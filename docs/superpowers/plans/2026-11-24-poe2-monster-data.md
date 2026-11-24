# PoE2 monster data API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A read-only access layer over the decoded client tables: monster stats by level, monster varieties joined to their types and resistance profiles, world areas with their bosses/monsters, and map difficulty rows — with no tier or scaling assumptions.

**Architecture:** One ESM module (`tools/poe2/data/monsters.mjs`) loads the committed `.json.gz` tables through `loadTable()`, builds index maps once, and exposes typed lookups. Joins follow the schema's `references` (variety → MonsterTypes → MonsterResistances, area → MonsterVarieties). Unknown ids throw. A separate test file checks the anchors and the PoB2 cross-check.

**Tech Stack:** Node 22 ESM, existing `tools/poe2/client/decoded.mjs`, `node:assert/strict`.

**Spec:** `docs/superpowers/specs/2026-11-23-poe2-port-design.md` (§4.3 data). Tables come from `docs/superpowers/plans/2026-11-24-poe2-datc64-json.md`.

## Global Constraints

- PoE2 only; the game install is never read or written by this module (it reads `tools/data/poe2-client/json`).
- Row/foreign indices in the JSON are raw client indices; join them here, do not renumber.
- No assumptions about which resistance tier or array element applies at a given area level: return the raw profile arrays.
- Unknown ids/levels throw `Error` with the requested key; never return `undefined`.
- No `AGENTS.md` edits.

## Verified facts

- `DefaultMonsterStats` (100 rows, levels 1–100) matches PoB2 `Data/Misc.lua` `monsterLifeTable` and `monsterDamageTable` for **all 100 levels** (0 mismatches, compared 2026-11-24). Level 1: life 15, damage 9.16, experience 17, ailment threshold 15, poise threshold 30. Level 100: life 56,106, damage 584.05, ailment threshold 123,287.
- `MonsterVarieties["Metadata/Monsters/Monkeys/MonkeyJungle"]` → `Feral Primate`, life 65, damage 65, attack speed 1005; type index 1 → `BloodMonkeyJungle`.
- `MonsterVarieties["Metadata/Monsters/BloodChieftain/MonkeyChiefJungle"]` → `Alpha Primate`, life 175, damage 175; type `BloodChieftainUpdatedRig`.
- `MonsterResistances` rows are named profiles (`None`, `MinorColdResist`, `MajorAllElementalResists`, `MinionFire`, …). Each element has five arrays (`Fire1`–`Fire5`); most are `[value]`, some are four values. `MonsterTypes.MonsterResistances` is an array of profile indices (e.g. `EliteZombie → [1,5]`).
- `WorldAreas["PersonalHideout"]` → area level 0, not a map. 206 areas have non-empty `Bosses_MonsterVarietiesKeys`; `Design` has boss `2490`.
- `MonsterMapDifficulty` 25 rows (levels 66–90); `MonsterMapBossDifficulty` 90 rows (levels 1–90). Row 0 stats resolve to `map_hidden_monster_life_+%_final` / `map_hidden_monster_damage_+%_final`.

## Review Focus

1. **Join direction.** `MonsterVarieties.MonsterType` and `WorldAreas.Bosses_*` are indices into other tables; using them as ids silently returns the wrong monster.
2. **Off-by-one on level tables.** `DefaultMonsterStats` row `_index` 0 is level 1; `MonsterMapBossDifficulty` row 0 is map level 1.
3. **Resistance profiles.** Returning a single number for a profile hides five tiers and multi-value arrays; the API must keep the raw arrays.
4. **Missing keys.** A typo in a monster or area id must throw with the key, not return `undefined` and poison a simulation.
5. **Caching.** Index maps must be built once per process, not per call, but must not be mutated by callers.

---

### Task 1: Loader and level tables

**Files:**
- Create: `tools/poe2/data/monsters.mjs`
- Test: `tests/poe2/monsters.mjs`

**Interfaces:**
- Produces:
  - `defaultMonsterStats(level: number) -> { level, damage, evasion, accuracy, life, experience, allyLife, armour, difficulty, minionDamage, evasiveEvasion, ailmentThreshold, poiseThreshold, altLife2, leechResistance, moreElementalDamage, moreChaosDamage, rareUniqueLeechResistance, uniqueMonsterDamageTakenFromMinions, moreDamageAgainstNonUnique }`
  - `mapDifficulty(mapLevel: number) -> { mapLevel, stats: Array<{ stat: string, value: number, index: number|null }> }`
  - `bossDifficulty(mapLevel: number) ->` the same shape from `MonsterMapBossDifficulty`
  - internal `tables()` — lazy, cached `Map`s over `loadTable()`.

- [ ] **Step 1: Write the failing test**

`tests/poe2/monsters.mjs`:
```js
import assert from "node:assert/strict";
import { defaultMonsterStats, mapDifficulty, bossDifficulty } from "../../tools/poe2/data/monsters.mjs";

const l1 = defaultMonsterStats(1);
assert.equal(l1.level, 1);
assert.equal(l1.life, 15);
assert.equal(l1.experience, 17);
assert.equal(l1.ailmentThreshold, 15);
assert.equal(l1.poiseThreshold, 30);
assert.equal(Math.round(l1.damage * 100) / 100, 9.16);

const l100 = defaultMonsterStats(100);
assert.equal(l100.life, 56106);
assert.equal(Math.round(l100.damage * 100) / 100, 584.05);
assert.equal(l100.ailmentThreshold, 123287);

assert.throws(() => defaultMonsterStats(0), /level 0/);
assert.throws(() => defaultMonsterStats(101), /level 101/);

const mmd = mapDifficulty(66);
assert.equal(mmd.mapLevel, 66);
assert.deepEqual(mmd.stats.map((s) => s.stat), ["map_hidden_monster_life_+%_final", "map_hidden_monster_damage_+%_final"]);
assert.throws(() => mapDifficulty(65), /66/);

const boss = bossDifficulty(1);
assert.equal(boss.mapLevel, 1);
assert.deepEqual(boss.stats.map((s) => s.stat), [
  "map_hidden_monster_life_+%_final",
  "map_hidden_monster_damage_+%_final",
  "monster_dropped_item_quantity_+%",
  "monster_dropped_item_rarity_+%",
  "ailment_threshold_pluspercent_final_for_map_boss",
]);
console.log("PASS monsters: level tables");
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/monsters.mjs`
Expected: FAIL — cannot find `tools/poe2/data/monsters.mjs`.

- [ ] **Step 3: Implement the loader and the three functions**

Build lazy caches: `DefaultMonsterStats` by `Number(DisplayLevel)`, `MonsterMapDifficulty`/`MonsterMapBossDifficulty` by `MapLevel`, `Stats` by `_index` for stat-id resolution. The stat columns are `StatsKey1..5` (`foreignrow`, raw index or `null`) with `Stat1Value..5`; a `null` key is skipped. Throw with the requested level when absent.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node tests/poe2/monsters.mjs`
Expected: `PASS monsters: level tables`.

- [ ] **Step 5: Commit**

```bash
git add tools/poe2/data/monsters.mjs tests/poe2/monsters.mjs
git commit -m "feat(poe2): expose monster level and map difficulty tables"
```

---

### Task 2: Monster varieties, types and resistance profiles

**Files:**
- Modify: `tools/poe2/data/monsters.mjs`
- Modify: `tests/poe2/monsters.mjs`

**Interfaces:**
- Produces:
  - `monsterVariety(id: string) -> { id, name, monsterType: { id, isSummoned, armour, evasion, energyShieldFromLife, damageSpread, resistanceProfiles: Array<{ id, fire: number[][], cold: number[][], lightning: number[][], chaos: number[][] }> }, movementSpeed, objectSize, minimumAttackDistance, maximumAttackDistance, modelSizeMultiplier, experienceMultiplier, minAgroRange, maxAgroRange, bloodType, monsterCategory, monsterArmour, poiseThreshold, attackCrit, damageMultiplier, lifeMultiplier, attackSpeed }`
  - `monster(id) ->` the same object with `resistanceProfiles` resolved (alias kept for call sites).
- Resistance profiles keep `Fire1..Fire5` etc. as five arrays: `fire: [[...], ...]` in tier order 1..5.

- [ ] **Step 1: Write the failing test**

Append to `tests/poe2/monsters.mjs`:
```js
import { monsterVariety, monster } from "../../tools/poe2/data/monsters.mjs";

const monkey = monsterVariety("Metadata/Monsters/Monkeys/MonkeyJungle");
assert.equal(monkey.name, "Feral Primate");
assert.equal(monkey.lifeMultiplier, 65);
assert.equal(monkey.damageMultiplier, 65);
assert.equal(monkey.attackSpeed, 1005);
assert.equal(monkey.monsterType.id, "BloodMonkeyJungle");
assert.equal(monkey.monsterType.resistanceProfiles[0].id, "None");

const chief = monster("Metadata/Monsters/BloodChieftain/MonkeyChiefJungle");
assert.equal(chief.name, "Alpha Primate");
assert.equal(chief.lifeMultiplier, 175);
assert.equal(chief.monsterType.id, "BloodChieftainUpdatedRig");

const zombie = monsterVariety("Metadata/Monsters/Zombies/Zombie");
assert.ok(zombie, "zombie variety missing");
assert.ok(zombie.monsterType.resistanceProfiles.length >= 1);
assert.equal(zombie.monsterType.resistanceProfiles[0].fire.length, 5);

assert.throws(() => monsterVariety("No/Such/Monster"), /No\/Such\/Monster/);
console.log("PASS monsters: varieties and resistance profiles");
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/monsters.mjs`
Expected: FAIL — `monsterVariety` is not exported.

- [ ] **Step 3: Implement the joins**

Cache `MonsterVarieties` by `Id`, `MonsterTypes` by `Id`, `MonsterResistances` by `Id`. `resistanceProfiles` maps `MonsterTypes.MonsterResistances` (indices) through the resistance table; `fire: [Fire1..Fire5]`, and the same for cold/lightning/chaos. If a profile index is out of range, throw with the variety id and index. If `MonsterType` is `null`, set `monsterType` to `null` (do not invent one).

- [ ] **Step 4: Run the test to verify it passes**

Run: `node tests/poe2/monsters.mjs`
Expected: `PASS monsters: varieties and resistance profiles`.

- [ ] **Step 5: Commit**

```bash
git add tools/poe2/data/monsters.mjs tests/poe2/monsters.mjs
git commit -m "feat(poe2): join monster varieties to types and resistances"
```

---

### Task 3: World areas and their monsters

**Files:**
- Modify: `tools/poe2/data/monsters.mjs`
- Modify: `tests/poe2/monsters.mjs`

**Interfaces:**
- Produces:
  - `worldArea(id: string) -> { id, name, act, areaLevel, isTown, hasWaypoint, isMapArea, isUniqueMapArea, maxLevel, bossIndices: number[], monsterIndices: number[] }`
  - `areaMonsters(id: string) -> { area, bosses: Array<{ id, name }>, monsters: Array<{ id, name }> }`

- [ ] **Step 1: Write the failing test**

Append to `tests/poe2/monsters.mjs`:
```js
import { worldArea, areaMonsters } from "../../tools/poe2/data/monsters.mjs";

const hideout = worldArea("PersonalHideout");
assert.equal(hideout.name, "Your Hideout");
assert.equal(hideout.areaLevel, 0);
assert.equal(hideout.isMapArea, false);

const design = worldArea("Design");
assert.equal(design.areaLevel, 1);
assert.deepEqual(design.bossIndices, [2490]);

const area = areaMonsters("Design");
assert.equal(area.bosses.length, 1);
assert.ok(area.bosses[0].name, "boss name is empty");

assert.throws(() => worldArea("NoSuchArea"), /NoSuchArea/);
console.log("PASS monsters: world areas");
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/monsters.mjs`
Expected: FAIL — `worldArea` is not exported.

- [ ] **Step 3: Implement the area lookups**

Cache `WorldAreas` by `Id`. `bossIds`/`monsterIds` are the raw `Bosses_MonsterVarietiesKeys` / `Monsters_MonsterVarietiesKeys` arrays (indices). `areaMonsters` resolves them through the variety cache; a `null` index is skipped; an out-of-range index throws with the area id.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node tests/poe2/monsters.mjs`
Expected: `PASS monsters: world areas`.

- [ ] **Step 5: Commit**

```bash
git add tools/poe2/data/monsters.mjs tests/poe2/monsters.mjs
git commit -m "feat(poe2): expose world areas and their monster lists"
```

---

### Task 4: PoB2 cross-check, gate and docs

**Files:**
- Modify: `tests/poe2/monsters.mjs`
- Modify: `package.json` (`test:poe2` adds `node tests/poe2/monsters.mjs` before parity)
- Create: `tools/poe2/data/README.md`
- Create: `docs/superpowers/reports/2026-11-24-poe2-monster-data-report.md`

- [ ] **Step 1: Cross-check all 100 levels against PoB2**

Append to `tests/poe2/monsters.mjs`:
```js
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.env.POB2_ROOT || join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
if (existsSync(join(root, "Data", "Misc.lua"))) {
  const lua = readFileSync(join(root, "Data", "Misc.lua"), "utf8");
  const numbers = (name) => {
    const body = lua.match(new RegExp(`${name}\\s*=\\s*\\{([^}]*)\\}`))?.[1] ?? "";
    return body.split(",").map((value) => Number(value.trim())).filter(Number.isFinite);
  };
  const life = numbers("monsterLifeTable");
  const damage = numbers("monsterDamageTable");
  for (let level = 1; level <= 100; level++) {
    const row = defaultMonsterStats(level);
    assert.equal(row.life, life[level - 1], `life level ${level}`);
    assert.ok(Math.abs(row.damage - damage[level - 1]) < 0.01, `damage level ${level}`);
  }
  console.log("PASS monsters: 100 levels match PoB2 monsterLifeTable/monsterDamageTable");
} else {
  console.log("SKIP monsters: PoB2 install not found, cross-check skipped");
}
```

- [ ] **Step 2: Run the test**

Run: `node tests/poe2/monsters.mjs`
Expected: all PASS lines, including `PASS monsters: 100 levels match …`.

- [ ] **Step 3: Add the gate**

`test:poe2` becomes `… && node tests/poe2/monsters.mjs && node tests/poe2/parity.mjs`. Run `npm run test:poe2`; expected `{"ok":91,"notSupported":13,"skipped":9}` and no failure.

- [ ] **Step 4: Document the API and the limits**

README: functions, join direction, raw resistance arrays, that the module reads only `tools/data`, and that area/level scaling rules are **not** modelled here.

- [ ] **Step 5: Report the exact numbers**

Record the level-1/100 anchors, the 100/100 PoB2 match, the two monkey varieties, `Design → boss 2490`, and the fact that resistance tier selection is deliberately out of scope.

- [ ] **Step 6: Commit and push**

```bash
git add tools/poe2/data/README.md tests/poe2/monsters.mjs package.json docs/superpowers/reports/2026-11-24-poe2-monster-data-report.md
git commit -m "docs(poe2): document the monster data layer"
git push origin poe2-port-foundation
```

## Acceptance

- [ ] `node tests/poe2/monsters.mjs` → 4 PASS lines (or 3 PASS + 1 SKIP without PoB2).
- [ ] `defaultMonsterStats(1).life === 15`, `defaultMonsterStats(100).life === 56106`.
- [ ] All 100 levels match PoB2 `monsterLifeTable`/`monsterDamageTable`.
- [ ] `monsterVariety("…/MonkeyJungle").name === "Feral Primate"`, life/damage 65.
- [ ] `worldArea("Design").bossIndices` is `[2490]`; `areaMonsters("Design").bosses[0]` is exactly `The Bodach` (`Metadata/Monsters/RitualWendigo/RitualWendigoBoss`).
- [ ] Unknown ids/levels throw with the requested key.
- [ ] `npm run test:poe2` is green.

