// Live: lua_import_pobb fetches a pobb.in share and loads the same PoE2 build.
import assert from "node:assert/strict";
import { join, resolve } from "node:path";

if (process.env.POE2_LIVE_TRADE !== "1") {
  console.log("SKIP import-pobb: set POE2_LIVE_TRADE=1 to run the live import gate");
  process.exit(0);
}
process.env.POB_GAME = "poe2";

const { PoBLuaApiClient } = await import("../../build/pobLuaBridge.js");
const { handleLuaImportPobb } = await import("../../build/handlers/luaHandlers.js");

const shareUrl = "https://pobb.in/0kwDoxV_gSel";
const root = process.env.POB2_ROOT || join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
const client = new PoBLuaApiClient({
  cwd: root,
  cmd: process.env.POB_CMD || "E:\\pob-mcp\\tools\\luajit\\luajit.exe",
  args: [resolve("lua/vanilla_stdio_bridge.lua")],
  env: { POB_GAME: "poe2", POB2_ROOT: root },
  timeoutMs: 180000,
});

let started = false;
const context = {
  pobDirectory: resolve("builds/2026-11-23_poe2-port/parity"),
  luaEnabled: true,
  getLuaClient: () => (started ? client : null),
  ensureLuaClient: async () => {
    if (!started) {
      await client.start();
      started = true;
    }
  },
  stopLuaClient: async () => {
    if (started) {
      await client.stop();
      started = false;
    }
  },
};

try {
  const response = await handleLuaImportPobb(context, shareUrl, "import-pobb-fixture");
  const text = response.content[0].text;
  assert.match(text, new RegExp(`Fetched from ${shareUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  assert.match(text, /imported from code/);

  const info = await client.getBuildInfo();
  assert.equal(info.className, "Mercenary");
  assert.equal(info.ascendClassName, "Gemling Legionnaire");
  assert.equal(info.level, 100);

  const stats = await client.getStats(["Life", "TotalEHP", "CombinedDPS"]);
  assert.ok(stats.Life >= 1800, `Life ${stats.Life}`);
  assert.ok(stats.TotalEHP > 68000, `EHP ${stats.TotalEHP}`);
  assert.ok(stats.CombinedDPS > 300000, `DPS ${stats.CombinedDPS}`);

  console.log(
    `PASS import-pobb: ${shareUrl} -> Mercenary 100, Life ${stats.Life}, EHP ${Math.round(stats.TotalEHP)}`,
  );
} finally {
  await context.stopLuaClient().catch(() => {});
}
