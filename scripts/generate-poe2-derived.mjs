#!/usr/bin/env node
// Write the remaining §4.3 data: tree05.json, gems_poe2.json, monster_dmg_poe2.json.
//
//   node scripts/generate-poe2-derived.mjs          # write
//   node scripts/generate-poe2-derived.mjs --check  # compare, no writes
//
// The tree and gems come from the committed generated snapshots
// (src/data/*.generated.ts, built to build/data/*.generated.js); the monster
// table comes from PoB2 Data/Misc.lua. All three are deterministic.
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { createHash } from "node:crypto";
import { TREE05 } from "../build/data/tree05.generated.js";
import { TREE10 } from "../build/data/tree10.generated.js";
import { GEMS05 } from "../build/data/gems05.generated.js";

const { resolveConfiguredPoBLayout } = await import("../build/utils/pobLayout.js").catch((error) => {
  console.error(`generate-poe2-derived: cannot load build/utils/pobLayout.js (${error.code ?? error.message}). Run: npm run build`);
  process.exit(1);
});

const OUT = path.resolve("tools", "data");
const MANIFEST = path.join(OUT, "poe2-derived.manifest.json");
const checkOnly = process.argv.includes("--check");
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

function fail(message) {
  console.error(`generate-poe2-derived: ${message}`);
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

function luaNumbers(source, name) {
  const body = source.match(new RegExp(`${name}\\s*=\\s*\\{([^}]*)\\}`))?.[1];
  if (!body) fail(`Data/Misc.lua has no ${name}`);
  return body
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .map(Number)
    .filter(Number.isFinite);
}

const miscPath = path.join(root, "Data", "Misc.lua");
const misc = fs.readFileSync(miscPath, "utf8");
const lifeAll = luaNumbers(misc, "monsterLifeTable");
const damageAll = luaNumbers(misc, "monsterDamageTable");
if (lifeAll.length < 100 || damageAll.length < 100) {
  fail(`monster tables have ${lifeAll.length}/${damageAll.length} levels, expected at least 100`);
}
const life = lifeAll.slice(0, 100);
const damage = damageAll.slice(0, 100);

const sockets = Object.values(TREE05.nodes)
  .filter((node) => node.isJewelSocket)
  .map((node) => node.id);
const sockets10 = Object.values(TREE10.nodes)
  .filter((node) => node.isJewelSocket)
  .map((node) => node.id);
const meta = { source: null, pobVersion: layout.version ?? null };

const files = [
  {
    file: "tree05.json",
    value: {
      _meta: { ...meta, source: "TreeData/0_5/tree.lua", nodeCount: Object.keys(TREE05.nodes).length, socketCount: sockets.length },
      nodes: TREE05.nodes,
      classes: TREE05.classes,
      groups: TREE05.groups,
      sockets,
    },
    summary: `tree=${Object.keys(TREE05.nodes).length}/${sockets.length} sockets`,
  },
  {
    file: "tree10.json",
    value: {
      _meta: { ...meta, source: "TreeData/1_0/tree.lua", nodeCount: Object.keys(TREE10.nodes).length, socketCount: sockets10.length },
      nodes: TREE10.nodes,
      classes: TREE10.classes,
      groups: TREE10.groups,
      sockets: sockets10,
    },
    summary: `tree10=${Object.keys(TREE10.nodes).length}/${sockets10.length} sockets`,
  },
  {
    file: "gems_poe2.json",
    value: {
      _meta: { ...meta, source: "Data/Gems.lua", count: Object.keys(GEMS05).length },
      gems: GEMS05,
    },
    summary: `gems=${Object.keys(GEMS05).length}`,
  },
  {
    file: "monster_dmg_poe2.json",
    value: {
      _meta: { ...meta, source: "Data/Misc.lua", levels: 100 },
      damage,
      life,
    },
    summary: "monster=100 levels",
  },
];

const hashFile = (file) =>
  sha256(Buffer.from(fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n")));

const sources = {
  "src/data/tree05.generated.ts": hashFile(path.resolve("src/data/tree05.generated.ts")),
  "src/data/tree10.generated.ts": hashFile(path.resolve("src/data/tree10.generated.ts")),
  "src/data/gems05.generated.ts": hashFile(path.resolve("src/data/gems05.generated.ts")),
  "build/data/tree05.generated.js": hashFile(path.resolve("build/data/tree05.generated.js")),
  "build/data/tree10.generated.js": hashFile(path.resolve("build/data/tree10.generated.js")),
  "build/data/gems05.generated.js": hashFile(path.resolve("build/data/gems05.generated.js")),
  "TreeData/0_5/tree.lua": hashFile(path.join(root, "TreeData", "0_5", "tree.lua")),
  "TreeData/1_0/tree.lua": hashFile(path.join(root, "TreeData", "1_0", "tree.lua")),
  "Data/Gems.lua": hashFile(path.join(root, "Data", "Gems.lua")),
  "Data/Misc.lua": hashFile(miscPath),
};

const bodies = new Map();
for (const entry of files) {
  bodies.set(entry.file, `${JSON.stringify(entry.value)}\n`);
}

if (checkOnly) {
  if (!fs.existsSync(MANIFEST)) fail(`missing ${MANIFEST}; run without --check`);
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  for (const entry of files) {
    const file = path.join(OUT, entry.file);
    if (!fs.existsSync(file)) fail(`missing ${file}`);
    const expected = bodies.get(entry.file);
    const committed = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
    if (committed !== expected) fail(`${entry.file} changed; run without --check`);
    const recorded = manifest.outputs?.[entry.file];
    if (!recorded) fail(`manifest has no ${entry.file}`);
    if (recorded.sha256 !== sha256(Buffer.from(expected))) fail(`${entry.file} hash mismatch`);
    if (recorded.bytes !== Buffer.byteLength(expected)) fail(`${entry.file} size mismatch`);
  }
  for (const [file, hash] of Object.entries(sources)) {
    if (manifest.sources?.[file] !== hash) fail(`${file} changed; run without --check`);
  }
  if (manifest.pobVersion && layout.version && manifest.pobVersion !== layout.version) {
    fail(`PoB2 version ${layout.version} changed from ${manifest.pobVersion}; run without --check`);
  }
  console.log(`poe2 derived: up to date (${files.length} files)`);
  process.exit(0);
}

fs.mkdirSync(OUT, { recursive: true });
const outputs = {};
const parts = [];
for (const entry of files) {
  const body = bodies.get(entry.file);
  fs.writeFileSync(path.join(OUT, entry.file), body);
  outputs[entry.file] = {
    bytes: Buffer.byteLength(body),
    sha256: sha256(Buffer.from(body)),
  };
  parts.push(entry.summary);
}

fs.writeFileSync(
  MANIFEST,
  `${JSON.stringify(
    {
      game: "poe2",
      pobVersion: layout.version ?? null,
      generatedAt: new Date().toISOString(),
      sources,
      outputs,
    },
    null,
    2,
  )}\n`,
);

console.log(`poe2 derived: wrote ${files.length} files (${parts.join(", ")})`);
for (const entry of files) {
  const output = outputs[entry.file];
  console.log(`  ${entry.file}  ${output.bytes} bytes  ${output.sha256}`);
}
