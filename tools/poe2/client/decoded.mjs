// Read the decoded client tables written by scripts/generate-client-json.mjs.
//
//   import { loadTable } from "../tools/poe2/client/decoded.mjs";
//   const tags = loadTable("Tags");
//
// Rows keep raw client indices for row/foreignrow/enumrow columns; the table
// each index points at is in tools/data/poe2-client/schema/schema-poe2.json.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const ROOT = fileURLToPath(new URL("../../data/poe2-client/", import.meta.url));
const MANIFEST = path.join(ROOT, "decode-manifest.json");
const cache = new Map();
let manifest;

function loadManifest() {
  if (!manifest) manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  return manifest;
}

/** Decoded rows for one table (case-insensitive name), cached. */
export function loadTable(name) {
  const key = name.toLowerCase();
  if (cache.has(key)) return cache.get(key);
  const entry = loadManifest().tables.find((table) => table.name.toLowerCase() === key);
  if (!entry) throw new Error(`no decoded table ${name}; run: node scripts/generate-client-json.mjs`);
  const rows = JSON.parse(gunzipSync(fs.readFileSync(path.join(ROOT, "json", entry.file))).toString("utf8"));
  cache.set(key, rows);
  return rows;
}

/** Manifest entry for one table. */
export function tableInfo(name) {
  const key = name.toLowerCase();
  return loadManifest().tables.find((table) => table.name.toLowerCase() === key) ?? null;
}
