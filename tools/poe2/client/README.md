# `tools/poe2/client` — PoE2 Bundles2 reader

Read the installed Path of Exile 2 Steam client **without writing into it**.

Verified client:

```
D:\SteamLibrary\steamapps\common\Path of Exile 2
```

## Commands

```bash
# all paths / only data tables
node tools/poe2/client/bundle_reader.mjs list --datc64

# find a table by substring
node tools/poe2/client/bundle_reader.mjs find baseitemtypes.datc64

# size + SHA-256, optionally write the exact file
node tools/poe2/client/bundle_reader.mjs read data/balance/baseitemtypes.datc64 --out baseitemtypes.datc64

# extract several files, preserving data/balance/... under the output dir
node tools/poe2/client/bundle_reader.mjs extract data/balance/tags.datc64 --out ./client-tables
```

`--client <root>` or `POE2_CLIENT` overrides the path.

## Verified numbers

- `Bundles2/_.index.bin` — 116,446,613 bytes
- index SHA-256 — `47c172b3aa044ce79409f5b719d57e9048e6f6ae1368f34a3ea6e583a1c94402`
- paths — **4,325,204**
- bundles — **65,055**
- `data/balance/baseitemtypes.datc64` — **2,828,102 bytes**, SHA-256 `4773e929…4860be7`

Evidence: `builds/2026-11-23_poe2-port/logs/client-bundle-probe.log`.

## Snapshot

```bash
node scripts/generate-client-tables.mjs
node scripts/generate-client-tables.mjs --check
```

`tools/data/poe2-client/` holds 13 English `data/balance/*.datc64` tables plus
`manifest.json` (index hash, size and SHA-256 per table). Localized copies under
`data/balance/traditional chinese/`, `thai/`, `spanish/`, etc. are never selected.

The `.datc64` bytes are raw game tables, not JSON. Decoding to JSON needs a
PoE2 field schema; that is handled by the next section.

## Decoded JSON

```bash
node scripts/generate-client-schema.mjs          # vendor the schema subset
node scripts/generate-client-json.mjs            # decode 13 tables
node scripts/generate-client-schema.mjs --check  # offline structural check
node scripts/generate-client-json.mjs --check    # re-decode and compare hashes
```

Client version: **0.5.5h** (`logs/Client.txt`, `poe2_production/tags/0.5.5h`).

Schema: `poe-tool-dev/dat-schema` release `schema.min.json`, version 7,
`createdAt 2026-11-18T15:59:01.000Z`, source SHA-256
`5d598f4c…29c137`. The subset is vendored at
`tools/data/poe2-client/schema/schema-poe2.json` (158,584 bytes, SHA-256
`43aa233b…1bc16`); `--check` verifies its manifest hash, the table set and the
derived tables.

Byte sizes come from `pathofexile-dat` v7 and match the client row lengths
byte-for-byte for all 11 upstream tables:

| type | bytes |
|---|---:|
| `bool` | 1 |
| `string` | 8 |
| `i16` / `u16` | 2 |
| `i32` / `u32` / `f32` / `enumrow` | 4 |
| `row` (self reference) | 8 |
| `foreignrow` | 16 |
| array header | 16 |
| array element | value size (`foreignrow` → 16, `string` → 8) |
| `@interval` | ×2 (min/max pair) |

Two tables are absent upstream and are derived from the 0.1.1 public dump:
`MonsterMapDifficulty` (84 bytes) and `MonsterMapBossDifficulty` (104 bytes).
Both row lengths match the client, and row 0 resolves through `Stats` to
`map_hidden_monster_life_+%_final` / `map_hidden_monster_damage_+%_final`.

Output: `tools/data/poe2-client/json/<table>.json.gz` + `decode-manifest.json`
(row count, row length, decompressed JSON SHA-256, unknown-type array
warnings). 13 tables, 49.24 MB of JSON in 1.95 MB of gzip.

`enumrow` columns decode to the raw client index. The upstream enumeration
names are shared with PoE1 and can drift between patches, so they are not
baked into the JSON; `enumName(schema, "ModDomains", 38)` is available when a
caller accepts that risk.


