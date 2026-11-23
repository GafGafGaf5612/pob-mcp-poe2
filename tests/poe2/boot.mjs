import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { PoBLuaApiClient } from "../../build/pobLuaBridge.js";

const logDir = resolve("builds/2026-11-23_poe2-port/logs");
mkdirSync(logDir, { recursive: true });
const logFile = join(logDir, "boot.log");
const log = (message) => {
  console.log(message);
  appendFileSync(logFile, message + "\n");
};

const root =
  process.env.POB2_ROOT ||
  join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
if (!existsSync(root)) {
  log(`SKIP: POB2_ROOT not found: ${root}`);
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
  if (!(await client.ping())) throw new Error("no ping");
  const capabilities = await client.getCapabilities();
  if (capabilities.game !== "poe2") {
    throw new Error(`unexpected capabilities: ${JSON.stringify(capabilities)}`);
  }
  await client.newBuild();
  const stats = await client.getStats(["Life", "Mana", "Spirit"]);
  if (stats.Life !== 65 || stats.Mana !== 50 || stats.Spirit !== 100) {
    throw new Error(`unexpected level-1 stats: ${JSON.stringify(stats)}`);
  }
  if (stats._meta?.treeVersion !== "0_5") {
    throw new Error(`stats meta must report tree 0_5: ${JSON.stringify(stats._meta)}`);
  }
  await client.newBuild({ className: "Witch", ascendancy: "Infernalist" });
  const info = await client.getBuildInfo();
  if (info.className !== "Witch" || info.ascendClassName !== "Infernalist") {
    throw new Error(`unexpected class mapping: ${JSON.stringify(info)}`);
  }
  let rejectedClass = false;
  try {
    await client.newBuild({ className: "NotAClass" });
  } catch (error) {
    rejectedClass = /unknown PoE2 class/.test(error instanceof Error ? error.message : String(error));
  }
  if (!rejectedClass) throw new Error("new_build accepted an unknown PoE2 class");

  const bowPath = resolve("tests/fixtures/poe2/trade2-item-text.txt");
  if (!existsSync(bowPath)) throw new Error(`missing ${bowPath}`);
  const bowText = readFileSync(bowPath, "utf8");
  await client.setLevel(90);
  await client.addItem(bowText, "Weapon 1");
  const items = await client.getItems();
  if (!items.some((item) => item.slot === "Weapon 1")) {
    throw new Error(`expected the bow in Weapon 1: ${JSON.stringify(items.map((i) => i.slot))}`);
  }
  const parsed = await client.parseItem(bowText);
  if (parsed.unparsed?.length) {
    throw new Error(`trade2 bow has unparsed lines: ${JSON.stringify(parsed.unparsed)}`);
  }
  const group = await client.createSocketGroup({ label: "Probe" });
  await client.addGem({ groupIndex: group.index, gemName: "Lightning Arrow", level: 20 });
  await client.addGem({ groupIndex: group.index, gemName: "Rapid Attacks I", level: 1 });
  await client.setMainSelection({ mainSocketGroup: group.index });
  const dps = await client.getStats(["TotalDPS", "CombinedDPS"]);
  if (!(Number(dps.TotalDPS) > 0)) {
    throw new Error(`expected positive DPS for Lightning Arrow + Rapid Attacks I: ${JSON.stringify(dps)}`);
  }

  log(`PASS boot: ${JSON.stringify({ stats, capabilities, info, dps })}`);
} catch (error) {
  log(`FAIL boot: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await client.stop().catch(() => {});
}
