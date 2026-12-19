#!/usr/bin/env node
// Vendor the PoE2 subset of poe-tool-dev/dat-schema into tools/data/poe2-client/schema.
//
//   node scripts/generate-client-schema.mjs          # fetch and write
//   node scripts/generate-client-schema.mjs --check  # verify the vendored copy, no writes, no network
//
// The release asset is the authority for column order/types: its `enumrow`
// (4 bytes) and self-`row` (8 bytes) differ from the .gql file, and the row
// lengths only add up with the release shape. The two map-difficulty tables
// are appended from tools/poe2/client/derived-tables.mjs.
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { createHash } from "node:crypto";
import {
  DERIVED_TABLES,
  SCHEMA_FORMAT,
  TABLE_NAMES,
  referencedEnumerations,
  tableLayout,
} from "../tools/poe2/client/schema.mjs";
import { readDat } from "../tools/poe2/client/datc64.mjs";

const SOURCE = "https://github.com/poe-tool-dev/dat-schema/releases/download/latest/schema.min.json";
const OUT_DIR = path.resolve("tools/data/poe2-client/schema");
const OUT_FILE = path.join(OUT_DIR, "schema-poe2.json");
const MANIFEST = path.join(OUT_DIR, "manifest.json");
const UPSTREAM_TABLES = 11;
const TOTAL_TABLES = 13;
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

function fail(message) {
  console.error(`generate-client-schema: ${message}`);
  process.exit(1);
}

if (process.argv.includes("--check")) {
  if (!fs.existsSync(OUT_FILE)) fail(`missing ${OUT_FILE}; run without --check`);
  if (!fs.existsSync(MANIFEST)) fail(`missing ${MANIFEST}; run without --check`);
  const raw = fs.readFileSync(OUT_FILE);
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  if (sha256(raw) !== manifest.sha256) fail("schema-poe2.json does not match its manifest hash");
  const schema = JSON.parse(raw);
  if (schema.metadata.format !== SCHEMA_FORMAT) fail(`format ${schema.metadata.format}`);
  const names = schema.tables.map((table) => table.name);
  if (names.join(",") !== TABLE_NAMES.join(",")) fail(`tables: ${names.join(",")}`);
  const derived = schema.tables.filter((table) => table.origin === "derived");
  if (derived.length !== 2) fail(`${derived.length} derived tables, expected 2`);
  for (const table of DERIVED_TABLES) {
    if (JSON.stringify(schema.tables.find((t) => t.name === table.name)) !== JSON.stringify(table)) {
      fail(`derived table ${table.name} does not match derived-tables.mjs`);
    }
  }
  const enums = referencedEnumerations(schema.tables);
  for (const name of enums) {
    if (!schema.enumerations.some((e) => e.name === name)) fail(`missing enumeration ${name}`);
  }
  console.log(`client schema: up to date (${schema.tables.length} tables)`);
  process.exit(0);
}

const response = await fetch(SOURCE);
if (!response.ok) fail(`HTTP ${response.status} from ${SOURCE}`);
const sourceRaw = Buffer.from(await response.arrayBuffer());
const source = JSON.parse(sourceRaw);
if (source.version !== 7) fail(`schema version ${source.version}, expected 7`);

const tables = [];
for (const name of TABLE_NAMES) {
  const derived = DERIVED_TABLES.find((table) => table.name === name);
  if (derived) {
    tables.push(derived);
    continue;
  }
  const candidates = source.tables.filter((table) => table.name === name);
  const table = candidates.find((candidate) => candidate.validFor & 2);
  if (!table) fail(`table ${name} has no PoE2 definition`);
  tables.push({
    name: table.name,
    validFor: table.validFor,
    origin: "upstream",
    columns: table.columns,
  });
}
if (tables.filter((table) => table.origin === "upstream").length !== UPSTREAM_TABLES) {
  fail("upstream table count changed");
}
if (tables.length !== TOTAL_TABLES) fail(`${tables.length} tables, expected ${TOTAL_TABLES}`);

// A game hotfix can add trailing bytes to a table before dat-schema catches up
// (1.0.0: BaseItemTypes +5, MonsterVarieties +16). The trailing bytes are not
// used by any tool, but the row stride must match or every later column reads
// at the wrong offset. Append them as opaque padding and record the delta so a
// future schema update simply stops adding it.
const snapshotDir = path.resolve("tools", "data", "poe2-client");
const clientTails = [];
for (let i = 0; i < tables.length; i++) {
  const table = tables[i];
  const file = path.join(snapshotDir, `${table.name.toLowerCase()}.datc64`);
  if (!fs.existsSync(file)) continue;
  const dat = readDat(fs.readFileSync(file), { name: table.name });
  const layout = tableLayout(table);
  if (dat.rowLength === layout.rowLength) continue;
  if (dat.rowLength < layout.rowLength) {
    fail(`${table.name}: client row ${dat.rowLength} is shorter than schema ${layout.rowLength}`);
  }
  const extra = dat.rowLength - layout.rowLength;
  tables[i] = {
    ...table,
    columns: [
      ...table.columns,
      { name: `_client_tail_${table.columns.length}`, type: "bytes", size: extra },
    ],
  };
  clientTails.push(`${table.name}:+${extra}B`);
  console.log(`client schema: ${table.name} client row ${dat.rowLength} > schema ${layout.rowLength}; appended ${extra} trailing byte(s)`);
}

const enums = referencedEnumerations(tables);
const enumerations = source.enumerations.filter((enumeration) => enums.has(enumeration.name));
for (const name of enums) {
  if (!enumerations.some((enumeration) => enumeration.name === name)) fail(`missing enumeration ${name}`);
}

const schema = {
  metadata: {
    game: "poe2",
    format: SCHEMA_FORMAT,
    source: SOURCE,
    sourceVersion: source.version,
    sourceCreatedAt: new Date(source.createdAt * 1000).toISOString(),
    sourceSha256: sha256(sourceRaw),
  },
  tables,
  enumerations,
};

fs.mkdirSync(OUT_DIR, { recursive: true });
const body = `${JSON.stringify(schema, null, 2)}\n`;
fs.writeFileSync(OUT_FILE, body);
fs.writeFileSync(
  MANIFEST,
  `${JSON.stringify(
    {
      file: "schema-poe2.json",
      sha256: sha256(Buffer.from(body)),
      source: SOURCE,
      sourceVersion: source.version,
      sourceCreatedAt: schema.metadata.sourceCreatedAt,
      sourceSha256: schema.metadata.sourceSha256,
      tables: tables.length,
      upstream: UPSTREAM_TABLES,
      derived: tables.length - UPSTREAM_TABLES,
      enumerations: enumerations.length,
      clientTails,
      generatedAt: new Date().toISOString(),
    },
    null,
    2,
  )}\n`,
);
console.log(`client schema: wrote ${tables.length} tables (${UPSTREAM_TABLES} upstream, ${tables.length - UPSTREAM_TABLES} derived)`);
