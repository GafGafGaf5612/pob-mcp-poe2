// Live PoE2 budget build: the same real bands, no PoE1 chaos tiers.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const sessionFile = resolve(".poe-session.env");
let session = process.env.POE_SESSION_ID ?? "";
if (!session && existsSync(sessionFile)) {
  session = readFileSync(sessionFile, "utf8").match(/^\s*POE_SESSION_ID\s*=\s*(.+)\s*$/m)?.[1]?.trim() ?? "";
}
if (!session) {
  console.log("SKIP budget: POE_SESSION_ID is not configured");
  process.exit(0);
}
if (process.env.POE2_LIVE_TRADE !== "1") {
  console.log("SKIP budget: set POE2_LIVE_TRADE=1 to run the live trade gate");
  process.exit(0);
}
process.env.POE_SESSION_ID = session;
process.env.POB_GAME = "poe2";

// The previous live test may have used the 3-request/5-s account window.
await new Promise((resolve) => setTimeout(resolve, 5000));

const { BuildService } = await import("../../build/services/buildService.js");
const { TradeApiClient } = await import("../../build/services/tradeClient.js");
const { handleCreateBudgetBuild } = await import(
  "../../build/handlers/advancedOptimizationHandlers.js"
);

const response = await handleCreateBudgetBuild(
  {
    buildService: new BuildService("builds/2026-11-23_poe2-port/reference"),
    pobDirectory: "builds/2026-11-23_poe2-port/reference",
    getLuaClient: () => null,
    ensureLuaClient: async () => {},
    tradeClient: new TradeApiClient({ requestsPerSecond: 1, minTimeMs: 5000 }),
  },
  "reference.xml",
  "league-start",
  "Forbidden Rites",
);
const text = response.content[0].text;

assert.match(text, /=== PoE2 budget build: reference\.xml ===/);
assert.match(text, /Rate snapshot: 1 divine = /);
assert.match(text, /4th lot: /);
assert.match(text, /Total \(priced slots, 4th lots\): /);
assert.doesNotMatch(text, /Tabula Rasa/);
assert.doesNotMatch(text, /< 50 Chaos Orbs/);
assert.doesNotMatch(text, /notSupported/);

console.log("PASS budget: real bands, no PoE1 tiers");
