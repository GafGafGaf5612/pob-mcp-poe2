// Shared-data freshness gate for tools/data (see tools/data/README.md).
//
// Every shared snapshot (tree dumps, gem tables, monster damage, trade dictionaries, rates) has an
// entry in tools/data/manifest.json: where it came from, the hash of every source file at build time,
// the tree version, and the generator command. This module checks an entry against the live PoB
// source before a tool uses the file.
//
//   verifyData(name)          called by data()/readData() in lib/paths.mjs; throws when stale
//   checkData(name)           one result, never throws
//   verifyAll()               every manifest entry + every *.json in tools/data
//
// Environment:
//   POB_DATA_ALLOW_STALE=1    downgrade FAIL to a warning (old reports only; say so in the report)
//   POB_DATA_STRICT=1         downgrade WARN to a failure (CI / final acceptance)
//   POB_DATA_QUIET=1          no warnings on stderr
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const TOOLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ROOT = path.resolve(TOOLS, "..");
export const DATA_DIR = path.join(TOOLS, "data");
export const MANIFEST = path.join(DATA_DIR, "manifest.json");

const mcp = JSON.parse(fs.readFileSync(path.join(ROOT, ".mcp.json"), "utf8"));
const pobEnv = mcp.mcpServers?.pob?.env ?? {};
const fallbackSrc = path.join(process.env.HOME || process.env.USERPROFILE || "", "Library/Application Support/PathOfBuildingMac/src");
export const POB_SRC = path.resolve(process.env.POB_PATH || process.env.POB_SRC || pobEnv.POB_PATH || fallbackSrc);
const bundledLua = path.join(TOOLS, "luajit", process.platform === "win32" ? "luajit.exe" : "luajit");
export const POB_CMD = process.env.POB_CMD || pobEnv.POB_CMD || (fs.existsSync(bundledLua) ? bundledLua : "luajit");

const ALLOW = process.env.POB_DATA_ALLOW_STALE === "1";
const STRICT = process.env.POB_DATA_STRICT === "1";
const QUIET = process.env.POB_DATA_QUIET === "1";

let manifestCache;
let pobCache;
const resultCache = new Map();
const warned = new Set();

export function sha256File(file) {
  try {
    return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
}

export function sha256Text(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

export function loadManifest() {
  if (manifestCache !== undefined) return manifestCache;
  if (!fs.existsSync(MANIFEST)) return (manifestCache = null);
  try {
    manifestCache = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  } catch (e) {
    manifestCache = { error: e.message, files: {} };
  }
  return manifestCache;
}

export function pobInfo() {
  if (pobCache) return pobCache;
  let version = null;
  let treeVersion = null;
  try {
    const xml = fs.readFileSync(path.join(POB_SRC, "..", "manifest.xml"), "utf8");
    version = (xml.match(/<Version number="([^"]+)"/) || [])[1] || null;
  } catch { /* no PoB install */ }
  try {
    const text = fs.readFileSync(path.join(POB_SRC, "GameVersions.lua"), "utf8");
    const list = text.match(/treeVersionList\s*=\s*\{([\s\S]*?)\}/);
    if (list) {
      const versions = [...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
      treeVersion = versions[versions.length - 1] || null;
    }
  } catch { /* no PoB install */ }
  return (pobCache = { version, treeVersion, src: POB_SRC });
}

const fixFor = (rec) => (rec && rec.generator) || "node tools/data/refresh.mjs";

/**
 * Check one shared data file. Never throws.
 * @returns {{name:string,status:string,level:"ok"|"warn"|"fail",detail:string,fix:string|null}}
 */
export function checkData(name) {
  const file = path.join(DATA_DIR, name);
  const manifest = loadManifest();
  if (!manifest) {
    return { name, status: "UNVERIFIED", level: "warn", detail: "tools/data/manifest.json is missing", fix: "node tools/data/refresh.mjs" };
  }
  if (manifest.error) {
    return { name, status: "UNVERIFIED", level: "warn", detail: `manifest.json is invalid: ${manifest.error}`, fix: "fix tools/data/manifest.json" };
  }
  const rec = manifest.files?.[name];
  if (!rec) {
    return { name, status: "UNVERIFIED", level: "warn", detail: "no manifest entry (provenance unknown)", fix: "add it to tools/data/refresh.mjs and re-run refresh" };
  }
  if (rec.type === "self-checked") {
    return { name, status: "SELF", level: "ok", detail: rec.checker || "checked by its own module", fix: rec.checker || null };
  }
  if (!fs.existsSync(file)) {
    return { name, status: "MISSING", level: "fail", detail: `file not found: ${path.relative(ROOT, file)}`, fix: fixFor(rec) };
  }

  if (rec.type === "external") {
    const days = (Date.now() - fs.statSync(file).mtimeMs) / 86400000;
    const max = rec.maxAgeDays ?? 365;
    if (days > max) {
      return {
        name,
        status: "OLD",
        level: rec.ageSeverity === "fail" ? "fail" : "warn",
        detail: `${days.toFixed(0)} days old (max ${max}); external snapshot`,
        fix: rec.note || "update the snapshot and re-run refresh --stamp",
      };
    }
    return { name, status: "OK", level: "ok", detail: `external snapshot, ${days.toFixed(0)} days old`, fix: null };
  }

  if (rec.sha256 && sha256File(file) !== rec.sha256) {
    return { name, status: "EDITED", level: "fail", detail: "file hash differs from the manifest (hand edit or an old generator)", fix: fixFor(rec) };
  }

  if (Array.isArray(rec.source) && rec.source.length) {
    const missing = rec.source.filter((rel) => !fs.existsSync(path.join(POB_SRC, rel)));
    if (missing.length) {
      return { name, status: "STALE", level: "fail", detail: `source missing: ${missing[0]} (POB_PATH=${POB_SRC})`, fix: fixFor(rec) };
    }
    const changed = rec.source.filter((rel) => {
      const want = rec.sourceSha256?.[rel];
      return want && sha256File(path.join(POB_SRC, rel)) !== want;
    });
    if (changed.length) {
      return { name, status: "STALE", level: "fail", detail: `source changed: ${changed.slice(0, 3).join(", ")}${changed.length > 3 ? " …" : ""}`, fix: fixFor(rec) };
    }
  }

  if (rec.treeVersion) {
    const live = pobInfo().treeVersion;
    if (live && live !== rec.treeVersion) {
      return { name, status: "STALE", level: "fail", detail: `generated for tree ${rec.treeVersion}, PoB has ${live}`, fix: fixFor(rec) };
    }
  }

  if (rec.maxAgeDays && rec.generatedAt) {
    const days = (Date.now() - Date.parse(rec.generatedAt)) / 86400000;
    if (Number.isFinite(days) && days > rec.maxAgeDays) {
      return {
        name,
        status: "OLD",
        level: rec.ageSeverity === "fail" ? "fail" : "warn",
        detail: `${days.toFixed(0)} days old (max ${rec.maxAgeDays}); last built ${rec.generatedAt}`,
        fix: fixFor(rec),
      };
    }
  }

  return { name, status: "OK", level: "ok", detail: rec.generator ? `generated ${rec.generatedAt || "?"}` : "tracked", fix: null };
}

/** Called by data() / readData(): stale shared data must never be used silently. */
export function verifyData(name) {
  if (resultCache.has(name)) {
    const cached = resultCache.get(name);
    if (cached.level === "fail" && !ALLOW) throw new Error(formatError(cached));
    if (cached.level === "warn" && STRICT && !ALLOW) throw new Error(formatError(cached));
    return cached;
  }
  const r = checkData(name);
  resultCache.set(name, r);
  if (r.level === "fail") {
    if (!ALLOW) throw new Error(formatError(r));
    if (!QUIET && !warned.has(name)) {
      warned.add(name);
      process.stderr.write(`\n[data] ${name}: ${r.status} — ${r.detail}. Using it anyway (POB_DATA_ALLOW_STALE=1).\n`);
    }
    return r;
  }
  if (r.level === "warn") {
    if (STRICT) throw new Error(formatError(r));
    if (!QUIET && !warned.has(name)) {
      warned.add(name);
      process.stderr.write(`\n[data] ${name}: ${r.status} — ${r.detail}. Fix: ${r.fix}\n`);
    }
  }
  return r;
}

function formatError(r) {
  return `[data] ${r.name}: ${r.status} — ${r.detail}. Fix: ${r.fix || "node tools/data/refresh.mjs"}` +
    (ALLOW ? "" : " (POB_DATA_ALLOW_STALE=1 uses it anyway; say so in the report)");
}

/** Every manifest entry plus every top-level *.json in tools/data. */
export function verifyAll() {
  const names = new Set(Object.keys(loadManifest()?.files || {}));
  if (fs.existsSync(DATA_DIR)) {
    for (const f of fs.readdirSync(DATA_DIR)) {
      if (!f.endsWith(".json") || f === "manifest.json") continue;
      names.add(f);
    }
  }
  const out = [];
  for (const name of [...names].sort()) {
    try {
      out.push(checkData(name));
    } catch (e) {
      out.push({ name, status: "ERROR", level: "fail", detail: e.message, fix: "fix tools/data/refresh.mjs" });
    }
  }
  return out;
}

export function resetCache() {
  resultCache.clear();
  warned.clear();
  manifestCache = undefined;
  pobCache = undefined;
}
