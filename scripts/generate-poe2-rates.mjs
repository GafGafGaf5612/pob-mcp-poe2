#!/usr/bin/env node
// Snapshot the PoE2 poe.ninja economy feed into tools/data/rates_poe2.json.
//
//   node scripts/generate-poe2-rates.mjs
//
// The feed quotes every currency in its primary currency (divine); this file is
// written in chaos units, like the PoE1 tools/data/rates.json:
//
//   chaosPerUnit(x) = unitsPerPrimary(chaos) / unitsPerPrimary(x)
//
// It is a dated live snapshot, not a deterministic file, so there is no --check.
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { PoeNinjaClient } from "../build/services/poeNinjaClient.js";

const LEAGUE = process.env.POE2_LEAGUE || "Forbidden Rites";
const OUT = path.resolve("tools", "data", "rates_poe2.json");
const BASE = "https://poe.ninja/poe2/api/economy/exchange/current";

function fail(message) {
  console.error(`generate-poe2-rates: ${message}`);
  process.exit(1);
}

const client = new PoeNinjaClient({ cacheTTL: 0 });
let overview;
try {
  overview = await client.getEconomyOverview(LEAGUE);
} catch (error) {
  fail(`poe.ninja feed failed for ${LEAGUE}: ${error.message}`);
}

const chaosLine = overview.lines.find((line) => line.id === overview.secondary);
if (overview.secondary !== "chaos") {
  fail(`feed secondary is ${overview.secondary}, expected chaos`);
}
if (!chaosLine || !(chaosLine.unitsPerPrimary > 0)) {
  fail(`feed has no usable ${overview.secondary} line`);
}
const chaosPerPrimary = chaosLine.unitsPerPrimary;
const rates = {};
for (const line of overview.lines) {
  if (!line.id || !(line.unitsPerPrimary > 0)) continue;
  rates[line.id] = Number((chaosPerPrimary / line.unitsPerPrimary).toFixed(4));
}
rates[overview.secondary] = 1;
rates[overview.primary] = Number(chaosPerPrimary.toFixed(4));

const sorted = Object.fromEntries(Object.entries(rates).sort(([a], [b]) => a.localeCompare(b)));
const output = {
  _meta: {
    league: LEAGUE,
    generatedAt: new Date().toISOString(),
    source: `${BASE}/overview?league=${encodeURIComponent(LEAGUE)}&type=Currency`,
    primary: overview.primary,
    secondary: overview.secondary,
  },
  ...sorted,
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(output, null, 2)}\n`);
console.log(
  `poe2 rates: wrote rates_poe2.json (league ${LEAGUE}, 1 ${overview.primary} = ${rates[overview.primary]} ${overview.secondary}, ${Object.keys(sorted).length} currencies)`,
);
