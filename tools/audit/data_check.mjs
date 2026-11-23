#!/usr/bin/env node
// Check every shared snapshot in tools/data against data/manifest.json, the installed PoB source
// and the live network sources. Also runs the two self-checked modules (pinnacle, shrine).
//
//   node tools/audit/data_check.mjs [--json] [--strict] [--no-modules] [--quiet]
//
// Exit code 1 on any FAIL (or any WARN with --strict).
// After a PoB update: node tools/data/refresh.mjs && node tools/audit/data_check.mjs
import path from "node:path";
import { spawnSync } from "node:child_process";
import { MANIFEST, POB_SRC, ROOT, TOOLS, loadManifest, pobInfo, verifyAll } from "../lib/freshness.mjs";

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const strict = args.includes("--strict");
const quiet = args.includes("--quiet");
const noModules = args.includes("--no-modules");

const MODULES = [
  { name: "pinnacle data", script: path.join(TOOLS, "pinnacle", "pinnacle.mjs") },
  { name: "shrine data", script: path.join(TOOLS, "shrine", "shrine_check.mjs") },
];

function runModule(m) {
  const r = spawnSync(process.execPath, [m.script, "check", "--json"], { encoding: "utf8", cwd: ROOT, maxBuffer: 32 * 1024 * 1024 });
  let parsed = null;
  try { parsed = JSON.parse(r.stdout); } catch { /* keep the exit code */ }
  if (parsed) {
    return {
      name: m.name,
      status: parsed.failures ? "FAIL" : "OK",
      level: parsed.failures ? "fail" : parsed.warnings ? "warn" : "ok",
      detail: `${parsed.failures || 0} failures, ${parsed.warnings || 0} warnings`,
    };
  }
  return {
    name: m.name,
    status: r.status === 0 ? "OK" : "FAIL",
    level: r.status === 0 ? "ok" : "fail",
    detail: (r.stderr || r.stdout || `exit ${r.status}`).trim().split(/\r?\n/).slice(-3).join(" | ").slice(0, 300),
  };
}

const info = pobInfo();
const manifest = loadManifest();
const manifestRows = [];
if (!manifest) {
  manifestRows.push({ name: "manifest.json", status: "MISSING", level: "fail", detail: "tools/data/manifest.json is missing", fix: "node tools/data/refresh.mjs" });
} else if (manifest.error) {
  manifestRows.push({ name: "manifest.json", status: "INVALID", level: "fail", detail: manifest.error, fix: "fix tools/data/manifest.json" });
}
const rows = [
  ...manifestRows,
  ...verifyAll().map((r) => ({
    name: r.name,
    status: r.status,
    // data() only warns for an unregistered file (bootstrap); the checker is strict about provenance.
    level: r.status === "UNVERIFIED" ? "fail" : r.level,
    detail: r.detail,
    fix: r.level === "ok" && r.status !== "UNVERIFIED" ? null : r.fix,
  })),
];
const modules = noModules ? [] : MODULES.map(runModule);
const failures = rows.filter((r) => r.level === "fail").length + modules.filter((m) => m.level === "fail").length;
const warnings = rows.filter((r) => r.level === "warn").length + modules.filter((m) => m.level === "warn").length;
const ok = failures === 0 && (!strict || warnings === 0);

if (asJson) {
  console.log(JSON.stringify({ ok, strict, pob: info, manifest: { path: MANIFEST, updatedAt: manifest?.updatedAt || null }, files: rows, modules, failures, warnings }, null, 2));
} else {
  if (!quiet) {
    console.log(`\nShared data check — PoB ${info.version || "?"}, tree ${info.treeVersion || "?"} (${POB_SRC})`);
    const manifestLabel = !manifest ? "MISSING — run node tools/data/refresh.mjs" : manifest.error ? `INVALID — ${manifest.error}` : `updated ${manifest.updatedAt || "?"}`;
    console.log(`Manifest: ${manifestLabel}\n`);
    for (const r of rows) {
      console.log(`[${r.status.padEnd(10)}] ${r.name.padEnd(26)} ${r.detail}`);
      if (r.fix) console.log(`${"".padEnd(13)}fix: ${r.fix}`);
    }
    for (const m of modules) {
      console.log(`[${m.status.padEnd(10)}] ${m.name.padEnd(26)} ${m.detail}`);
    }
  }
  console.log(`\nResult: ${ok ? "PASS" : "FAIL"} (${failures} failures, ${warnings} warnings${strict ? ", strict" : ""})`);
}

process.exit(ok ? 0 : 1);
