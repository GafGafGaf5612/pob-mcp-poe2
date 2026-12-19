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
| `bases_poe2.json` | 29 files from `Modules/Data.lua` `itemTypes` | 1,842 bases | 602,648 |
| `uniques_poe2.json` | 31 declarative `Data/Uniques/*.lua` | 435 text blocks | 162,688 |
| `mods_poe2.json` | `ModItem`, `ModRunes`, `ModCharm`, `ModFlask`, `Essence`, `LiquidEmotions` | 3,595 mods | 1,409,775 |
| `poe2-data.manifest.json` | — | sources + outputs | — |

PoB2 version: `0.26.0` (`manifest.xml`). The manifest records the SHA-256 of
every source and output file, including the skipped `Special/` files.

## Shapes

- `bases_poe2.json`: `{ "<name>": { name, type, quality?, socketLimit?, tags: [..],
  implicit?, implicitModTypes?: [[..]], weapon?: { PhysicalMin, … }, req?: { … } } }`.
- `uniques_poe2.json`: `{ "<file>.lua": ["<item text block>", …] }` — verbatim
  blocks, not parsed items.
- `mods_poe2.json`: `{ "<File>": { "<id>": { lines: ["…"], type, affix, level,
  group, statOrder, weightKey, weightVal, modTags, tradeHashes } } }`.
  `ModRunes` is nested by item and slot:
  `ModRunes["Desert Rune"]["weapon"].lines`. Since 0.26.0 the bonded part is a
  separate `bonded` object (`{ "1": "…", statOrder: [...] }`) instead of extra
  `Bonded: …` entries inside `lines`.

`tradeHashes` keys are strings (the Lua source uses numeric keys).

## Source rules

- Base files are exactly the `itemTypes` list in `Modules/Data.lua` (29 in
  0.26.0). 0.26.0 added `traptool` (and `coin`) to that list, so `Clay Trap`
  and the other trap-tool bases are now dumped; the 0.25.0 phantom-base
  exclusion no longer applies.
- 0.24.0 base files wrap their body in `return function(itemBases) ... end`;
  older releases assigned through `local itemBases = ...`. `dump-poe2-data.lua`
  handles both, so the dump keeps working across releases.
- 0.25.0+ keys base entries by metadata id and carries the display name in
  `name` (e.g. `Metadata/Items/Amulets/FourAmulet1` → `Crimson Amulet`). The
  dump normalizes keys back to the display name, sorted by metadata id so a
  duplicate name resolves deterministically (last definition wins, Lua/PoB2
  semantics).
- `Data/Uniques/*.lua` are 31 declarative files; 11 of them are empty
  (e.g. `sword.lua`, `traptool.lua`). 435 text blocks in total.
- `Data/Uniques/Special/*.lua` (3 files: `Generated.lua`, `New.lua`,
  `race.lua`) are programmatic: they read `data.itemMods`, `data.gems` and
  `treeData`. They are not dumped; the manifest records their source hashes
  under `skipped`.

## Derived tables

| File | Source | Count | Bytes |
|---|---|---|---:|
| `tree05.json` | `TreeData/0_5/tree.lua` via `src/data/tree05.generated.ts` | 4,914 nodes, 18 sockets | 2,521,389 |
| `tree10.json` | `TreeData/1_0/tree.lua` via `src/data/tree10.generated.ts` | 5,422 nodes, 66 sockets | 2,606,481 |
| `gems_poe2.json` | `Data/Gems.lua` via `src/data/gems05.generated.ts` | 1,243 gems | 448,014 |
| `monster_dmg_poe2.json` | `Data/Misc.lua` | 100 levels (damage + life) | 2,143 |
| `poe2-derived.manifest.json` | — | sources + outputs | — |

```bash
node scripts/generate-poe2-derived.mjs
node scripts/generate-poe2-derived.mjs --check
```

The 0.5 tree has **18** jewel sockets and the 1.0 tree **66**; `Data/Gems.lua`
in 0.26.0 expands to 1,243 merged gem entries (up from 970 in 0.25.0).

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

- `bases["Shortsword"]`: One Hand Sword, `weapon.PhysicalMin` 6, implicit
  `Grants Skill: Parry`.
- `bases["Abyssal Cuirass"]`: Body Armour, quality 20, armour 570 (0.26.0
  dropped the old duplicate's `Regenerate` implicit).
- `bases["Clay Trap"]`: Trap, implicit `Grants Skill: Shrapnel Trap`.
- `uniques["amulet.lua"]` starts with `The Anvil\nBloodstone Amulet`.
- `mods.ModCharm["FlaskExtraCharges1"]`: group `FlaskIncreasedMaxCharges`,
  line `(23-30)% increased maximum Charges`.
- `mods.ModRunes["Desert Rune"]["weapon"].lines`: `Adds 7 to 11 Fire Damage`;
  `.bonded["1"]`: `30% increased Ignite Magnitude`.
- `mods.Essence["Metadata/Items/Currency/CurrencyLesserEssenceLife"].name`:
  `Lesser Essence of the Body`.

Verified by `node tests/poe2/data-json.mjs`.
