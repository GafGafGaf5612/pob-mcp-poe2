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
if (process.env.POE2_LIVE_TRADE !== "1") {
  log("SKIP: POE2_LIVE_TRADE is not 1 (trade2 live gate)");
  process.exit(0);
}
process.env.POE_SESSION_ID = session;

const league = process.env.POE2_LEAGUE || "Forbidden Rites";
const trade = new TradeApiClient({ requestsPerSecond: 1, minTimeMs: 5000 });

const leagues = await trade.getLeagues();
assert.ok(leagues.result.some((entry) => entry.id === league), `league ${league} missing from trade2 leagues`);
log(`leagues: ${leagues.result.length}, ${league} present`);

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

// The live market changes: a listing may carry a 0.5.5h mod that PoB2 0.23.1
// cannot parse yet. Take the first listing whose converted text parses cleanly.
const candidates = await trade.fetchItems(search.result.slice(0, 10), search.id);
assert.ok(candidates.length > 0, "trade2 fetch returned no items");
const firstItem = candidates[0]?.item;
assert.ok(firstItem, "trade2 fetch returned no item");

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

  let item = null;
  let text = null;
  const skipped = [];
  for (const listing of candidates) {
    if (!listing.item) continue;
    const candidateText = itemListingToPobText(listing.item);
    const parsed = await client.parseItem(candidateText);
    if ((parsed.unparsed ?? []).length === 0) {
      item = listing.item;
      text = candidateText;
      break;
    }
    skipped.push({ id: listing.item.id, unparsed: parsed.unparsed });
  }
  assert.ok(item, `no listing parsed cleanly among ${candidates.length}: ${JSON.stringify(skipped)}`);
  writeFileSync(join(logDir, "trade2-item.txt"), text, "utf8");
  writeFileSync(join(logDir, "trade2-item.json"), JSON.stringify(item, null, 2), "utf8");
  log(`item: ${item.rarity} ${item.typeLine ?? item.baseType} (${text.split("\n").length} lines, skipped ${skipped.length})`);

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
  assert.notEqual(converted, 1, "primary and secondary rates are identical; feed/per-currency mapping is wrong");

  // A runed lot: the converter must emit the Rune line and PoB2 must parse the
  // rune. Other 0.5.5h mods may be unknown to PoB2 0.23.1; that is logged, not fatal.
  await new Promise((resolve) => setTimeout(resolve, 2500));
  const runeQuery = new TradeQueryBuilder()
    .withType("helmet")
    .withOnlineStatus("online")
    .withRuneSockets(1)
    .withPriceRange(undefined, 20)
    .withStats([{ id: "rune.stat_3299347043", min: 10 }])
    .withSort("price", "asc")
    .build();
  const runeSearch = await trade.searchItems(league, runeQuery);
  assert.ok(runeSearch.result?.length > 0, "rune-socket helmet search returned no results");
  const runeCandidates = await trade.fetchItems(runeSearch.result.slice(0, 10), runeSearch.id);
  assert.ok(runeCandidates.length > 0, "rune-socket fetch returned no items");
  let runeListing = null;
  let runeText = null;
  let runeParsed = null;
  const runeSkipped = [];
  for (const listing of runeCandidates) {
    if (!listing.item) continue;
    const candidateText = itemListingToPobText(listing.item);
    if (!/^Sockets: S/m.test(candidateText) || !/^Rune: /m.test(candidateText)) continue;
    const parsed = await client.parseItem(candidateText);
    const hasRune = Array.isArray(parsed.runes) && parsed.runes.length > 0 && parsed.runes[0] !== "None";
    if (hasRune) {
      runeListing = listing.item;
      runeText = candidateText;
      runeParsed = parsed;
      break;
    }
    runeSkipped.push({ id: listing.item.id, runes: parsed.runes });
  }
  assert.ok(runeListing, `no runed listing with a parsed rune among ${runeCandidates.length}: ${JSON.stringify(runeSkipped)}`);
  writeFileSync(join(logDir, "trade2-rune-item.txt"), runeText, "utf8");
  assert.match(runeText, /^Sockets: S/m, "converted runed item has no Sockets line");
  assert.match(runeText, /^Rune: /m, "converted runed item has no Rune line");
  assert.ok(
    Array.isArray(runeParsed.runes) && runeParsed.runes.length > 0 && runeParsed.runes[0] !== "None",
    `expected a filled rune, got ${JSON.stringify(runeParsed.runes)}`,
  );
  log(`runed lot: ${runeListing.typeLine ?? runeListing.baseType}, runes=${JSON.stringify(runeParsed.runes ?? [])}, skipped ${runeSkipped.length}`);
  log("PASS trade2");
} finally {
  await client.stop().catch(() => {});
}
