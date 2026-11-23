# PoE2 `.datc64` decoding — report

**Date:** 2026-11-24  
**Branch:** `poe2-port-foundation`  
**Plan:** `docs/superpowers/plans/2026-11-24-poe2-datc64-json.md`  
**Client:** Steam install, `D:\SteamLibrary\steamapps\common\Path of Exile 2`, version **0.5.5h** (`logs/Client.txt`: `PoE poe2_production/tags/0.5.5h`)

## 1. What works

The 13 snapshotted client tables now decode to JSON:

```
node scripts/generate-client-schema.mjs --check   -> client schema: up to date (13 tables)
node scripts/generate-client-json.mjs  --check    -> client json: up to date (13 tables)
node tests/poe2/client.mjs                        -> 7 PASS lines
```

Committed product: `tools/data/poe2-client/json/<table>.json.gz` (13 files) and
`tools/data/poe2-client/decode-manifest.json`. **49.24 MB** of JSON in **1.95 MB**
of gzip.

```js
import { loadTable } from "./tools/poe2/client/decoded.mjs";
loadTable("Tags")[0].Id;                  // "default"
loadTable("MonsterMapDifficulty")[0];     // MapLevel 66, StatsKey1 2396, StatsKey2 2397
```

## 2. Schema and byte layout

Source: `https://github.com/poe-tool-dev/dat-schema/releases/download/latest/schema.min.json`,
`schema version 7`, `createdAt 2026-11-18T15:59:01.000Z`,
SHA-256 `5d598f4c57fae1ae3d92be9046fe3f7702ee77180eb6c1e2e518efc79d29c137`.

Vendored subset: `tools/data/poe2-client/schema/schema-poe2.json`
(158,584 bytes, SHA-256 `43aa233b8b3ecc1c9227a7eaa836189fbf6b859848f18ebf1888f71407b1bc16`),
11 upstream PoE2 tables + 2 derived.

The `.gql` file alone is not enough: it cannot tell `enumrow` (4 bytes) from
`foreignrow` (16). Mapping both as 16 bytes made BaseItemTypes 372 bytes and
Stats 134 bytes against client rows of 360 and 106. The release JSON carries
the distinction, and with it every upstream table matches exactly:

| table | rows | rowLen | schema sum |
|---|---:|---:|---:|
| BaseItemTypes | 5,496 | 360 | 360 |
| Mods | 16,911 | 693 | 693 |
| Stats | 27,299 | 106 | 106 |
| Tags | 1,339 | 44 | 44 |
| WorldAreas | 448 | 736 | 736 |
| MonsterResistances | 22 | 520 | 520 |
| MonsterTypes | 1,571 | 50 | 50 |
| MonsterVarieties | 2,794 | 1,030 | 1,030 |
| DefaultMonsterStats | 100 | 88 | 88 |
| SkillGems | 1,191 | 250 | 250 |
| SupportGems | 637 | 94 | 94 |
| MonsterMapDifficulty | 25 | 84 | 84 (derived) |
| MonsterMapBossDifficulty | 90 | 104 | 104 (derived) |

Rules (from `pathofexile-dat` v7, verified against these files):

- `bool` 1, `string` 8, `i16`/`u16` 2, `i32`/`u32`/`f32`/**`enumrow` 4**,
  **self `row` 8**, **`foreignrow` 16**, array header 16, `@interval` ×2.
- Array elements use the element's own size: a `Tags` array has 16-byte
  elements. Reading it as 4-byte indices gave `["socket_currency","default","default"]`
  where 16-byte stride gives `["socket_currency","rare_socket_currency","jewellers_orb"]`.
- Strings and array payloads are offsets from the 8-byte `0xbb` marker.
  Row length is `(marker − 4) / rowCount` and must be an integer equal to the
  layout sum, or the decode throws.

## 3. Derived tables

`MonsterMapDifficulty` and `MonsterMapBossDifficulty` have no upstream type.
Column names and order come from `LocalIdentity/poe2-data` 0.1.1; the layouts
(84 and 104 bytes) match the 0.5.5h client exactly, and row 0 resolves through
`Stats` to the same stat ids the 0.1.1 dump names:

```
MonsterMapDifficulty[0]: level 66, StatsKey1 map_hidden_monster_life_+%_final,
                         StatsKey2 map_hidden_monster_damage_+%_final
MonsterMapBossDifficulty[0]: level 1, the five boss stats incl.
                         monster_dropped_item_quantity_+% and
                         ailment_threshold_pluspercent_final_for_map_boss
```

## 4. Verified anchors

- `Tags[0]` → `Id "default"`, `HASH32 422118271`.
- `Stats[2396]` → `map_hidden_monster_life_+%_final`; `Stats[2397]` → `map_hidden_monster_damage_+%_final`.
- `MonsterVarieties["Metadata/Monsters/Monkeys/MonkeyJungle"]` → `Name "Feral Primate"`, `DamageMultiplier 65`, `LifeMultiplier 65`, `AttackSpeed 1005`.
- `WorldAreas["PersonalHideout"]` → `AreaLevel 0`, `IsMapArea false`.
- All 13 layouts equal their file row lengths.

## 5. Limits and decisions

- **`enumrow` keeps the raw index.** The upstream `ModDomains` list is shared
  with PoE1 (`validFor 3`) and gives `BaseItemTypes.ModDomain 38 → "GRAFT"` for
  most bases, while mods that roll on them are `ITEM`. The index (38) is
  measured; the name is an unverified schema claim for 0.5.5h, so it is not in
  the data. `enumName()` exists for callers who accept the risk.
- **Unknown-type arrays** (34 elements in total: 3 in `WorldAreas`, 31 in
  `MonsterVarieties`) keep their length as `null` elements and are listed in the
  manifest warnings. The schema marks these columns "All rows empty"; a few
  rows are not empty, but the element type is unknown upstream.
- **Unnamed columns** are emitted under `_unnamed_<index>` keys (the index is the
  column position in the layout). Before the review fix all 160 unnamed columns
  wrote the same `"null"` key and only the last survived.
- **Offsets below 8** (inside the marker) are rejected for both strings and
  arrays; offset 0 used to decode marker bytes as a string.
- **gzip bytes are not compared.** `--check` compares the SHA-256 of the
  decompressed JSON, so zlib build differences cannot cause false failures.
- No game file was modified. Only `tools/data/poe2-client/` is written.
- Other `data/balance` tables are out of scope; only the 13 curated ones are
  vendored.

## 6. Gate

`npm run test:poe2` runs `node tests/poe2/client.mjs` (client, CLI, table
snapshot, schema check, datc64 anchors, JSON check) before parity. Evidence log:
`builds/2026-11-23_poe2-port/logs/plan5-final.log`.

## 7. Review fixes

Independent review of `629e13a..9af2e02` found two Important defects, both fixed
with tests that failed first:

1. **Unnamed columns collapsed.** `record[column.name]` with `name: null` wrote
   one `"null"` key for 160 columns across the tables, so only the last value
   survived in the JSON. Now `_unnamed_<index>`; the test asserts more than one
   such key on `WorldAreas[390]`.
2. **Offsets 0–7 were accepted.** They point into the 8-byte marker, so a
   malformed file decoded marker bytes as a string. Strings and arrays now
   require `offset >= 8`; tests corrupt `Tags` (string offset 0) and
   `MonsterTypes` (array offset 0) and expect a throw.

Also enforced the plan's "exactly one marker" rule (native `Buffer.indexOf`);
added array anchors (`BaseItemTypes.Tags` resolves to the three real tag ids).

Deferred minors: `--check` does not cross-verify manifest provenance or extra
files; `loadTable` returns the shared cached array (do not mutate).


