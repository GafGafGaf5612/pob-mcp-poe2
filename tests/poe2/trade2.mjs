import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
import { TradeApiClient } from "../../build/services/tradeClient.js";
import { TradeQueryBuilder } from "../../build/services/tradeQueryBuilder.js";
import { itemListingToPobText } from "../../build/services/itemParser.js";
import { PoeNinjaClient } from "../../build/services/poeNinjaClient.js";
import { PoBLuaApiClient } from "../../build/pobLuaBridge.js";

const logDir = resolve("builds/2026-11-23_poe2-port/logs");
mkdirSync(logDir, { recursive: true });
const logFile = join(logDir, "trade2.log");
const log = (message) => {
  console.log(message);
  appendFileSync(logFile, message + "\n");
};

const sessionFile = resolve(".poe-session.env");
let session = process.env.POE_SESSION_ID ?? "";
if (!session && existsSync(sessionFile)) {
  session = readFileSync(sessionFile, "utf8").match(/^\s*POE_SESSION_ID\s*=\s*(.+)\s*$/m)?.[1]?.trim() ?? "";
}
if (!session) {
  log("SKIP: POE_SESSION_ID is not configured (trade2 live gate)");
  process.exit(0);
}
process.env.POE_SESSION_ID = session;

const league = process.env.POE2_LEAGUE || "Forbidden Rites";
const trade = new TradeApiClient({ requestsPerSecond: 3 });
const query = new TradeQueryBuilder()
  .withType("body armour")
  .withOnlineStatus("online")
  .withPriceRange(undefined, 5)
  .withStats([{ id: "pseudo.pseudo_total_life", min: 60 }])
  .withSort("price", "asc")
  .build();

const search = await trade.searchItems(league, query);
log(`search: total=${search.total} league=${league}`);
assert.ok(search.result?.length > 0, "trade2 search returned no results");

const listings = await trade.fetchItems([search.result[0]], search.id);
const item = listings[0]?.item;
assert.ok(item, "trade2 fetch returned no item");
const text = itemListingToPobText(item);
writeFileSync(join(logDir, "trade2-item.txt"), text, "utf8");
log(`item: ${item.rarity} ${item.typeLine ?? item.baseType} (${text.split("\n").length} lines)`);

const root = process.env.POB2_ROOT || join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
if (!existsSync(root)) {
  log(`SKIP: PoB2 install not found: ${root}`);
  process.exit(0);
}

const client = new PoBLuaApiClient({
  cwd: root,
  cmd: process.env.POB_CMD || "E:\\pob-mcp\\tools\\luajit\\luajit.exe",
  args: [resolve("lua/vanilla_stdio_bridge.lua")],
  env: { POB_GAME: "poe2", POB2_ROOT: root },
  timeoutMs: 180000,
});

try {
  await client.start();
  const parsed = await client.parseItem(text);
  assert.deepEqual(parsed.unparsed ?? [], [], `converted item has unparsed lines: ${JSON.stringify(parsed.unparsed)}`);

  await client.newBuild({ className: "Witch", ascendancy: "Infernalist" });
  await client.setLevel(90);
  const before = await client.getStats(["Life"]);
  await client.addItem(text, "Body Armour");
  const after = await client.getStats(["Life"]);
  log(`import: Life ${before.Life} -> ${after.Life}`);
  assert.ok(after.Life > before.Life, "imported body armour did not change maximum Life");

  const ninja = new PoeNinjaClient();
  const economy = await ninja.getEconomyOverview(league);
  const converted = await ninja.convert(1, economy.primary, economy.secondary, league);
  log(`economy: primary=${economy.primary} secondary=${economy.secondary} 1 ${economy.primary} = ${converted.toFixed(4)} ${economy.secondary}`);
  assert.ok(Number.isFinite(converted) && converted > 0, "economy conversion failed");
  log("PASS trade2");
} finally {
  await client.stop().catch(() => {});
}
