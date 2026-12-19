// Offline: lua_import_code decodes and loads a real PoE2 export code.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

process.env.POB_GAME = "poe2";

const { PoBLuaApiClient } = await import("../../build/pobLuaBridge.js");
const { handleLuaImportCode } = await import("../../build/handlers/luaHandlers.js");

const code = readFileSync("tests/fixtures/poe2/import-code.txt", "utf8").trim();
assert.equal(code.length, 12792);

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
  const response = await handleLuaImportCode(context, code, "import-code-fixture");
  const text = response.content[0].text;
  assert.match(text, /imported from code/);

  const info = await client.getBuildInfo();
  assert.equal(info.className, "Mercenary");
  assert.equal(info.ascendClassName, "Gemling Legionnaire");
  assert.equal(info.level, 100);
  assert.equal(info.treeVersion, "0_5");

  const stats = await client.getStats(["Life", "TotalEHP", "CombinedDPS"]);
  assert.ok(stats.Life >= 1800, `Life ${stats.Life}`);
  assert.ok(stats.TotalEHP > 68000, `EHP ${stats.TotalEHP}`);
  // 0.26.0 (and the 1.0 skill data it absorbed) measures 53,698 CombinedDPS
  // on this fixture; the old 300k floor was from pre-1.0 PoB2 skill data.
  assert.ok(stats.CombinedDPS > 50000, `DPS ${stats.CombinedDPS}`);

  console.log(
    `PASS import-code: Mercenary 100, Life ${stats.Life}, EHP ${Math.round(stats.TotalEHP)}, DPS ${Math.round(stats.CombinedDPS)}`,
  );
} finally {
  await context.stopLuaClient().catch(() => {});
}
