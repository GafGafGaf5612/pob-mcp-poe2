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

## Verified numbers (client 1.0.0c, 2026-12-19)

- `Bundles2/_.index.bin` — 142,300,195 bytes
- index SHA-256 — `9602bed98e9179312edc077a0920d33fc4bb345caf34ca7cfb77f8a6d275f983`
- paths — **5,027,170**
- bundles — **28,333** (1.0 consolidated the bundle layout; 0.5.5h had 65,055)
- files in the index — **4,915,200**
- `data/balance/baseitemtypes.datc64` — **3,077,473 bytes**, SHA-256 `337b1915…37c299e2`

Evidence: `tools/data/poe2-client/manifest.json` and the client gate
(`tests/poe2/client.mjs`) generated from this install. Client version
**1.0.0c**: `PathOfExileSteam.exe` embeds `tags/1.0.0` and `1.0.0c`
(Steam `appmanifest_2694490.acf`: buildid 27491293, lastupdated
2026-12-18T13:32:45Z; exe SHA-256 `e2631a38…292cb8e`).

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

Client version: **1.0.0c** (`PathOfExileSteam.exe` tags/string, see above).

Schema: `poe-tool-dev/dat-schema` release `schema.min.json`, version 7,
`createdAt 2026-12-17T10:32:21.000Z`, source SHA-256
`232de549…65ec1623`. The subset is vendored at
`tools/data/poe2-client/schema/schema-poe2.json` (159,904 bytes, SHA-256
`93448e3a…7e364691`); `--check` verifies its manifest hash, the table set and the
derived tables.

The 2026-12-17 schema covers the 1.0.0c rows exactly: `clientTails` is empty
(`BaseItemTypes` 365 bytes, `MonsterVarieties` 1,046 bytes). The earlier
1.0.0.1 schema needed opaque tails for `BaseItemTypes` +5 and
`MonsterVarieties` +16; that workaround is now dormant.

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
warnings). 13 tables, 56.10 MiB of JSON in 2.22 MiB of gzip.

1.0.0 → 1.0.0c row counts: Mods 18,605 → 18,698 (+93), Stats 30,148 → 30,151
(+3), MonsterTypes 1,875 → 1,926 (+51), MonsterVarieties 3,453 → 3,465 (+12).
`BaseItemTypes` (5,921), `Tags` (1,364), `WorldAreas` (558),
`MonsterResistances` (24), `DefaultMonsterStats` (100),
`MonsterMapDifficulty` (25), `MonsterMapBossDifficulty` (90), `SkillGems`
(1,492) and `SupportGems` (734) kept their row counts; the table hashes
changed for `baseitemtypes`, `mods`, `stats`, `worldareas`, `monstertypes`,
`monstervarieties` and `skillgems`.

`enumrow` columns decode to the raw client index. The upstream enumeration
names are shared with PoE1 and can drift between patches, so they are not
baked into the JSON; `enumName(schema, "ModDomains", 38)` is available when a
caller accepts that risk.
