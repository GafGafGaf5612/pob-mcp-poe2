// Live trade2 band: a slot must resolve to 4-20 real lots and a 4th-cheapest price.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const sessionFile = resolve(".poe-session.env");
let session = process.env.POE_SESSION_ID ?? "";
if (!session && existsSync(sessionFile)) {
  session = readFileSync(sessionFile, "utf8").match(/^\s*POE_SESSION_ID\s*=\s*(.+)\s*$/m)?.[1]?.trim() ?? "";
}
if (!session) {
  console.log("SKIP bands: POE_SESSION_ID is not configured");
  process.exit(0);
}
if (process.env.POE2_LIVE_TRADE !== "1") {
  console.log("SKIP bands: set POE2_LIVE_TRADE=1 to run the live trade gate");
  process.exit(0);
}
process.env.POE_SESSION_ID = session;

const { TradeApiClient } = await import("../../build/services/tradeClient.js");
const { loadPoe2Rates } = await import("../../build/services/poe2Rates.js");
const { findBand, bandRequestForSlot, slotCategory } = await import(
  "../../build/services/poe2TradeBands.js"
);

assert.equal(slotCategory("Body Armour"), "body armour");
assert.equal(slotCategory("Ring 1"), "ring");
assert.equal(slotCategory("Weapon 1"), null);
assert.equal(bandRequestForSlot("Weapon 1", "budget", {}), null);
const weaponRequest = bandRequestForSlot("Weapon 1", "budget", { baseType: "Expert Dualstring Bow" });
assert.equal(weaponRequest.baseType, "Expert Dualstring Bow");
assert.equal(weaponRequest.dpsMin, undefined);

const league = process.env.POE2_LEAGUE ?? "Forbidden Rites";
const trade = new TradeApiClient({ requestsPerSecond: 1, minTimeMs: 5000 });
const band = await findBand(trade, league, loadPoe2Rates(), {
  slot: "Body Armour",
  category: "body armour",
  lifeMin: 60,
  resMin: 60,
});

assert.ok(band.total >= 4, `band total ${band.total}`);
assert.ok(band.fetched >= 1, `fetched ${band.fetched}`);
assert.notEqual(band.fourthCheapestExalted, null);
assert.ok(band.lots.every((lot) => lot.chaos > 0 && lot.exalted > 0));
assert.match(band.searchUrl, /\/trade2\/search\/poe2\//);
assert.ok(["ok", "weak", "broad"].includes(band.band));
assert.ok(band.medianExalted > 0);
console.log(
  `PASS bands: ${band.total} lots, 4th ${band.fourthCheapestExalted.toFixed(2)} ex, median ${band.medianExalted.toFixed(2)} ex, band ${band.band}`,
);
