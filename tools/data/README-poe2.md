# PoE2 data JSON (`bases_poe2`, `uniques_poe2`, `mods_poe2`)

Generated from the installed PoB2 by `scripts/generate-poe2-data.mjs`. No
hand-written lists: every base, unique block and mod comes from PoB2's own
`Data/` files.

```bash
node scripts/generate-poe2-data.mjs          # write
node scripts/generate-poe2-data.mjs --check  # re-dump and compare bytes/hashes
```

Requires `npm run build` once (the generator resolves the configured PoB2
install through `build/utils/pobLayout.js`).

## Files

| File | Source | Count | Bytes |
|---|---|---|---:|
| `bases_poe2.json` | 27 files from `Modules/Data.lua` `itemTypes` | 1,755 bases | 506,900 |
| `uniques_poe2.json` | 30 declarative `Data/Uniques/*.lua` | 435 text blocks | 160,306 |
| `mods_poe2.json` | `ModItem`, `ModRunes`, `ModCharm`, `ModFlask`, `Essence`, `LiquidEmotions` | 3,357 mods | 1,234,966 |
| `poe2-data.manifest.json` | — | sources + outputs | — |

PoB2 version: `0.23.1` (`manifest.xml`). The manifest records the SHA-256 of
every source and output file, including the skipped `Special/` files.

## Shapes

- `bases_poe2.json`: `{ "<name>": { type, quality?, socketLimit?, tags: [..],
  implicit?, implicitModTypes?: [[..]], weapon?: { PhysicalMin, … }, req?: { … } } }`.
- `uniques_poe2.json`: `{ "<file>.lua": ["<item text block>", …] }` — verbatim
  blocks, not parsed items.
- `mods_poe2.json`: `{ "<File>": { "<id>": { lines: ["…"], type, affix, level,
  group, statOrder, weightKey, weightVal, modTags, tradeHashes } } }`.
  `ModRunes` is nested by item and slot:
  `ModRunes["Desert Rune"]["weapon"].lines`.

`tradeHashes` keys are strings (the Lua source uses numeric keys).

## Source rules

- Base files are exactly the `itemTypes` list in `Modules/Data.lua` (27).
  `Data/Bases/traptool.lua` is **not** loaded by PoB2 and is excluded (13 phantom
  bases would otherwise appear).
- 31 base names are defined more than once across the files (e.g. `Golden
  Blade` in `sword.lua` twice). The JSON keeps the **last** definition, which is
  Lua/PoB2 semantics; 65 earlier definitions are dropped.
- `Data/Uniques/*.lua` are 30 declarative files; 10 of them are empty
  (`sword.lua` has no uniques). 435 text blocks in total.
- `Data/Uniques/Special/*.lua` (3 files, 8 generated blocks such as Against the
  Darkness, From Nothing, Prism of Belief, Megalomaniac, Flesh Crucible) are
  programmatic: they read `data.itemMods.Exclusive`, `data.gems` and
  `treeData`. They are not dumped; the manifest records their source hashes.

## Derived tables

| File | Source | Count | Bytes |
|---|---|---|---:|
| `tree05.json` | `TreeData/0_5/tree.lua` via `src/data/tree05.generated.ts` | 4,912 nodes, 18 sockets | 2,139,932 |
| `gems_poe2.json` | `Data/Gems.lua` via `src/data/gems05.generated.ts` | 966 gems | 342,242 |
| `monster_dmg_poe2.json` | `Data/Misc.lua` | 100 levels (damage + life) | 2,143 |
| `poe2-derived.manifest.json` | — | sources + outputs | — |

```bash
node scripts/generate-poe2-derived.mjs
node scripts/generate-poe2-derived.mjs --check
```

The 0.5 tree has **18** jewel sockets and **966** unique gem keys; the design
doc's "31 sockets / 967 gems" is stale. `Data/Gems.lua` has 967 literal entries
because `SkillGemSkeletalSniper` is defined twice; the JSON keys merge them.

## Rates

```bash
node scripts/generate-poe2-rates.mjs
```

Writes a dated `rates_poe2.json` in **chaos units** (`chaos: 1`) from the PoE2
poe.ninja feed. The feed quotes everything in divine; the generator converts
`chaosPerUnit(x) = unitsPerPrimary(chaos) / unitsPerPrimary(x)`. League comes
from `POE2_LEAGUE` (default `Forbidden Rites`). This file is a live snapshot and
is **not** part of `--check` or the offline gate.

## Campaign route

`campaign_route_poe2.json` is **not generated**: PoB2 has no campaign route
data, and inventing one would violate the no-assumptions rule. The PoE1 route
file stays PoE1-only.

## Determinism and check

`scripts/dump-poe2-data.lua` sorts every object key and marks arrays explicitly,
so an empty `req` stays `{}` and empty `lines` stays `[]`. Two runs produce
identical bytes. `--check` compares the decompressed text (CRLF-tolerant, so a
Windows checkout passes) and the manifest hashes of sources, outputs, PoB2
version and `Special/`.

## Anchors

- `bases["Shortsword"]`: One Hand Sword, `weapon.PhysicalMin` 6.
- `bases["Abyssal Cuirass"]`: Body Armour, implicit `Regenerate (1.5-2.5)%…`.
- `bases["Clay Trap"]` is absent (TrapTool).
- `uniques["amulet.lua"]` starts with `The Anvil\nBloodstone Amulet`.
- `mods.ModCharm["FlaskExtraCharges1"]`: group `FlaskIncreasedMaxCharges`,
  line `(23-30)% increased Charges`.
- `mods.ModRunes["Desert Rune"]["weapon"].lines`: `Adds 7 to 11 Fire Damage`,
  `Bonded: 30% increased Ignite Magnitude`.
- `mods.Essence["Metadata/Items/Currency/CurrencyLesserEssenceLife"].name`:
  `Lesser Essence of the Body`.

Verified by `node tests/poe2/data-json.mjs`.
