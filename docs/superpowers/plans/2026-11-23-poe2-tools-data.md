# PoE2 client bundle reader and table extraction — Plan 4

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Read the installed PoE2 Steam `Bundles2` index and extract named `.datc64` tables into reproducible local data, without modifying the game.

**Architecture:** A Node module parses `Bundles2/_.index.bin` (Oodle via `ooz-wasm`), resolves file paths through the index path table, and reads a file from its bundle. A CLI exposes `list`, `find`, `read` and `extract`. A generator snapshots a curated table list under `tools/data/poe2-client/` with a manifest of sizes and SHA-256 hashes.

**Tech Stack:** Node 22 ESM, `ooz-wasm` (Oodle Selkie/Kraken), Node `crypto`, existing `tools/lib/paths.mjs`.

**Spec:** `docs/superpowers/specs/2026-11-23-poe2-port-design.md` (§4.3 data, stage 4). The client probe evidence is `builds/2026-11-23_poe2-port/logs/client-bundle-probe.log`.

## Global Constraints

- PoE2 only; PoE1 tooling in `E:\pobmcp` stays untouched.
- The game install is read-only: never write into `D:\SteamLibrary\steamapps\common\Path of Exile 2`.
- PoB2 0.23.1 is the mechanics authority; client tables are for data PoB2 does not model.
- No `AGENTS.md` edits.
- Every extraction records the source index hash, file size and file SHA-256.
- Paths in the index are case-insensitive, forward-slash paths; localization directories under `data/balance/<language>/` are not the English base tables.
- The game client path is configurable (`--client`, `POE2_CLIENT`), with the verified default `D:\SteamLibrary\steamapps\common\Path of Exile 2`.

## Review Focus

1. **Index parsing fidelity.** The reader must agree with the known probe: 4,325,204 paths, 65,055 bundles, and `data/balance/baseitemtypes.datc64` SHA-256 `4773e929…4860be7`.
2. **Bundle path resolution.** `FileLocation.BundleFile` is relative to the game root (`Bundles2/...`), not to `Bundles2/`; a wrong join must fail loudly, not read another file.
3. **Read-only guarantee.** `read`/`extract` open the client read-only and only write under the requested output directory.
4. **Selection correctness.** Extraction must skip localized copies (`traditional chinese`, `thai`, `spanish`, …) and write the English `data/balance/*.datc64` paths.
5. **Reproducibility.** `--check` must compare sizes and hashes against the manifest and fail when the client changed.

---

### Task 1: Bundle index primitives

**Files:**
- Create: `tools/poe2/client/bundle.mjs`
- Test: `tests/poe2/client.mjs`
- Modify: `package.json` (dependency `ooz-wasm`, script `test:poe2:client`)

**Interfaces:**
- Produces:
  - `parseBundleHeader(buffer) -> { decompressedSize, chunkCount, granularity }`
  - `decompressBundle(buffer, wasm) -> Buffer`
  - `parseIndex(indexContent) -> { fileCount, bundleFiles, paths: string[], fileLocation(path) }`
  - `readIndexedFile(index, gameRoot, path) -> Buffer`
  - `openClient({ gameRoot }) -> { index, readFile(path), paths }`
- `ooz-wasm` exports `decompress(data: Uint8Array, rawSize: number): Uint8Array`.

- [ ] **Step 1: Write the failing live test**

`tests/poe2/client.mjs`:
```js
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { openClient } from "../../tools/poe2/client/bundle.mjs";

const gameRoot = process.env.POE2_CLIENT || "D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2";
const { index, readFile, paths } = await openClient({ gameRoot });
assert.ok(index.fileCount > 4_000_000, `file count ${index.fileCount}`);
assert.ok(index.bundleFiles.length > 60_000, `bundle count ${index.bundleFiles.length}`);
assert.ok(paths.includes("data/balance/baseitemtypes.datc64"));
const data = readFile("data/balance/baseitemtypes.datc64");
assert.equal(data.length, 2_828_102);
assert.equal(createHash("sha256").update(data).digest("hex"), "4773e9295ef988a709bcbd1b8274b9e90d1d23d01a9fa0f437cb2c2494860be7");
console.log(`PASS client: ${index.fileCount} files, ${index.bundleFiles.length} bundles, baseitemtypes ${data.length} bytes`);
```
(import `createHash` from `node:crypto`.)

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/client.mjs`
Expected: FAIL, cannot find `tools/poe2/client/bundle.mjs`.

- [ ] **Step 3: Implement the primitives**

`bundle.mjs` ports the verified C# reader:
- bundle header offsets 0 (size), 36 (chunk count), 40 (granularity), 60 (chunk sizes);
- index: i32 bundle count, per bundle `(i32 nameLen, name, i32 decompressedSize)`, i32 file count, 20-byte file records (`u64 hash, i32 bundle, i32 offset, i32 size`), i32 directory count, 20-byte directory records (offset at +8, size at +12), remaining bytes = path-table bundle;
- `MurmurHash64A` seed `0x1337b33f`, M `0xc6a4a7935bd1e995`, R `47`, case-insensitive lower-case paths;
- bundle names are `Bundles2/<name>.bundle.bin`;
- `readIndexedFile` joins `FileLocation.BundleFile` to the **game root**, not `Bundles2/`;
- all reads use `fs.readFileSync` on paths under `gameRoot`; no writes.

Add `ooz-wasm` to dependencies and `"test:poe2:client": "node tests/poe2/client.mjs"`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node tests/poe2/client.mjs`
Expected: `PASS client: 4325204 files, 65055 bundles, baseitemtypes 2828102 bytes`.

- [ ] **Step 5: Commit**

```bash
git add tools/poe2/client/bundle.mjs tests/poe2/client.mjs package.json package-lock.json
git commit -m "feat(poe2): read the Bundles2 index and files"
```

---

### Task 2: Client CLI

**Files:**
- Create: `tools/poe2/client/bundle_reader.mjs`
- Test: extend `tests/poe2/client.mjs`

**Interfaces:**
- Consumes: `openClient` from `bundle.mjs`.
- Produces: CLI commands
  - `list [--datc64]` — every path, or only `.datc64`;
  - `find <substring>` — matching paths;
  - `read <path> [--out <file>]` — print size/SHA-256, optionally write bytes;
  - `extract <path...> --out <dir>` — write each file under `<dir>` preserving the index path.

- [ ] **Step 1: Add CLI behavior tests**

Append to `tests/poe2/client.mjs`:
```js
const cli = resolve("tools/poe2/client/bundle_reader.mjs");
const list = spawnSync(process.execPath, [cli, "find", "baseitemtypes.datc64", "--client", gameRoot], { encoding: "utf8" });
assert.equal(list.status, 0);
assert.match(list.stdout, /data\/balance\/baseitemtypes\.datc64/);
```
Use `node:child_process.spawnSync`.

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/client.mjs`
Expected: FAIL, `bundle_reader.mjs` missing.

- [ ] **Step 3: Implement the CLI**

Parse `--client`, `--out`, `--datc64`. `extract` writes only inside `--out`; reject `..` and absolute index paths. Use `mkdirSync(..., { recursive: true })`.

- [ ] **Step 4: Run it to verify it passes**

Run: `node tests/poe2/client.mjs`
Expected: PASS; the `find` output includes `data/balance/baseitemtypes.datc64`.

- [ ] **Step 5: Commit**

```bash
git add tools/poe2/client/bundle_reader.mjs tests/poe2/client.mjs
git commit -m "feat(poe2): add the Bundles2 CLI"
```

---

### Task 3: Curated table snapshot

**Files:**
- Create: `scripts/generate-client-tables.mjs`
- Create: `tools/data/poe2-client/manifest.json` (generated)
- Create: `tools/data/poe2-client/*.datc64` (generated)
- Modify: `package.json` (`generate:client-tables`, `generate:client-tables:check`)

**Interfaces:**
- Consumes: `openClient` and the CLI's path rules.
- Produces: `TABLES` list in the generator; each entry is an English `data/balance/*.datc64` path.
- Manifest shape:
```json
{
  "game": "poe2",
  "source": "Steam Bundles2",
  "clientRoot": "<configured path>",
  "indexSha256": "...",
  "generatedAt": "...",
  "tables": [{ "path": "...", "file": "...", "size": 0, "sha256": "..." }]
}
```

- [ ] **Step 1: Write the failing generator test**

Append to `tests/poe2/client.mjs`:
```js
const generator = resolve("scripts/generate-client-tables.mjs");
const check = spawnSync(process.execPath, [generator, "--check", "--client", gameRoot], { encoding: "utf8" });
assert.equal(check.status, 0, check.stderr);
assert.match(check.stdout, /client tables: up to date/);
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/client.mjs`
Expected: FAIL, generator missing.

- [ ] **Step 3: Implement the generator**

Start with these tables, and fail if a path is missing:
`baseitemtypes`, `mods`, `stats`, `tags`, `worldareas`, `monsterresistances`, `monstertypes`, `monstervarieties`, `defaultmonsterstats`, `monstermapdifficulty`, `monstermapbossdifficulty`, `skillgems`, `supportgems`.
Use the exact index path for each (for example `data/balance/baseitemtypes.datc64`). Reject localized copies. `--check` recomputes hashes and compares; a changed client fails. Write `manifest.json` only after all tables read.

- [ ] **Step 4: Run the generator and the check**

Run: `node scripts/generate-client-tables.mjs --client "<gameRoot>"`
Expected: writes manifest + tables, prints each size/hash.
Run: `node scripts/generate-client-tables.mjs --check --client "<gameRoot>"`
Expected: `client tables: up to date (13 tables)`.

- [ ] **Step 5: Run the live test**

Run: `node tests/poe2/client.mjs`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add scripts/generate-client-tables.mjs tools/data/poe2-client package.json package-lock.json tests/poe2/client.mjs
git commit -m "feat(poe2): snapshot the client tables"
```

---

### Task 4: Gate, docs and report

**Files:**
- Modify: `package.json` (`test:poe2` adds `node tests/poe2/client.mjs`)
- Create: `tools/poe2/client/README.md`
- Create: `docs/superpowers/reports/2026-11-24-poe2-client-report.md`

- [ ] **Step 1: Add the gate**

`test:poe2` becomes `... && node tests/poe2/client.mjs && node tests/poe2/parity.mjs`.
Run `npm run test:poe2`; expected: `PASS client: ...` and the existing suite PASS.

- [ ] **Step 2: Document the commands and the read-only guarantee**

README: verified client path, commands, table list, and that the game install is never written.

- [ ] **Step 3: Report the exact numbers**

Record file count, bundle count, index hash, each table size/hash, and the `--check` result. State that `.datc64` decoding to JSON needs a PoE2 schema and is the next step, not claimed here.

- [ ] **Step 4: Commit and push**

```bash
git add package.json tools/poe2/client/README.md docs/superpowers/reports/2026-11-24-poe2-client-report.md
git commit -m "docs(poe2): document the client bundle reader and tables"
git push origin poe2-port-foundation
```

## Acceptance

- [ ] `openClient` reads the verified Steam client and returns 4,325,204 paths / 65,055 bundles.
- [ ] `readFile("data/balance/baseitemtypes.datc64")` is 2,828,102 bytes with SHA-256 `4773e929…4860be7`.
- [ ] `find`/`read`/`extract` work and never write into the game directory.
- [ ] `tools/data/poe2-client/manifest.json` exists with size/hash for every extracted table.
- [ ] `generate-client-tables --check` passes on the same client and fails on a changed one.
- [ ] `npm run test:poe2` is green with the new client gate.
