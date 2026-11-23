#!/usr/bin/env node
/*
 * sync.mjs — copy the pinnacle-boss snapshot from a task folder into
 * tools/data/pinnacle and write meta.json (versions, hashes, counts).
 *
 * Usage:
 *   node tools/pinnacle/sync.mjs
 *   node tools/pinnacle/sync.mjs --from builds/2026-11-22_pinnacle-boss-db
 *
 * The task folder remains the evidence source (REPORT.md, scripts, raw logs).
 * This tool only packages the compact JSON/CSV needed by pinnacle.mjs.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ROOT, TOOLS } from "../lib/paths.mjs";

const args = process.argv.slice(2);
function arg(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}
const sourceRel = arg("--from", "builds/2026-11-22_pinnacle-boss-db");
const source = path.resolve(ROOT, sourceRel);
const outDir = path.join(TOOLS, "data", "pinnacle");
if (!fs.existsSync(source)) throw new Error(`source task folder not found: ${source}`);

const FILES = [
  "pinnacle.json",
  "burst.json",
  "summary.json",
  "attack_table.json",
  "pob_preset_damage.json",
  "pinnacle_model.json",
  "validation.csv",
  "client_manifest.json",
  "bosses_all.json",
  "bossbar_only.csv",
  "pob_boss_skills.json",
];
const OPTIONAL = ["COLUMNS.md"];

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
function csvRows(file) {
  return fs.readFileSync(file, "utf8").trim().split(/\r?\n/).slice(1);
}

fs.mkdirSync(outDir, { recursive: true });
const copied = [];
for (const name of FILES.concat(OPTIONAL)) {
  const src = path.join(source, "data", name);
  if (!fs.existsSync(src)) {
    if (OPTIONAL.includes(name)) continue;
    throw new Error(`missing source file: ${src}`);
  }
  const dst = path.join(outDir, name);
  fs.copyFileSync(src, dst);
  copied.push(name);
}

const clientManifest = readJson(path.join(source, "data", "client_manifest.json"));
const pinnacle = readJson(path.join(outDir, "pinnacle.json"));
const burst = readJson(path.join(outDir, "burst.json"));
const attacks = readJson(path.join(outDir, "attack_table.json"));
const validation = csvRows(path.join(outDir, "validation.csv"));
const exact = validation.filter(line => line.trim().endsWith(",exact")).length;

let bossesAll = [];
try {
  bossesAll = readJson(path.join(outDir, "bosses_all.json")).bosses || [];
} catch { /* optional */ }
const bossbars = bossesAll.filter(b => b.bossBar === true);
const withHp = bossbars.filter(b => b.hp != null);

// PoB source hashes, so `check` can tell whether the presets changed.
const mcpPath = path.join(ROOT, ".mcp.json");
let pob = { root: null, bossSkillsSha256: null, configOptionsSha256: null };
if (fs.existsSync(mcpPath)) {
  const mcp = readJson(mcpPath);
  const src = (mcp.mcpServers?.pob?.env || {}).POB_PATH;
  if (src && fs.existsSync(src)) {
    const bossSkills = path.join(src, "Data", "BossSkills.lua");
    const configOptions = path.join(src, "Modules", "ConfigOptions.lua");
    pob = {
      root: src,
      bossSkillsSha256: fs.existsSync(bossSkills) ? sha256(bossSkills) : null,
      configOptionsSha256: fs.existsSync(configOptions) ? sha256(configOptions) : null,
    };
  }
}

// Live client fingerprint (best effort; the recorded path may be from another machine).
const indexFromManifest = clientManifest.source || null;
let index = null;
if (indexFromManifest && fs.existsSync(indexFromManifest)) {
  const st = fs.statSync(indexFromManifest);
  index = {
    path: indexFromManifest,
    bytes: st.size,
    mtime: st.mtime.toISOString(),
  };
}

const files = {};
for (const name of copied) {
  const file = path.join(outDir, name);
  files[name] = { sha256: sha256(file), bytes: fs.statSync(file).size };
}

const meta = {
  schema: 1,
  gameVersion: clientManifest.clientBuild || null,
  dataBuiltAt: clientManifest.generatedAt || null,
  syncedAt: new Date().toISOString(),
  sourceTask: sourceRel.replace(/\\/g, "/"),
  sourceReport: `${sourceRel.replace(/\\/g, "/")}/REPORT.md`,
  counts: {
    encounters: pinnacle.encounters.length,
    variants: pinnacle.encounters.reduce((n, e) => n + (e.base ? 1 : 0) + (e.uber ? 1 : 0), 0),
    attacks: attacks.rows?.length ?? null,
    attackSummaries: attacks.summary?.length ?? null,
    validation: validation.length,
    validationExact: exact,
    bossesAll: bossesAll.length,
    bossbars: bossbars.length,
    bossbarsWithHp: withHp.length,
  },
  validation: { rows: validation.length, exact },
  pob,
  client: {
    source: indexFromManifest,
    index,
    files: clientManifest.files || [],
    formula: clientManifest.formula || null,
  },
  files,
};
fs.writeFileSync(path.join(outDir, "meta.json"), JSON.stringify(meta, null, 2) + "\n");

console.log(`synced ${copied.length} files -> ${outDir}`);
console.log(`game ${meta.gameVersion}; data built ${meta.dataBuiltAt}; ${meta.counts.encounters} encounters / ${meta.counts.variants} variants`);
console.log(`validation ${exact}/${validation.length} exact; bossbars ${bossbars.length}, with HP ${withHp.length}`);
console.log(`PoB BossSkills sha256: ${pob.bossSkillsSha256 || "not found"}`);
console.log(`client index: ${index ? `${index.bytes} bytes, ${index.mtime}` : "not found on this machine"}`);
