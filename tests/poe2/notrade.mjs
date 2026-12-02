/**
 * Live smoke test for the no-trade mode: boot PoB2, assemble a Ranger build
 * from scratch with a capped tree growth, gear it, save, reload, and check
 * that every gear slot carries a self-crafted item PoB2 can parse.
 *
 * Skips when the PoB2 install is absent (same rule as tests/poe2/boot.mjs).
 */
import fs from "node:fs";
import path from "node:path";
import { PoBLuaApiClient } from "../../build/pobLuaBridge.js";
import { loadNoTradePolicy } from "../../build/services/noTrade/config.js";
import { loadPoe2Data } from "../../build/services/noTrade/data.js";
import { runNoTrade } from "../../build/services/noTrade/flows.js";

const root =
  process.env.POB2_ROOT || path.join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
if (!fs.existsSync(root)) {
  console.log(`SKIP: POB2_ROOT not found: ${root}`);
  process.exit(0);
}

const client = new PoBLuaApiClient({
  cwd: root,
  cmd: process.env.POB_CMD || "E:\\pob-mcp\\tools\\luajit\\luajit.exe",
  args: [path.resolve("lua/vanilla_stdio_bridge.lua")],
  env: { POB_GAME: "poe2", POB2_ROOT: root },
  timeoutMs: 180000,
});

const dir = path.resolve("builds/.pob-mcp/notrade-test");
fs.mkdirSync(dir, { recursive: true });

try {
  await client.start();
  const data = await loadPoe2Data();
  const policy = loadNoTradePolicy();

  const result = await runNoTrade({    mode: "assemble",
    className: "Ranger",
    ascendancy: "Deadeye",
    primarySkill: "Lightning Arrow",
    weaponBase: "Composite Bow",
    level: 90,
    effort: "league-start",
    uniquePolicy: "none",
    detail: false,
    seed: 12345,
    saveName: "smoke-notrade.xml",
    buildDir: dir,
    data,
    policy,
    lua: client,
    growBudget: 25,
    log: (line) => console.log(line),
  });

  console.log(`saved: ${result.savedPath}`);
  console.log(
    `slots: ${result.slots.filter((slot) => slot.item).length}/${result.slots.length}; ` +
      `dps ${result.stats.original.dps} -> ${result.stats.after.dps}`,
  );

  const saved = fs.readFileSync(result.savedPath, "utf8");
  await client.loadBuildXml(saved, "smoke-notrade.xml");
  const items = await client.getItems();
  const equipped = items.filter((item) => item.slot && item.baseName);
  // Nine slots: a two-handed bow leaves Weapon 2 empty by design.
  if (equipped.length < 9) {
    throw new Error(`only ${equipped.length} gear slots have an item after reload`);
  }

  for (const item of equipped) {
    if (item.raw && !/Rarity: Rare/i.test(item.raw)) {
      throw new Error(`${item.slot} is ${item.raw.split("\n")[1] ?? "unknown"}: expected a crafted Rare`);
    }
    if (!item.raw) continue;
    const parsed = await client.parseItem(item.raw);
    if (parsed.unparsed.length > 0) {
      throw new Error(`${item.slot} has unparsed lines: ${JSON.stringify(parsed.unparsed)}`);
    }
  }

  const stats = await client.getStats(["TotalDPS", "TotalEHP", "Life"]);
  if (!stats.TotalDPS && !stats.TotalEHP) {
    throw new Error(`reloaded build has no stats: ${JSON.stringify(stats)}`);
  }
  console.log(`reloaded: DPS ${stats.TotalDPS}, EHP ${stats.TotalEHP}, Life ${stats.Life}`);
  console.log("PASS notrade smoke");
} catch (error) {
  console.error("FAIL notrade smoke:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.stop();
  process.exit(process.exitCode ?? 0);
}
