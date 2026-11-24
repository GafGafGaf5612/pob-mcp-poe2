# `tools/poe2/data` — monster data

Read-only access to the decoded client tables in
`tools/data/poe2-client/json/` (see `tools/poe2/client/README.md`). Nothing here
touches the game install.

```js
import {
  defaultMonsterStats, mapDifficulty, bossDifficulty,
  monsterVariety, monster, worldArea, areaMonsters,
} from "./tools/poe2/data/monsters.mjs";

defaultMonsterStats(100).life;            // 56106
monsterVariety("Metadata/Monsters/Monkeys/MonkeyJungle").name; // "Feral Primate"
worldArea("Design").bossIndices;          // [2490]
areaMonsters("Design").bosses[0].name;    // "The Bodach"
```

## Functions

| Function | Returns |
|---|---|
| `defaultMonsterStats(level)` | level 1–100: `life`, `damage`, `experience`, `ailmentThreshold`, `poiseThreshold`, `armour`, `evasion`, `accuracy`, `allyLife`, `minionDamage`, … |
| `mapDifficulty(mapLevel)` | map levels 66–90: `{ mapLevel, stats: [{ stat, value, index }] }` |
| `bossDifficulty(mapLevel)` | map levels 1–90, five boss stats |
| `monsterVariety(id)` | `{ id, name, lifeMultiplier, damageMultiplier, attackSpeed, monsterType, … }` |
| `monster(id)` | alias of `monsterVariety` |
| `worldArea(id)` | `{ id, name, act, areaLevel, isTown, isMapArea, maxLevel, bossIndices, monsterIndices }` |
| `areaMonsters(id)` | `{ area, bosses: [{ id, name }], monsters: [...] }` |

Unknown ids and levels throw an `Error` naming the table and the requested key.

## Joins

The JSON keeps raw client indices for `foreignrow` columns. The module joins:

- `MonsterVarieties.MonsterType` → `MonsterTypes` row index;
- `MonsterTypes.MonsterResistances` → `MonsterResistances` row indices;
- `WorldAreas.Bosses_MonsterVarietiesKeys` / `Monsters_…` → `MonsterVarieties`
  row indices.

`bossIndices`/`monsterIndices` are the raw row indices (resolved by `areaMonsters`), not monster ids. They are returned as copies: mutating one does not affect later lookups.

## Resistance profiles

Each profile keeps five tier arrays per element:

```js
monsterVariety("Metadata/Monsters/MudBurrower/BrambleBurrower")
  .monsterType.resistanceProfiles;
// [
//   { id: "MinorFireVuln",   fire: [[-30], …5 tiers], cold: [[0], …], … },
//   { id: "MinorColdResist", fire: [[0], …], cold: [[30], …], … },
// ]
```

**Which tier or array element applies at a given area level is not modelled
here.** The client stores the full ladder; a simulation must derive the index
and say so.

## Verification

`node tests/poe2/monsters.mjs` checks the level-1/100 anchors, the monkey and
burrower joins, `Design → The Bodach` (exact id and name), and — when PoB2 is
installed — all 100 levels against `Data/Misc.lua`
`monsterLifeTable`/`monsterDamageTable`. The client tables and PoB2 agree on all
100 levels (0 mismatches).

