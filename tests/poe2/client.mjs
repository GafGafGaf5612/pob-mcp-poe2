import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { resolve } from "node:path";
import { openClient } from "../../tools/poe2/client/bundle.mjs";
import { columnSize, loadSchema, tableLayout, DERIVED_TABLES } from "../../tools/poe2/client/schema.mjs";

const gameRoot = process.env.POE2_CLIENT || "D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2";
const { index, readFile, paths } = await openClient({ gameRoot });
assert.ok(index.fileCount > 4_000_000, `file count ${index.fileCount}`);
assert.ok(index.bundleFiles.length > 60_000, `bundle count ${index.bundleFiles.length}`);
assert.ok(paths.includes("data/balance/baseitemtypes.datc64"));
const data = readFile("data/balance/baseitemtypes.datc64");
assert.equal(data.length, 2_828_102);
assert.equal(
  createHash("sha256").update(data).digest("hex"),
  "4773e9295ef988a709bcbd1b8274b9e90d1d23d01a9fa0f437cb2c2494860be7",
);
console.log(`PASS client: ${index.fileCount} files, ${index.bundleFiles.length} bundles, baseitemtypes ${data.length} bytes`);

const cli = resolve("tools/poe2/client/bundle_reader.mjs");
const found = spawnSync(process.execPath, [cli, "find", "baseitemtypes.datc64", "--client", gameRoot], {
  encoding: "utf8",
});
assert.equal(found.status, 0, found.stderr);
assert.match(found.stdout, /data\/balance\/baseitemtypes\.datc64/);
console.log("PASS client CLI: find baseitemtypes.datc64");

const generator = resolve("scripts/generate-client-tables.mjs");
const check = spawnSync(process.execPath, [generator, "--check", "--client", gameRoot], { encoding: "utf8" });
assert.equal(check.status, 0, check.stderr);
assert.match(check.stdout, /client tables: up to date/);
console.log("PASS client tables: up to date");

assert.equal(columnSize({ type: "enumrow", array: false, interval: false }), 4);
assert.equal(columnSize({ type: "row", array: false, interval: false }), 8);
assert.equal(columnSize({ type: "foreignrow", array: false, interval: false }), 16);
assert.equal(columnSize({ type: "i32", array: false, interval: true }), 8);
assert.equal(columnSize({ type: "foreignrow", array: true, interval: false }), 16);

const schema = loadSchema();
assert.equal(schema.metadata.sourceVersion, 7);
assert.equal(schema.tables.length, 13);
const base = schema.tables.find((t) => t.name === "BaseItemTypes");
assert.equal(tableLayout(base).rowLength, 360);
assert.equal(schema.tables.filter((t) => t.origin === "derived").length, 2);
const schemaCheck = spawnSync(process.execPath, [resolve("scripts/generate-client-schema.mjs"), "--check"], {
  encoding: "utf8",
});
assert.equal(schemaCheck.status, 0, schemaCheck.stderr);
assert.match(schemaCheck.stdout, /client schema: up to date \(13 tables\)/);
console.log("PASS client schema: 13 tables, BaseItemTypes 360 bytes");
