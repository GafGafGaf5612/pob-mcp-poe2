import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { resolve } from "node:path";
import { openClient } from "../../tools/poe2/client/bundle.mjs";
import { columnSize, loadSchema, tableLayout, DERIVED_TABLES } from "../../tools/poe2/client/schema.mjs";
import { readDat, decodeTable } from "../../tools/poe2/client/datc64.mjs";

const gameRoot = process.env.POE2_CLIENT || "D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2";
const { index, readFile, paths } = await openClient({ gameRoot });
assert.ok(index.fileCount > 4_000_000, `file count ${index.fileCount}`);
assert.ok(index.bundleFiles.length > 20_000, `bundle count ${index.bundleFiles.length}`);
assert.ok(paths.includes("data/balance/baseitemtypes.datc64"));
const data = readFile("data/balance/baseitemtypes.datc64");
assert.equal(data.length, 3_077_473);
assert.equal(
  createHash("sha256").update(data).digest("hex"),
  "337b191557a8be6e67de7689d766a6f716d82329bf0657d50fda2b6e37c299e2",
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
assert.equal(tableLayout(base).rowLength, 365);
assert.equal(schema.tables.filter((t) => t.origin === "derived").length, 2);
const schemaCheck = spawnSync(process.execPath, [resolve("scripts/generate-client-schema.mjs"), "--check"], {
  encoding: "utf8",
});
assert.equal(schemaCheck.status, 0, schemaCheck.stderr);
assert.match(schemaCheck.stdout, /client schema: up to date \(13 tables\)/);
console.log("PASS client schema: 13 tables, BaseItemTypes 365 bytes (schema matches client row)");

const readSnapshot = (file) => fs.readFileSync(`tools/data/poe2-client/${file}`);
const tagsDat = readDat(readSnapshot("tags.datc64"), { name: "Tags" });
assert.equal(tagsDat.rowCount, 1364);
assert.equal(tagsDat.rowLength, 44);
const tags = decodeTable(tagsDat, tableLayout(schema.tables.find((t) => t.name === "Tags")));
assert.equal(tags.rows[0].Id, "default");
assert.equal(tags.rows[0].HASH32, 422118271);

const mmd = decodeTable(
  readDat(readSnapshot("monstermapdifficulty.datc64"), { name: "MonsterMapDifficulty" }),
  tableLayout(DERIVED_TABLES.find((t) => t.name === "MonsterMapDifficulty")),
);
assert.equal(mmd.rows[0].MapLevel, 66);
assert.equal(mmd.rows[0].StatsKey1, 2375);

const stats = decodeTable(
  readDat(readSnapshot("stats.datc64"), { name: "Stats" }),
  tableLayout(schema.tables.find((t) => t.name === "Stats")),
);
assert.equal(stats.rows[2375].Id, "map_hidden_monster_life_+%_final");
assert.equal(stats.rows[2376].Id, "map_hidden_monster_damage_+%_final");

const mv = decodeTable(
  readDat(readSnapshot("monstervarieties.datc64"), { name: "MonsterVarieties" }),
  tableLayout(schema.tables.find((t) => t.name === "MonsterVarieties")),
);
const monkey = mv.rows.find((r) => r.Id === "Metadata/Monsters/Monkeys/MonkeyJungle");
assert.equal(monkey.Name, "Feral Primate");
assert.equal(monkey.LifeMultiplier, 65);
assert.equal(monkey.DamageMultiplier, 65);

const wa = decodeTable(
  readDat(readSnapshot("worldareas.datc64"), { name: "WorldAreas" }),
  tableLayout(schema.tables.find((t) => t.name === "WorldAreas")),
);
const hideout = wa.rows.find((r) => r.Id === "PersonalHideout");
assert.equal(hideout.AreaLevel, 1);
assert.equal(hideout.IsMapArea, false);
console.log("PASS client datc64: Tags, map difficulty, Stats ids, MonsterVarieties, WorldAreas");

const jsonCheck = spawnSync(process.execPath, [resolve("scripts/generate-client-json.mjs"), "--check"], {
  encoding: "utf8",
});
assert.equal(jsonCheck.status, 0, jsonCheck.stderr);
assert.match(jsonCheck.stdout, /client json: up to date \(13 tables\)/);

const { loadTable } = await import("../../tools/poe2/client/decoded.mjs");
assert.equal(loadTable("Tags")[0].Id, "default");
assert.equal(loadTable("MonsterMapDifficulty")[0].MapLevel, 66);
assert.equal(loadTable("MonsterVarieties").length, 3465);
console.log("PASS client json: 13 tables decoded");

// Array elements keep their own stride: a Tags row must resolve to real tags,
// not to repeated "default" (the 4-byte-stride bug).
const bit = decodeTable(
  readDat(readSnapshot("baseitemtypes.datc64"), { name: "BaseItemTypes" }),
  tableLayout(schema.tables.find((t) => t.name === "BaseItemTypes")),
);
const socketCurrency = bit.rows.find((r) => r.Id === "Metadata/Items/Currency/CurrencyAddSkillGemSocket5");
assert.deepEqual(
  socketCurrency.Tags.map((index) => tags.rows[index].Id),
  ["socket_currency", "rare_socket_currency", "jewellers_orb"],
);

// Unnamed schema columns must not collapse into one "null" key.
const unnamed = Object.keys(wa.rows[390]).filter((key) => key.startsWith("_unnamed_"));
assert.ok(unnamed.length > 1, `unnamed keys: ${unnamed.length}`);

// Offsets 0..7 point into the 8-byte marker, not payload: must throw.
const brokenTags = Buffer.from(readSnapshot("tags.datc64"));
brokenTags.writeUInt32LE(0, 4);
assert.throws(
  () =>
    decodeTable(
      readDat(brokenTags, { name: "Tags-broken" }),
      tableLayout(schema.tables.find((t) => t.name === "Tags")),
    ),
  /string offset 0/,
);
const brokenTypes = Buffer.from(readSnapshot("monstertypes.datc64"));
brokenTypes.writeUInt32LE(0, 4 + 29 + 8); // MonsterResistances array offset -> 0
assert.throws(
  () =>
    decodeTable(
      readDat(brokenTypes, { name: "MonsterTypes-broken" }),
      tableLayout(schema.tables.find((t) => t.name === "MonsterTypes")),
    ),
  /outside variable section/,
);
console.log("PASS client datc64 guards: array stride, unnamed keys, offset bounds");
