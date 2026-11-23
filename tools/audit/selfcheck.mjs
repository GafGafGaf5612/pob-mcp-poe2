#!/usr/bin/env node
// One command to run after a PoB / league update: shared data, module data and (optionally) a build.
//
//   node tools/audit/selfcheck.mjs                       # data + pinnacle + shrine + craft_base
//   node tools/audit/selfcheck.mjs --build builds/2026-11-22_x/FINAL.xml
//   node tools/audit/selfcheck.mjs --strict --json
//
// The data part is data_check.mjs; the build part is checklist + points_check + sockets_check + cfg_check.
import path from "node:path";
import { spawnSync } from "node:child_process";
import { TOOLS, pobInfo } from "../lib/freshness.mjs";

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const strict = args.includes("--strict");
const buildAt = args.indexOf("--build");
const build = buildAt >= 0 ? args[buildAt + 1] : null;
if (buildAt >= 0 && !build) {
  console.error("--build needs a path");
  process.exit(2);
}

function run(script, extra = [], timeout = 180_000) {
  const r = spawnSync(process.execPath, [path.join(TOOLS, script), ...extra], {
    encoding: "utf8",
    cwd: process.cwd(),
    timeout,
    maxBuffer: 64 * 1024 * 1024,
  });
  const out = `${r.stdout || ""}${r.stderr || ""}`.trim();
  return {
    ok: r.status === 0 && !r.error,
    code: r.status,
    detail: r.error ? r.error.message : out.split(/\r?\n/).filter(Boolean).slice(-2).join(" | ").slice(0, 400),
  };
}

const rows = [];
const dataArgs = ["--json", ...(strict ? ["--strict"] : [])];
const dataRun = spawnSync(process.execPath, [path.join(TOOLS, "audit/data_check.mjs"), ...dataArgs], {
  encoding: "utf8",
  cwd: process.cwd(),
  maxBuffer: 64 * 1024 * 1024,
});
let dataJson = null;
try { dataJson = JSON.parse(dataRun.stdout); } catch { /* reported below */ }
if (dataJson) {
  for (const f of dataJson.files) rows.push({ name: `data: ${f.name}`, ok: f.level !== "fail", level: f.level, detail: `${f.status} — ${f.detail}` });
  for (const m of dataJson.modules) rows.push({ name: m.name, ok: m.level !== "fail", level: m.level, detail: m.detail });
} else {
  rows.push({ name: "shared data", ok: false, level: "fail", detail: "data_check.mjs did not return JSON" });
}
const craft = run("trade/craft_base.mjs", ["check"]);
rows.push({ name: "craft_base", ok: craft.ok, level: craft.ok ? "ok" : "fail", detail: craft.detail });

if (build) {
  const checks = [
    ["audit/checklist.mjs", [build]],
    ["audit/points_check.mjs", [build]],
    ["audit/sockets_check.mjs", [build]],
    ["audit/cfg_check.mjs", [build]],
  ];
  for (const [script, extra] of checks) {
    const r = run(script, extra);
    rows.push({ name: path.basename(script, ".mjs"), ok: r.ok, level: r.ok ? "ok" : "fail", detail: r.detail });
  }
}

const failures = rows.filter((r) => r.level === "fail").length;
const warnings = rows.filter((r) => r.level === "warn").length;
const ok = failures === 0 && (!strict || warnings === 0);

if (asJson) {
  console.log(JSON.stringify({ ok, pob: pobInfo(), build, strict, rows, failures, warnings }, null, 2));
} else {
  console.log(`\nSelf check — PoB ${pobInfo().version || "?"}, tree ${pobInfo().treeVersion || "?"}${build ? `, build ${build}` : ""}\n`);
  for (const r of rows) {
    const level = r.level === "fail" ? "FAIL" : r.level === "warn" ? "WARN" : "OK";
    console.log(`[${level}] ${r.name.padEnd(34)} ${r.detail}`);
  }
  console.log(`\nResult: ${ok ? "PASS" : "FAIL"} (${failures} failures, ${warnings} warnings${strict ? ", strict" : ""})`);
}
process.exit(ok ? 0 : 1);
