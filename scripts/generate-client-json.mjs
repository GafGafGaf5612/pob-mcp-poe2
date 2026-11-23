#!/usr/bin/env node
// Decode the snapshotted .datc64 tables into committed JSON (gzip).
//
//   node scripts/generate-client-json.mjs          # decode and write
//   node scripts/generate-client-json.mjs --check  # re-decode and compare, no writes
//
// Input:  tools/data/poe2-client/*.datc64 (Plan 4 snapshot)
//         tools/data/poe2-client/schema/schema-poe2.json (Task 1)
// Output: tools/data/poe2-client/json/<table>.json.gz
//         tools/data/poe2-client/decode-manifest.json
//
// The .gz bytes are not compared: zlib builds may differ. The manifest records
// the SHA-256 of the decompressed JSON, and --check compares that.
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { loadSchema, tableLayout } from "../tools/poe2/client/schema.mjs";
import { readDat, decodeTable } from "../tools/poe2/client/datc64.mjs";

const ROOT = path.resolve("tools/data/poe2-client");
const JSON_DIR = path.join(ROOT, "json");
const MANIFEST = path.join(ROOT, "decode-manifest.json");
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const checkOnly = process.argv.includes("--check");

function fail(message) {
  console.error(`generate-client-json: ${message}`);
  process.exit(1);
}

const schema = loadSchema();
const clientManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
const schemaManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "schema", "manifest.json"), "utf8"));

function decodeOne(table) {
  const file = `${table.name.toLowerCase()}.datc64`;
  const raw = fs.readFileSync(path.join(ROOT, file));
  const layout = tableLayout(table);
  const dat = readDat(raw, { name: table.name, expectedRowLength: layout.rowLength });
  const decoded = decodeTable(dat, layout);
  const json = JSON.stringify(decoded.rows);
  return {
    name: table.name,
    source: file,
    rows: decoded.rows.length,
    rowLength: dat.rowLength,
    schemaRowLength: layout.rowLength,
    warnings: decoded.warnings,
    json,
  };
}

if (checkOnly) {
  if (!fs.existsSync(MANIFEST)) fail(`missing ${MANIFEST}; run without --check`);
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  if (manifest.tables.length !== schema.tables.length) fail("manifest table count changed");
  for (const table of schema.tables) {
    const entry = manifest.tables.find((item) => item.name === table.name);
    if (!entry) fail(`manifest has no ${table.name}`);
    const decoded = decodeOne(table);
    if (decoded.json !== gunzipSync(fs.readFileSync(path.join(JSON_DIR, entry.file))).toString("utf8")) {
      fail(`${table.name} changed; run without --check`);
    }
    if (sha256(decoded.json) !== entry.jsonSha256) fail(`${table.name} hash mismatch`);
    if (decoded.rows !== entry.rows) fail(`${table.name} row count changed`);
  }
  console.log(`client json: up to date (${schema.tables.length} tables)`);
  process.exit(0);
}

fs.mkdirSync(JSON_DIR, { recursive: true });
const tables = [];
for (const table of schema.tables) {
  const decoded = decodeOne(table);
  const file = `${table.name.toLowerCase()}.json.gz`;
  fs.writeFileSync(path.join(JSON_DIR, file), gzipSync(Buffer.from(decoded.json), { level: 9 }));
  tables.push({
    name: decoded.name,
    file,
    source: decoded.source,
    rows: decoded.rows,
    rowLength: decoded.rowLength,
    schemaRowLength: decoded.schemaRowLength,
    jsonBytes: Buffer.byteLength(decoded.json),
    jsonSha256: sha256(decoded.json),
    warnings: decoded.warnings,
  });
}

fs.writeFileSync(
  MANIFEST,
  `${JSON.stringify(
    {
      game: "poe2",
      clientIndexSha256: clientManifest.indexSha256,
      schemaSha256: schemaManifest.sha256,
      schemaSource: schema.metadata.source,
      schemaSourceSha256: schema.metadata.sourceSha256,
      tables,
      generatedAt: new Date().toISOString(),
    },
    null,
    2,
  )}\n`,
);
const bytes = tables.reduce((sum, table) => sum + fs.statSync(path.join(JSON_DIR, table.file)).size, 0);
const decodedBytes = tables.reduce((sum, table) => sum + table.jsonBytes, 0);
console.log(`client json: wrote ${tables.length} tables (${(bytes / 1024 / 1024).toFixed(2)} MB gz, ${(decodedBytes / 1024 / 1024).toFixed(2)} MB json)`);
for (const table of tables) {
  console.log(`  ${table.name.padEnd(24)} rows ${String(table.rows).padStart(6)}  json ${String(table.jsonBytes).padStart(9)}`);
}
