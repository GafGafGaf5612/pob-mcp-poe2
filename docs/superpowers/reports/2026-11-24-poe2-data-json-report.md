# PoE2 data JSON from PoB2 — report

**Date:** 2026-11-24  
**Branch:** `poe2-port-foundation`  
**Plan:** `docs/superpowers/plans/2026-11-24-poe2-data-json.md`  
**Source:** PoB2 0.23.1 (`%APPDATA%\Path of Building Community (PoE2)`)

## 1. What works

```bash
node scripts/generate-poe2-data.mjs
node scripts/generate-poe2-data.mjs --check
node tests/poe2/data-json.mjs
```

`poe2 data: wrote 3 files (bases=1768, uniques=30/435, mods=3074)` and
`poe2 data: up to date (3 files)`; the test prints three PASS lines.

| File | Source | Count | Bytes | SHA-256 |
|---|---|---|---:|---|
| `bases_poe2.json` | 28 `Data/Bases/*.lua` | 1,768 | 508,460 | `b441d1ee…c53` |
| `uniques_poe2.json` | 30 `Data/Uniques/*.lua` | 435 blocks | 160,306 | `10cfc172…efe` |
| `mods_poe2.json` | six mod files | 3,074 | 1,236,889 | `8f85fa4d…fe6` |

The manifest records PoB2 0.23.1, the SHA-256 of every source file and of every
output.

## 2. Deterministic output

`scripts/dump-poe2-data.lua` writes JSON with every object key sorted; arrays
are marked explicitly so an empty `req` is `{}` and empty `lines` is `[]`.
Two consecutive generator runs produced **identical hashes** (verified:
`b441d1ee…`, `10cfc172…`, `8f85fa4d…` both times). `--check` compares bytes and
source hashes, so a PoB2 data update fails the gate even before a value changes.

## 3. Shapes and anchors

- Bases are the `itemBases` tables with `tags` converted to a sorted array;
  `weapon`, `armour`, `req`, `implicit`, `implicitModTypes` are kept.
  `Shortsword` → One Hand Sword, `weapon.PhysicalMin` 6.
  `Abyssal Cuirass` → Body Armour, implicit `Regenerate (1.5-2.5)%…`.
- Uniques are the **verbatim item-text blocks** (not parsed): 30 files, 435
  blocks; `amulet.lua` starts with `The Anvil\nBloodstone Amulet`.
- Mods keep the numeric part as `lines` and the named fields separately:
  `ModCharm.FlaskExtraCharges1` → group `FlaskIncreasedMaxCharges`, level 1,
  line `(23-30)% increased Charges`. `Essence` entries keep `name`, `type`,
  `tierLevel`, `mods`; `LiquidEmotions` keeps the nested jewel mods.

## 4. Skipped and limits

- `Data/Uniques/Special/*.lua` (3 files) are programmatic: they build text from
  `data.itemMods.Exclusive`, `data.gems`, `treeData` and other runtime tables.
  They are not dumped; the manifest records the skip. The 30 declarative files
  are complete.
- The JSON is a **data dump**, not a parser: unique blocks still use PoB2's item
  text syntax, and mod lines are strings.
- `ModItemExclusive` and the other mod files not listed in spec §4.3 are out of
  scope; the six listed files are dumped.
- The generator reads the installed PoB2 only; the game client is not involved.

## 5. Gate

`npm run test:poe2` now runs `node tests/poe2/data-json.mjs` before parity.
Evidence: `builds/2026-11-23_poe2-port/logs/plan8-final.log`.
