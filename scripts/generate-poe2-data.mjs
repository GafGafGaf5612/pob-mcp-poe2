#!/usr/bin/env node
// Generate tools/data/{bases,uniques,mods}_poe2.json from the installed PoB2.
//
//   node scripts/generate-poe2-data.mjs          # write
//   node scripts/generate-poe2-data.mjs --check  # re-dump and compare, no writes
//
// The JSON is byte-stable (the Lua encoder sorts keys and marks arrays), so
// --check compares bytes and source hashes, not just parsed values.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { createHash } from "node:crypto";

const { resolveConfiguredPoBLayout } = await import("../build/utils/pobLayout.js").catch((error) => {
  console.error(`generate-poe2-data: cannot load build/utils/pobLayout.js (${error.code ?? error.message}). Run: npm run build`);
  process.exit(1);
});

const OUT = path.resolve("tools", "data");
const MANIFEST = path.join(OUT, "poe2-data.manifest.json");
const MOD_FILES = ["ModItem", "ModRunes", "ModCharm", "ModFlask", "Essence", "LiquidEmotions"];
const DUMPER = path.resolve("scripts", "dump-poe2-data.lua");
const checkOnly = process.argv.includes("--check");
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const hashFile = (file) => sha256(Buffer.from(fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n")));

function fail(message) {
  console.error(`generate-poe2-data: ${message}`);
  process.exit(1);
}

let layout;
try {
  layout = resolveConfiguredPoBLayout();
} catch (error) {
  fail(`cannot resolve the PoB2 install: ${error.message}`);
}
if (layout.game !== "poe2") fail("the configured engine is not PoE2");
const root = layout.src ?? layout.root;
const dataDir = path.join(root, "Data");
if (!fs.existsSync(dataDir)) fail(`missing ${dataDir}`);

const windowsLua = "E:\\pob-mcp\\tools\\luajit\\luajit.exe";
const lua =
  process.env.POB_CMD ||
  (process.platform === "win32" && fs.existsSync(windowsLua) ? windowsLua : "luajit");

const listLua = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".lua"))
    .map((entry) => entry.name)
    .sort();

// PoB2 loads a fixed list of base files (`itemTypes` in Modules/Data.lua).
// Data/Bases/traptool.lua is not in that list and is not part of the game data
// PoB2 sees, so it is not dumped.
const dataLua = fs.readFileSync(path.join(root, "Modules", "Data.lua"), "utf8");
const itemTypesBlock = dataLua.match(/local itemTypes = \{([\s\S]*?)\n\}/);
if (!itemTypesBlock) fail("cannot find the itemTypes list in Modules/Data.lua");
const baseNames = [...itemTypesBlock[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
if (baseNames.length < 20) fail(`only ${baseNames.length} item types in Modules/Data.lua`);
for (const name of baseNames) {
  if (!fs.existsSync(path.join(dataDir, "Bases", `${name}.lua`))) fail(`missing Data/Bases/${name}.lua`);
}

const uniqueNames = listLua(path.join(dataDir, "Uniques"));
if (uniqueNames.length < 20) fail(`only ${uniqueNames.length} unique files`);
for (const name of MOD_FILES) {
  if (!fs.existsSync(path.join(dataDir, `${name}.lua`))) fail(`missing Data/${name}.lua`);
}

const specialNames = listLua(path.join(dataDir, "Uniques", "Special"));

const outputs = [
  {
    mode: "bases",
    file: "bases_poe2.json",
    inputs: baseNames.map((name) => `Data/Bases/${name}.lua`),
  },
  {
    mode: "uniques",
    file: "uniques_poe2.json",
    inputs: uniqueNames.map((name) => `Data/Uniques/${name}`),
  },
  {
    mode: "mods",
    file: "mods_poe2.json",
    inputs: MOD_FILES.map((name) => `Data/${name}.lua`),
  },
];

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "poe2-data-"));
process.on("exit", () => fs.rmSync(tempDir, { recursive: true, force: true }));
const dumps = new Map();

for (const output of outputs) {
  const outPath = path.join(tempDir, output.file);
  const args = [DUMPER, output.mode, outPath, root, ...output.inputs.map((file) => path.join(root, file))];
  const run = spawnSync(lua, args, {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, POB2_ROOT: root },
  });
  if (run.error) fail(`cannot run ${lua}: ${run.error.message}`);
  if (run.status !== 0) fail(`${output.mode} dump failed (${run.status}): ${run.stderr || run.stdout}`);
  const summary = (run.stdout.match(new RegExp(`${output.mode}=([0-9/]+)`)) ?? [])[1];
  if (!summary) fail(`${output.mode} dump printed no summary: ${run.stdout}`);
  const body = fs.readFileSync(outPath);
  dumps.set(output.mode, { body, summary });
}

const sourceHashes = {};
for (const output of outputs) {
  for (const file of output.inputs) {
    sourceHashes[file] = hashFile(path.join(root, file));
  }
}
const specialSources = {};
for (const name of specialNames) {
  specialSources[`Data/Uniques/Special/${name}`] = hashFile(
    path.join(dataDir, "Uniques", "Special", name),
  );
}

if (checkOnly) {
  if (!fs.existsSync(MANIFEST)) fail(`missing ${MANIFEST}; run without --check`);
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  for (const output of outputs) {
    const dumped = dumps.get(output.mode);
    const committed = path.join(OUT, output.file);
    if (!fs.existsSync(committed)) fail(`missing ${committed}`);
    const expected = Buffer.concat([dumped.body, Buffer.from("\n")]);
    const committedText = fs.readFileSync(committed, "utf8").replace(/\r\n/g, "\n");
    if (committedText !== expected.toString("utf8")) fail(`${output.file} changed; run without --check`);
    const entry = manifest.outputs?.[output.file];
    if (!entry) fail(`manifest has no ${output.file}`);
    if (entry.sha256 !== sha256(expected)) fail(`${output.file} hash mismatch`);
    if (entry.bytes !== expected.length) fail(`${output.file} size mismatch`);
  }
  for (const [file, hash] of Object.entries(sourceHashes)) {
    if (manifest.sources?.[file] !== hash) fail(`${file} changed; run without --check`);
  }
  if (manifest.pobVersion && layout.version && manifest.pobVersion !== layout.version) {
    fail(`PoB2 version ${layout.version} changed from ${manifest.pobVersion}; run without --check`);
  }
  for (const [file, hash] of Object.entries(manifest.skipped?.["Data/Uniques/Special"]?.sources ?? {})) {
    if (hashFile(path.join(root, file)) !== hash) fail(`${file} changed; run without --check`);
  }
  console.log(`poe2 data: up to date (${outputs.length} files)`);
  process.exit(0);
}

fs.mkdirSync(OUT, { recursive: true });
const manifestOutputs = {};
for (const output of outputs) {
  const dumped = dumps.get(output.mode);
  const body = Buffer.concat([dumped.body, Buffer.from("\n")]);
  fs.writeFileSync(path.join(OUT, output.file), body);
  const entry = {
    bytes: body.length,
    sha256: sha256(body),
  };
  if (output.mode === "uniques") {
    const [files, blocks] = dumped.summary.split("/").map(Number);
    entry.files = files;
    entry.blocks = blocks;
  } else {
    entry.count = Number(dumped.summary);
  }
  manifestOutputs[output.file] = entry;
}

fs.writeFileSync(
  MANIFEST,
  `${JSON.stringify(
    {
      game: "poe2",
      pobVersion: layout.version ?? null,
      generatedAt: new Date().toISOString(),
      sources: sourceHashes,
      outputs: manifestOutputs,
      skipped: {
        "Data/Uniques/Special": {
          files: specialNames.length,
          sources: specialSources,
          reason: "programmatic uniques; need data.itemMods, data.gems and treeData",
        },
      },
    },
    null,
    2,
  )}\n`,
);

const summary = outputs
  .map((output) => {
    const entry = manifestOutputs[output.file];
    return output.mode === "uniques"
      ? `uniques=${entry.files}/${entry.blocks}`
      : `${output.mode}=${entry.count}`;
  })
  .join(", ");
console.log(`poe2 data: wrote ${outputs.length} files (${summary})`);
for (const output of outputs) {
  const entry = manifestOutputs[output.file];
  console.log(`  ${output.file}  ${entry.bytes} bytes  ${entry.sha256}`);
}
