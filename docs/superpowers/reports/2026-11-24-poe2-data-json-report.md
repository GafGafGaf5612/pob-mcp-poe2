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

`poe2 data: wrote 3 files (bases=1755, uniques=30/435, mods=3357)` and
`poe2 data: up to date (3 files)`; the test prints three PASS lines.

| File | Source | Count | Bytes | SHA-256 |
|---|---|---|---:|---|
| `bases_poe2.json` | 27 `itemTypes` files | 1,755 | 506,900 | `a6918c19…9e0` |
| `uniques_poe2.json` | 30 declarative files | 435 blocks | 160,306 | `10cfc172…efe` |
| `mods_poe2.json` | six mod files | 3,357 | 1,234,966 | `e608003e…706` |

The manifest records PoB2 0.23.1, the SHA-256 of every source (including the
skipped `Special/` files) and of every output.

## 2. Deterministic and CRLF-safe

`scripts/dump-poe2-data.lua` writes JSON with every object key sorted; arrays
are marked explicitly so an empty `req` is `{}` and empty `lines` is `[]`.
Two consecutive runs produced identical hashes. `--check` compares the
decompressed text with `\r\n` normalized to `\n`, so a Windows checkout with
`core.autocrlf=true` passes (verified by converting `bases_poe2.json` to CRLF
and running `--check`: exit 0). It also fails on a changed PoB2 version or a
changed `Special/` file.

## 3. Shapes and anchors

- Bases are the `itemBases` tables with `tags` sorted arrays;
  `Shortsword` → One Hand Sword, `weapon.PhysicalMin` 6;
  `Abyssal Cuirass` → Body Armour, implicit `Regenerate (1.5-2.5)%…`.
- Uniques are **verbatim item-text blocks**: 30 files, 435 blocks; `amulet.lua`
  starts with `The Anvil\nBloodstone Amulet`.
- Mods keep the numeric part as `lines` and named fields separately:
  `ModCharm.FlaskExtraCharges1` → group `FlaskIncreasedMaxCharges`, level 1,
  line `(23-30)% increased Charges`.
- **Runes are nested by item and slot**: `ModRunes["Desert Rune"]["weapon"]`
  has `type "Rune"` and two lines (`Adds 7 to 11 Fire Damage`,
  `Bonded: 30% increased Ignite Magnitude`). 570 slot entries.
- `Essence` and `LiquidEmotions` keep `name`, `type`/`radiusJewel`,
  `tierLevel`, `mods`; they are item data, not flat mod lines.

## 4. Source rules and coverage

- Base files are exactly the `itemTypes` list in `Modules/Data.lua` (27).
  `Data/Bases/traptool.lua` is not loaded by PoB2; its 13 phantom bases are
  excluded (the test asserts `Clay Trap` is absent).
- 31 base names are defined more than once (e.g. `Golden Blade` twice in
  `sword.lua`); the JSON keeps the last definition, which is Lua/PoB2
  semantics. 65 earlier definitions are dropped.
- Uniques: 10 of the 30 files are empty (`sword.lua` included); 435 blocks in
  total. `Data/Uniques/Special/*.lua` (3 files, 8 generated blocks) are
  programmatic and skipped with hashes recorded.

## 5. Limits

- The JSON is a data dump, not a parser: unique blocks keep PoB2 item-text
  syntax and mod lines are strings.
- `ModItemExclusive` and other mod files outside spec §4.3 are not dumped.
- The generator reads PoB2 only; the game client is not involved.

## 6. Review fixes

Independent review of `6cea074..127cce8` found 1 Critical and 3 Important
defects, all fixed:

1. **`ModRunes` was never unwrapped (Critical).** The file is nested
   `rune → slot → mod`; the generic dumper produced empty `lines` for all 287
   runes and left 1,116 line strings under `"1"`/`"2"` keys. `dumpMods` now
   normalizes each slot as a mod entry; the test asserts the Desert Rune weapon
   lines.
2. **`--check` was not CRLF-safe.** It compared raw bytes; a Windows checkout
   failed. It now normalizes `\r\n` to `\n` (probe: CRLF file → exit 0).
3. **13 phantom TrapTool bases.** The base list now comes from `Modules/Data.lua`
   `itemTypes` (27 files), not `readdir`; `traptool.lua` is excluded.
4. **The gate overclaimed.** `--check` now also verifies the PoB2 version and
   the `Special/` source hashes; the manifest records both.

Also fixed: clear error when the PoB2 install cannot be resolved; temp dirs are
removed on exit. Deferred: compact one-line JSON is not diff-friendly.

## 7. Gate

`npm run test:poe2` runs `generate-poe2-data.mjs --check` and
`node tests/poe2/data-json.mjs` before parity. Evidence:
`builds/2026-11-23_poe2-port/logs/plan8-final.log`.
