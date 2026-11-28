#!/usr/bin/env node
// Sensitivity and sanity report for one evaluate_map JSON.
//
// The model's score is a product of three axes. This script shows how much
// each axis contributes and how far the score moves when an axis or a
// reference is perturbed. It is a diagnostic, not an optimizer.
//
// Usage:
//   node tools/poe2/sensitivity.mjs [path/to/map-evaluation.json] [--strict]
//
// --strict exits 1 when the JSON has no score (hard gate failed or the model
// had no finite EHP margin), which is useful in a "must be comparable" gate.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const strict = args.includes("--strict");
const file = args.find((arg) => !arg.startsWith("--")) ??
  "builds/2026-11-28_weapon-set-eval/map-evaluation.json";

const raw = JSON.parse(readFileSync(resolve(file), "utf8"));
const m = raw.metrics ?? {};
const score = raw.score;
const dps = Number(m.dpsBoss);
const dpsRef = Number(m.dpsRef);
const rScore = m.rScore == null ? null : Number(m.rScore);
const tClear = Number(m.tClearMinutes);
const tClearRef = Number(m.tClearRefMinutes);

function scoreOf({ dps, dpsRef, rScore, tClear, tClearRef }) {
  if (![dps, dpsRef, rScore, tClear, tClearRef].every((v) => Number.isFinite(v) && v > 0)) {
    return null;
  }
  return (
    (1 / 3) * Math.log(dps / dpsRef) +
    (1 / 3) * Math.log(rScore) +
    (1 / 3) * Math.log(tClearRef / tClear)
  );
}

function axisShares({ dps, dpsRef, rScore, tClear, tClearRef }) {
  if (![dps, dpsRef, rScore, tClear, tClearRef].every((v) => Number.isFinite(v) && v > 0)) {
    return null;
  }
  const terms = [
    ["dps", (1 / 3) * Math.log(dps / dpsRef)],
    ["ehp", (1 / 3) * Math.log(rScore)],
    ["t_clear", (1 / 3) * Math.log(tClearRef / tClear)],
  ];
  const total = terms.reduce((sum, [, value]) => sum + Math.max(0, value), 0);
  if (total <= 0) return null;
  return Object.fromEntries(
    terms.map(([name, value]) => [name, Math.max(0, value) / total]),
  );
}

const base = { dps, dpsRef, rScore, tClear, tClearRef };
const baseScore = scoreOf(base);
const shares = axisShares(base);
const fmt = (value) => (value == null ? "n/a" : value.toFixed(3));
const pct = (value) => `${(value * 100).toFixed(1)}%`;

console.log(`file: ${file}`);
console.log(`verdict: ${raw.verdict ?? "?"}`);
console.log(`score: ${fmt(score)} (formula-only ${fmt(baseScore)})`);
console.log(`axes: DPS ${m.dpsBoss ?? "?"} / ref ${m.dpsRef ?? "?"}; ` +
  `R_score ${m.rScore ?? "?"}; T_clear ${m.tClearMinutes ?? "?"} / ref ${m.tClearRefMinutes ?? "?"}`);
if (shares) {
  console.log(`shares: dps ${pct(shares.dps)} ehp ${pct(shares.ehp)} t_clear ${pct(shares.t_clear)}`);
}

if (raw.sanityWarnings?.length) {
  console.log("\nsanity warnings from evaluate_map:");
  for (const warning of raw.sanityWarnings) console.log(`  - ${warning}`);
}

console.log("\nsensitivity (one axis at a time):");
const perturbations = [
  ["DPS_boss", "dps", [0.7, 1.3, 0.5, 1.5]],
  ["R_score", "rScore", [0.7, 1.3, 0.5, 1.5]],
  ["T_clear", "tClear", [0.7, 1.3, 0.5, 1.5]],
  ["DPS_ref", "dpsRef", [0.8, 1.2]],
  ["T_clear_ref", "tClearRef", [0.8, 1.2]],
];
for (const [label, key, factors] of perturbations) {
  const values = factors.map((factor) => {
    const next = { ...base, [key]: base[key] * factor };
    return scoreOf(next);
  });
  console.log(
    `  ${label}: ${values.map((value) => fmt(value)).join("  ")}` +
      `  (${factors.map((f) => `x${f}`).join(", ")})`,
  );
}

const warnings = [];
if (score == null) warnings.push("score is null: hard gate failed or no finite EHP margin");
if (shares && Math.max(...Object.values(shares)) > 0.8) {
  warnings.push(`one axis carries ${pct(Math.max(...Object.values(shares)))} of the result`);
}
if (warnings.length) {
  console.log("\nwarnings:");
  for (const warning of warnings) console.log(`  - ${warning}`);
}
if (strict && score == null) process.exit(1);
