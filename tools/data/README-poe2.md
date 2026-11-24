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
| `bases_poe2.json` | `Data/Bases/*.lua` (28 files) | 1,768 bases | 508,460 |
| `uniques_poe2.json` | `Data/Uniques/*.lua` (30 files) | 435 text blocks | 160,306 |
| `mods_poe2.json` | `ModItem`, `ModRunes`, `ModCharm`, `ModFlask`, `Essence`, `LiquidEmotions` | 3,074 mods | 1,236,889 |
| `poe2-data.manifest.json` | — | sources + outputs | — |

PoB2 version: `0.23.1` (`manifest.xml`). Manifest records the SHA-256 of every
source and output file.

## Shapes

- `bases_poe2.json`: `{ "<name>": { type, quality?, socketLimit?, tags: [..],
  implicit?, implicitModTypes?: [[..]], weapon?: { PhysicalMin, … }, req?: { … } } }`.
- `uniques_poe2.json`: `{ "<file>.lua": ["<item text block>", …] }` — verbatim
  blocks, not parsed items.
- `mods_poe2.json`: `{ "<File>": { "<id>": { lines: ["…"], type, affix, level,
  group, statOrder, weightKey, weightVal, modTags, tradeHashes } } }`.

`tradeHashes` keys are strings (the Lua source uses numeric keys).

## Determinism

`scripts/dump-poe2-data.lua` sorts every object key and marks arrays explicitly
(with metatables) so an empty `req` stays `{}` and empty `lines` stays `[]`.
Two consecutive runs produce identical bytes; `--check` compares bytes and
source hashes.

## Skipped

`Data/Uniques/Special/*.lua` (3 files) are programmatic: they build unique text
from `data.itemMods.Exclusive`, `data.gems`, `treeData` and other runtime tables.
They are not dumped; the manifest records the skip. The 30 declarative unique
files are complete.

## Anchors

- `bases["Shortsword"]`: One Hand Sword, `weapon.PhysicalMin` 6.
- `bases["Abyssal Cuirass"]`: Body Armour, implicit `Regenerate (1.5-2.5)%…`.
- `uniques["amulet.lua"]` starts with `The Anvil\nBloodstone Amulet`.
- `mods.ModCharm["FlaskExtraCharges1"]`: group `FlaskIncreasedMaxCharges`,
  line `(23-30)% increased Charges`.
- `mods.Essence["Metadata/Items/Currency/CurrencyLesserEssenceLife"].name`:
  `Lesser Essence of the Body`.

Verified by `node tests/poe2/data-json.mjs`.
