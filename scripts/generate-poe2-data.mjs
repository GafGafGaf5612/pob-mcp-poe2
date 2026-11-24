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

function fail(message) {
  console.error(`generate-poe2-data: ${message}`);
  process.exit(1);
}

const layout = resolveConfiguredPoBLayout();
if (layout.game !== "poe2") fail("the configured engine is not PoE2");
const root = layout.root ?? layout.src;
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

const baseNames = listLua(path.join(dataDir, "Bases"));
const uniqueNames = listLua(path.join(dataDir, "Uniques"));
if (baseNames.length < 20) fail(`only ${baseNames.length} base files`);
if (uniqueNames.length < 20) fail(`only ${uniqueNames.length} unique files`);
for (const name of MOD_FILES) {
  if (!fs.existsSync(path.join(dataDir, `${name}.lua`))) fail(`missing Data/${name}.lua`);
}

const outputs = [
  {
    mode: "bases",
    file: "bases_poe2.json",
    inputs: baseNames.map((name) => `Data/Bases/${name}`),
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
    sourceHashes[file] = sha256(fs.readFileSync(path.join(root, file)));
  }
}

if (checkOnly) {
  if (!fs.existsSync(MANIFEST)) fail(`missing ${MANIFEST}; run without --check`);
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  for (const output of outputs) {
    const dumped = dumps.get(output.mode);
    const committed = path.join(OUT, output.file);
    if (!fs.existsSync(committed)) fail(`missing ${committed}`);
    const expected = Buffer.concat([dumped.body, Buffer.from("\n")]);
    if (!expected.equals(fs.readFileSync(committed))) fail(`${output.file} changed; run without --check`);
    const entry = manifest.outputs?.[output.file];
    if (!entry) fail(`manifest has no ${output.file}`);
    if (entry.sha256 !== sha256(expected)) fail(`${output.file} hash mismatch`);
    if (entry.bytes !== expected.length) fail(`${output.file} size mismatch`);
  }
  for (const [file, hash] of Object.entries(sourceHashes)) {
    if (manifest.sources?.[file] !== hash) fail(`${file} changed; run without --check`);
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
          files: listLua(path.join(dataDir, "Uniques", "Special")).length,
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
