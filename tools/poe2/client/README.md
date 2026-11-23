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
PoE2 field schema; that is a later step and is not claimed here.
