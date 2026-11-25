// Offline: lua_start / lua_stop start, stop and restart the bridge.
import assert from "node:assert/strict";
import { join, resolve } from "node:path";

process.env.POB_GAME = "poe2";

const { PoBLuaApiClient } = await import("../../build/pobLuaBridge.js");
const { handleLuaStart, handleLuaStop } = await import("../../build/handlers/luaHandlers.js");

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
  const start = await handleLuaStart(context);
  assert.match(start.content[0].text, /started successfully/);
  assert.equal(started, true);

  const stop = await handleLuaStop(context);
  assert.match(stop.content[0].text, /stopped successfully/);
  assert.equal(started, false);

  const restart = await handleLuaStart(context);
  assert.match(restart.content[0].text, /started successfully/);
  assert.equal(started, true);

  const info = await client.getBuildInfo();
  assert.equal(typeof info.className, "string");

  console.log(`PASS lifecycle: start -> stop -> start (${info.className})`);
} finally {
  await context.stopLuaClient().catch(() => {});
}
