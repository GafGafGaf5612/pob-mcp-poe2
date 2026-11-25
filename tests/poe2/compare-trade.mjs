// Live compare_trade_items: fetch two real lots, then compare them.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const sessionFile = resolve(".poe-session.env");
let session = process.env.POE_SESSION_ID ?? "";
if (!session && existsSync(sessionFile)) {
  session = readFileSync(sessionFile, "utf8").match(/^\s*POE_SESSION_ID\s*=\s*(.+)\s*$/m)?.[1]?.trim() ?? "";
}
if (!session) {
  console.log("SKIP compare-trade: POE_SESSION_ID is not configured");
  process.exit(0);
}
if (process.env.POE2_LIVE_TRADE !== "1") {
  console.log("SKIP compare-trade: set POE2_LIVE_TRADE=1 to run the live trade gate");
  process.exit(0);
}
process.env.POE_SESSION_ID = session;

const { TradeApiClient } = await import("../../build/services/tradeClient.js");
const { TradeQueryBuilder } = await import("../../build/services/tradeQueryBuilder.js");
const { handleCompareTradeItems } = await import("../../build/handlers/tradeHandlers.js");

const trade = new TradeApiClient({ requestsPerSecond: 1, minTimeMs: 5000 });
const query = new TradeQueryBuilder()
  .withType("body armour")
  .withOnlineStatus("online")
  .withPriceRange(undefined, 5)
  .withStats([{ id: "pseudo.pseudo_total_life", min: 60 }])
  .withSort("price", "asc")
  .build();

const search = await trade.searchItems("Forbidden Rites", query);
assert.ok((search.result ?? []).length >= 2, `search returned ${search.result?.length ?? 0} ids`);
const itemIds = search.result.slice(0, 2);

const response = await handleCompareTradeItems(
  { tradeClient: trade },
  { item_ids: itemIds, search_id: search.id, build_context: { life_needed: 500 } },
);
const text = response.content[0].text;
assert.match(text, /=== Item Comparison \(2\) ===/);
assert.match(text, /Price:/);
console.log("PASS compare-trade: two real lots compared");
