#!/usr/bin/env node
// Snapshot the curated PoE2 client tables from Steam Bundles2.
//
//   node scripts/generate-client-tables.mjs [--check] [--client <root>] [--out <dir>]
//
// The game install is opened read-only. Only the listed English data tables
// are copied; localized copies under data/balance/<language>/ are ignored.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { openClient } from "../tools/poe2/client/bundle.mjs";

const TABLES = [
  "data/balance/baseitemtypes.datc64",
  "data/balance/mods.datc64",
  "data/balance/stats.datc64",
  "data/balance/tags.datc64",
  "data/balance/worldareas.datc64",
  "data/balance/monsterresistances.datc64",
  "data/balance/monstertypes.datc64",
  "data/balance/monstervarieties.datc64",
  "data/balance/defaultmonsterstats.datc64",
  "data/balance/monstermapdifficulty.datc64",
  "data/balance/monstermapbossdifficulty.datc64",
  "data/balance/skillgems.datc64",
  "data/balance/supportgems.datc64",
];

const args = process.argv.slice(2);
const flags = new Map();
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--check") flags.set("check", true);
  else if (args[i] === "--client" || args[i] === "--out") {
    if (!args[i + 1]) throw new Error(`${args[i]} requires a value`);
    flags.set(args[i].slice(2), args[i + 1]);
    i++;
  } else {
    throw new Error(`unknown argument: ${args[i]}`);
  }
}

const gameRoot = flags.get("client") || process.env.POE2_CLIENT || "D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2";
const outDir = path.resolve(flags.get("out") || "tools/data/poe2-client");
const manifestPath = path.join(outDir, "manifest.json");
const checkOnly = flags.get("check") === true;
const hash = (data) => createHash("sha256").update(data).digest("hex");

const client = await openClient({ gameRoot });
const indexRaw = fs.readFileSync(path.join(gameRoot, "Bundles2", "_.index.bin"));
const indexSha256 = hash(indexRaw);
const tables = [];
for (const tablePath of TABLES) {
  const data = client.readFile(tablePath);
  tables.push({
    path: tablePath,
    file: path.basename(tablePath),
    size: data.length,
    sha256: hash(data),
    data,
  });
}

const manifest = {
  game: "poe2",
  source: "Steam Bundles2",
  clientRoot: gameRoot,
  indexSha256,
  tables: tables.map(({ data, ...entry }) => entry),
};

if (checkOnly) {
  if (!fs.existsSync(manifestPath)) throw new Error(`missing ${manifestPath}; run without --check first`);
  const current = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (current.indexSha256 !== indexSha256) throw new Error("client index changed; regenerate the client tables");
  if (current.tables.length !== manifest.tables.length) throw new Error("table count changed; regenerate");
  for (let i = 0; i < manifest.tables.length; i++) {
    const expected = current.tables[i];
    const actual = manifest.tables[i];
    if (expected.path !== actual.path || expected.size !== actual.size || expected.sha256 !== actual.sha256) {
      throw new Error(`client table changed: ${actual.path}`);
    }
  }
  console.log(`client tables: up to date (${manifest.tables.length} tables)`);
} else {
  fs.mkdirSync(outDir, { recursive: true });
  for (const table of manifest.tables) {
    const data = tables.find((entry) => entry.path === table.path).data;
    fs.writeFileSync(path.join(outDir, table.file), data);
    console.log(`${table.file}\t${table.size}\t${table.sha256}`);
  }
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`client tables: wrote ${manifest.tables.length} tables to ${outDir}`);
}
