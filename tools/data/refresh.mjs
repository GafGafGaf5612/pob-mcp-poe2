// Refresh the shared snapshots in tools/data and rewrite data/manifest.json.
//
//   node tools/data/refresh.mjs                 # every auto-refreshable file
//   node tools/data/refresh.mjs tree            # groups: tree gemlevels monster catalog trade rates
//   node tools/data/refresh.mjs --dry-run       # build, print, write nothing
//   node tools/data/refresh.mjs --verify        # rebuild and compare with the committed files
//   node tools/data/refresh.mjs --stamp gem_avail.json campaign_route.json
//
// What is auto-refreshable (source -> data):
//   tree330.json, tree330_stats.json, mast330.json   PoB TreeData/<tree>/tree.lua (luajit dumps)
//   gemlevels.json                                   PoB Data/Gems.lua + Data/Skills/*.lua
//   monster_dmg.json                                 PoB Data/Misc.lua
//   skill_catalog.json                               PoB Data/Gems.lua + Data/Skills/*.lua
//   trade_stats.json, trade_filters.json             pathofexile.com/api/trade/data/*
//   rates.json                                       poe.ninja (POE_LEAGUE or the stored league)
//
// Manual (the manifest records a check command / age limit):
//   shrines.json, pinnacle/    their own `check` (data_check runs it)
//   gem_avail.json, campaign_route.json   external exile-leveling snapshot; update by hand, then --stamp
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { DATA_DIR, MANIFEST, POB_CMD, POB_SRC, ROOT, TOOLS, loadManifest, pobInfo, sha256File, sha256Text } from "../lib/freshness.mjs";
import { buildGemlevels } from "./gen/gemlevels.mjs";
import { buildMonsterDamage } from "./gen/monster_dmg.mjs";

const argv = process.argv.slice(2);
const dryRun = argv.includes("--dry-run");
const verify = argv.includes("--verify");
const stampAt = argv.indexOf("--stamp");
const stampFiles = stampAt >= 0 ? argv.slice(stampAt + 1).filter((a) => !a.startsWith("--")) : [];
const positional = argv.filter((a, i) => !a.startsWith("--") && !(stampAt >= 0 && i > stampAt));
const requested = stampAt >= 0 ? [] : positional.length ? positional : ["all"];

const GROUPS = {
  tree: ["tree330.json", "tree330_stats.json", "mast330.json"],
  gemlevels: ["gemlevels.json"],
  monster: ["monster_dmg.json"],
  catalog: ["skill_catalog.json"],
  trade: ["trade_stats.json", "trade_filters.json"],
  rates: ["rates.json"],
};
for (const g of requested) if (g !== "all" && !GROUPS[g]) {
  console.error(`unknown group: ${g} (use ${Object.keys(GROUPS).join(", ")}, all)`);
  process.exit(2);
}
const selected = requested.includes("all") ? Object.keys(GROUPS).flatMap((g) => GROUPS[g]) : requested.flatMap((g) => GROUPS[g]);

const skillsDir = () => path.join(POB_SRC, "Data/Skills");
const skillSources = () =>
  ["Data/Gems.lua", ...fs.readdirSync(skillsDir()).filter((f) => f.endsWith(".lua")).sort().map((f) => `Data/Skills/${f}`)];

function treeRel() {
  const tree = pobInfo().treeVersion;
  if (!tree) throw new Error(`cannot detect the tree version (POB_PATH=${POB_SRC}); check .mcp.json`);
  const rel = `TreeData/${tree}/tree.lua`;
  if (!fs.existsSync(path.join(POB_SRC, rel))) throw new Error(`tree file not found: ${rel}`);
  return rel;
}

function luaDump(script, args) {
  const r = spawnSync(POB_CMD, [path.join(TOOLS, "data/gen", script), ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`${script}: ${r.error.message} (POB_CMD=${POB_CMD})`);
  if (r.status !== 0) throw new Error(`${script} failed (${r.status}): ${(r.stderr || r.stdout || "").trim().slice(0, 400)}`);
  const text = (r.stdout || "").replace(/^\uFEFF/, "").trim();
  JSON.parse(text);
  return text;
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { "User-Agent": "pob-mcp-tools/1.0" }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  const text = await res.text();
  JSON.parse(text);
  return text;
}

function storedLeague() {
  if (process.env.POE_LEAGUE) return process.env.POE_LEAGUE;
  return loadManifest()?.files?.["rates.json"]?.league || null;
}

function ratesUrlFor(league) {
  return `https://poe.ninja/poe1/api/economy/exchange/current/overview?league=${encodeURIComponent(league)}&type=Currency`;
}

let leaguesCache;
async function currentLeagues() {
  if (leaguesCache) return leaguesCache;
  const json = JSON.parse(await fetchText("https://www.pathofexile.com/api/trade/data/leagues"));
  leaguesCache = new Set((json.result || []).map((l) => l.id));
  return leaguesCache;
}

async function resolveLeague() {
  const candidate = storedLeague();
  if (!candidate) throw new Error("no league: run POE_LEAGUE=<league> node tools/data/refresh.mjs rates (get_leagues)");
  const leagues = await currentLeagues();
  if (!leagues.has(candidate)) {
    throw new Error(`league "${candidate}" is not in the current league list; available: ${[...leagues].slice(0, 8).join(", ")}. Set POE_LEAGUE=<league>`);
  }
  return candidate;
}

async function buildRates() {
  const league = await resolveLeague();
  const url = ratesUrlFor(league);
  const json = JSON.parse(await fetchText(url));
  const out = { _meta: { league, generatedAt: new Date().toISOString(), source: url } };
  for (const line of json.lines || []) {
    const id = String(line.id || "");
    const v = Number(line.primaryValue);
    // Shards report primaryValue 1 in this feed; omitting them is safer than a wrong rate.
    if (!/^[a-z0-9-]+$/.test(id) || !Number.isFinite(v) || v <= 0.001 || id.endsWith("-shard")) continue;
    out[id] = Math.round(v * 10000) / 10000;
  }
  if (!out.divine || !out.chaos) throw new Error("rates: divine/chaos missing from poe.ninja");
  return JSON.stringify(out, null, 1) + "\n";
}

const ENTRIES = {
  "tree330.json": {
    type: "pob",
    tree: true,
    generator: "node tools/data/refresh.mjs tree",
    sources: () => [treeRel()],
    build: () => luaDump("dump_tree.lua", [path.join(POB_SRC, treeRel())]),
  },
  "tree330_stats.json": {
    type: "pob",
    tree: true,
    generator: "node tools/data/refresh.mjs tree",
    sources: () => [treeRel()],
    build: () => luaDump("dump_tree_stats.lua", [path.join(POB_SRC, treeRel())]),
  },
  "mast330.json": {
    type: "pob",
    tree: true,
    generator: "node tools/data/refresh.mjs tree",
    sources: () => [treeRel()],
    build: () => luaDump("dump_mast.lua", [path.join(POB_SRC, treeRel())]),
  },
  "gemlevels.json": {
    type: "pob",
    generator: "node tools/data/refresh.mjs gemlevels",
    sources: skillSources,
    build: async () => JSON.stringify(buildGemlevels(POB_SRC)),
  },
  "monster_dmg.json": {
    type: "pob",
    generator: "node tools/data/refresh.mjs monster",
    sources: () => ["Data/Misc.lua"],
    build: async () => JSON.stringify(buildMonsterDamage(POB_SRC)),
  },
  "skill_catalog.json": {
    type: "pob",
    generator: "node tools/data/refresh.mjs catalog",
    sources: skillSources,
    build: async () => {
      const tmp = path.join(DATA_DIR, `.skill_catalog.${process.pid}.json`);
      try {
        const r = spawnSync(process.execPath, [path.join(TOOLS, "search/skill_catalog.mjs"), tmp], {
          encoding: "utf8",
          cwd: ROOT,
          maxBuffer: 64 * 1024 * 1024,
        });
        if (r.status !== 0) throw new Error(`skill_catalog.mjs failed: ${(r.stderr || r.stdout || "").trim().slice(0, 400)}`);
        return fs.readFileSync(tmp, "utf8");
      } finally {
        try { fs.unlinkSync(tmp); } catch { /* already gone */ }
      }
    },
  },
  "trade_stats.json": {
    type: "network",
    generator: "node tools/data/refresh.mjs trade",
    url: () => "https://www.pathofexile.com/api/trade/data/stats",
    maxAgeDays: 30,
    ageSeverity: "fail",
    build: async () => fetchText("https://www.pathofexile.com/api/trade/data/stats"),
  },
  "trade_filters.json": {
    type: "network",
    generator: "node tools/data/refresh.mjs trade",
    url: () => "https://www.pathofexile.com/api/trade/data/filters",
    maxAgeDays: 30,
    ageSeverity: "fail",
    build: async () => fetchText("https://www.pathofexile.com/api/trade/data/filters"),
  },
  "rates.json": {
    type: "network",
    generator: "node tools/data/refresh.mjs rates",
    url: () => ratesUrlFor(storedLeague() || "?"),
    maxAgeDays: 7,
    ageSeverity: "fail",
    league: true,
    build: buildRates,
  },
};

const EXTERNAL = {
  "gem_avail.json": "external exile-leveling snapshot (quests / vendors / gems); update tools/data/exile-leveling, re-derive, then --stamp",
  "campaign_route.json": "external exile-leveling snapshot (acts 1-10 route); update tools/data/exile-leveling, re-derive, then --stamp",
};

const SELF_CHECKED = {
  "shrines.json": "node tools/shrine/shrine_check.mjs check",
  pinnacle: "node tools/pinnacle/pinnacle.mjs check",
};

function atomicWrite(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

function diffPath(a, b, prefix = "") {
  if (canonical(a) === canonical(b)) return null;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return prefix || "(root)";
  if (!Array.isArray(a) && !Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (k === "generatedAt" || k === "_meta") continue;
      const d = diffPath(a[k], b[k], prefix ? `${prefix}.${k}` : k);
      if (d) return d;
    }
    return null;
  }
  return prefix || "(root)";
}

function entryFor(name, rec, text) {
  const now = new Date().toISOString();
  const entry = { type: rec.type, generatedAt: now, generator: rec.generator };
  if (rec.type === "pob") {
    entry.source = rec.sources();
    entry.sourceSha256 = Object.fromEntries(entry.source.map((rel) => [rel, sha256File(path.join(POB_SRC, rel))]));
  }
  if (rec.tree) entry.treeVersion = pobInfo().treeVersion;
  if (rec.url) {
    entry.url = rec.url();
    entry.maxAgeDays = rec.maxAgeDays;
    entry.ageSeverity = rec.ageSeverity;
  }
  if (rec.league) entry.league = storedLeague();
  entry.sha256 = sha256Text(text);
  return entry;
}

function baseManifest() {
  const old = loadManifest();
  const files = { ...(old?.files || {}) };
  for (const [name, note] of Object.entries(EXTERNAL)) {
    if (!files[name]) {
      const file = path.join(DATA_DIR, name);
      files[name] = {
        type: "external",
        generatedAt: fs.existsSync(file) ? fs.statSync(file).mtime.toISOString() : null,
        maxAgeDays: 365,
        ageSeverity: "warn",
        generator: null,
        note,
      };
    }
  }
  for (const [name, checker] of Object.entries(SELF_CHECKED)) {
    if (!files[name]) files[name] = { type: "self-checked", checker };
  }
  return files;
}

function stamp() {
  if (!stampFiles.length) throw new Error("--stamp needs at least one file name");
  const files = baseManifest();
  for (const name of stampFiles) {
    const file = path.join(DATA_DIR, name);
    if (!fs.existsSync(file)) throw new Error(`cannot stamp ${name}: file not found`);
    const prev = files[name] || { type: "external", maxAgeDays: 365, ageSeverity: "warn", generator: null };
    files[name] = { ...prev, generatedAt: fs.statSync(file).mtime.toISOString(), sha256: sha256File(file) };
    console.log(`stamped ${name} -> ${files[name].generatedAt}`);
  }
  writeManifest(files);
}

function writeManifest(files) {
  const info = pobInfo();
  const manifest = {
    schema: 1,
    updatedAt: new Date().toISOString(),
    pob: { version: info.version, treeVersion: info.treeVersion, src: info.src },
    files,
  };
  atomicWrite(MANIFEST, JSON.stringify(manifest, null, 1) + "\n");
  console.log(`manifest -> ${path.relative(ROOT, MANIFEST)}`);
}

async function main() {
  if (stampAt >= 0) return stamp();
  const files = baseManifest();
  let failed = 0;
  let diffs = 0;

  for (const name of selected) {
    const rec = ENTRIES[name];
    if (!rec) {
      console.error(`no refresh rule for ${name}`);
      failed++;
      continue;
    }
    try {
      const text = await rec.build();
      if (verify) {
        const file = path.join(DATA_DIR, name);
        if (!fs.existsSync(file)) {
          console.log(`[DIFF] ${name}: missing`);
          diffs++;
          continue;
        }
        const a = JSON.parse(fs.readFileSync(file, "utf8"));
        const b = JSON.parse(text);
        const d = diffPath(a, b);
        if (d) {
          console.log(`[DIFF] ${name}: ${d}`);
          diffs++;
        } else {
          console.log(`[OK]   ${name}: matches PoB/network source`);
        }
        continue;
      }
      if (dryRun) {
        console.log(`[dry]  ${name}: would write ${text.length} bytes`);
        continue;
      }
      atomicWrite(path.join(DATA_DIR, name), text);
      files[name] = entryFor(name, rec, text);
      console.log(`[ok]   ${name}: ${text.length} bytes`);
    } catch (e) {
      failed++;
      console.error(`[FAIL] ${name}: ${e.message}`);
    }
  }

  if (!verify && !dryRun) writeManifest(files);
  if (failed) process.exitCode = 1;
  if (diffs) process.exitCode = 1;
}

await main();
