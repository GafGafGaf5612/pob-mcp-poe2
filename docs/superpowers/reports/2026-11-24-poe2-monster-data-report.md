# PoE2 monster data layer — report

**Date:** 2026-11-24  
**Branch:** `poe2-port-foundation`  
**Plan:** `docs/superpowers/plans/2026-11-24-poe2-monster-data.md`  
**Input:** `tools/data/poe2-client/json/*.json.gz` (client 0.5.5h, schema release 7)

## 1. What works

`tools/poe2/data/monsters.mjs` exposes the decoded client tables as typed
lookups; `node tests/poe2/monsters.mjs` prints four PASS lines:

```
PASS monsters: level tables
PASS monsters: varieties and resistance profiles
PASS monsters: world areas
PASS monsters: 100 levels match PoB2 monsterLifeTable/monsterDamageTable
```

## 2. Level tables

| Level | Life | Damage | Experience | Ailment threshold |
|---:|---:|---:|---:|---:|
| 1 | 15 | 9.16 | 17 | 15 |
| 100 | 56,106 | 584.05 | 0 | 123,287 |

The full 100-level column matches PoB2 `Data/Misc.lua` `monsterLifeTable` and
`monsterDamageTable` **value for value** (0 mismatches over 100 levels,
compared 2026-11-24). That is an independent confirmation of the `.datc64`
decode: the client table and PoB2's own table agree.

Map difficulty rows start at map level 66 (25 rows, 66–90); boss difficulty rows
start at 1 (90 rows, 1–90). Row 0 of each resolves through `Stats` to
`map_hidden_monster_life_+%_final`, `map_hidden_monster_damage_+%_final`; the
boss table adds `monster_dropped_item_quantity_+%`,
`monster_dropped_item_rarity_+%`, `ailment_threshold_pluspercent_final_for_map_boss`.

## 3. Varieties and joins

- `Metadata/Monsters/Monkeys/MonkeyJungle` → **Feral Primate**, life 65,
  damage 65, attack speed 1005, type `BloodMonkeyJungle`, resistance profile
  `None`.
- `Metadata/Monsters/BloodChieftain/MonkeyChiefJungle` → **Alpha Primate**,
  life/damage 175, type `BloodChieftainUpdatedRig`.
- `Metadata/Monsters/MudBurrower/BrambleBurrower` → **Bramble Burrower**, two
  profiles: `MinorFireVuln` (−30 fire) and `MinorColdResist` (+30 cold).

Profile indices are `foreignrow` row indices, so the module joins by `_index`,
not by id. All five tier arrays (`Fire1`–`Fire5`, etc.) are kept.

## 4. Areas

`WorldAreas` stores boss/monster lists as `MonsterVarieties` row indices.
`worldArea("Design").bossIndices` is `[2490]`; `areaMonsters("Design")` resolves
it to **The Bodach** (`Metadata/Monsters/RitualWendigo/RitualWendigoBoss`).
`PersonalHideout` → area level 0, not a map. 206 areas have a non-empty boss
list.

## 5. Limits

- **Resistance tier selection is not modelled.** The client stores five tier
  arrays (some with four values each) per element; which one applies at a given
  area level is outside this slice and is not guessed.
- Monster **life** here is the base table by level; area and map multipliers
  (`MonsterMapDifficulty`, boss difficulty, variety `LifeMultiplier`) are
  exposed separately and not combined.
- The module reads `tools/data/poe2-client/json` only; it does not read the game
  install and does not require PoB2 at runtime. The PoB2 cross-check in the test
  is skipped when the install is absent.

## 6. Gate

`npm run test:poe2` now runs `node tests/poe2/monsters.mjs` before parity.
Evidence: `builds/2026-11-23_poe2-port/logs/plan6-final.log`.

## 7. Review fixes

Independent review of `d3ab0b7..3177c9e` found two Important defects:

1. **The area arrays were the cache itself.** `worldArea()` returned
   `bossIndices`/`monsterIndices` by reference, so `push()` on one lookup
   changed every later lookup (verified: `Design` became `[2490, 5]` and a new
   `areaMonsters` returned an extra boss). They are now copies; the test mutates
   one and re-reads, which failed before the fix and passes after.
2. **The area test could not catch an off-by-one.** It only checked that the
   boss name was non-empty, and rows ±1 also have names. It now asserts the
   exact id and name: `Metadata/Monsters/RitualWendigo/RitualWendigoBoss`,
   `The Bodach`.

Deferred minors: `resolveAreaMonsters` joins by array position rather than the
`_index` map (no current difference); `monster()` is a redundant alias;
numeric-string levels throw a misleading "no row" error; nullable edges
(`MonsterType`, non-array resistance lists) are untested.

