# PoE2 client bundle reader and table snapshot — report

**Date:** 2026-11-24  
**Branch:** `poe2-port-foundation`  
**Plan:** `docs/superpowers/plans/2026-11-23-poe2-tools-data.md`  
**Client:** Steam install, `D:\SteamLibrary\steamapps\common\Path of Exile 2`

## 1. What works

A Node reader opens the Steam `Bundles2` index, resolves paths through the
index path table, and reads a file from its bundle. It never writes into the
game directory.

```
files=4325204 bundles=65055
target=data/balance/baseitemtypes.datc64
read=data/balance/baseitemtypes.datc64 bytes=2828102
sha256=4773e9295ef988a709bcbd1b8274b9e90d1d23d01a9fa0f437cb2c2494860be7
```

Evidence: `builds/2026-11-23_poe2-port/logs/client-bundle-probe.log`.

Commands:

```bash
node tools/poe2/client/bundle_reader.mjs list --datc64
node tools/poe2/client/bundle_reader.mjs find baseitemtypes.datc64
node tools/poe2/client/bundle_reader.mjs read data/balance/baseitemtypes.datc64
node tools/poe2/client/bundle_reader.mjs extract data/balance/tags.datc64 --out ./client-tables
```

`--check`-style live test: `node tests/poe2/client.mjs` prints
`PASS client: 4325204 files, 65055 bundles, baseitemtypes 2828102 bytes`.

## 2. Index

- `Bundles2/_.index.bin` — **116,446,613 bytes**
- index SHA-256 — `47c172b3aa044ce79409f5b719d57e9048e6f6ae1368f34a3ea6e583a1c94402`
- paths — **4,325,204**
- bundles — **65,055**

The reader ports the verified C# probe in
`builds/2026-11-23_poe2-port/client-bundle-probe`: bundle header offsets 0/36/40/60,
index records, the path table, and MurmurHash64A seed `0x1337b33f`.

## 3. Curated snapshot

`scripts/generate-client-tables.mjs` extracts 13 English tables to
`tools/data/poe2-client/` and records size + SHA-256 in `manifest.json`.

| Table | Bytes |
|---|---:|
| `baseitemtypes.datc64` | 2,828,102 |
| `mods.datc64` | 13,996,633 |
| `stats.datc64` | 5,285,186 |
| `tags.datc64` | 107,936 |
| `worldareas.datc64` | 429,258 |
| `monsterresistances.datc64` | 12,356 |
| `monstertypes.datc64` | 173,242 |
| `monstervarieties.datc64` | 4,783,142 |
| `defaultmonsterstats.datc64` | 9,596 |
| `monstermapdifficulty.datc64` | 2,112 |
| `monstermapbossdifficulty.datc64` | 9,372 |
| `skillgems.datc64` | 392,644 |
| `supportgems.datc64` | 110,296 |

`node scripts/generate-client-tables.mjs --check` prints
`client tables: up to date (13 tables)` on this client. A changed index or table
fails the check; `--check` does not write.

Localized copies under `data/balance/traditional chinese/`, `thai/`, `spanish/`,
etc. are excluded by exact English path selection.

## 4. Not claimed

- The `.datc64` files are raw table bytes. JSON decoding requires a PoE2 field
  schema, which is not part of this slice.
- No game file was modified. The reader opens the client read-only and the
  generator writes only under `tools/data/poe2-client/` (or `--out`).
- The old `PoEDataExtractor` from `E:\LocalExile` is PoE1 GGPK-only; it cannot
  read this `Bundles2` install, and OozSharp fails on the PoE2 `Selkie` streams.
  `ooz-wasm` is the verified decompressor.

## 5. Gate

`npm run test:poe2` now includes `node tests/poe2/client.mjs` before parity.
The client test also runs `generate-client-tables.mjs --check`.
