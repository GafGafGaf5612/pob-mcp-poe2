// Minimal stdio MCP client for the project's `pob` server (config from ~/pob-mcp/.mcp.json).
// Usage: import { connect } from "./pobmcp.mjs"; const pob = await connect({ trade: true });
//        const text = await pob.call("lua_get_stats", { category: "offense" });
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { BUILDS } from "./paths.mjs";
import { pathToFileURL } from "node:url";

export async function connect({ trade = false, debug = false, extraEnv = {} } = {}) {
  const cfg = JSON.parse(fs.readFileSync(new URL("../../.mcp.json", import.meta.url), "utf8")).mcpServers.pob;
  // full parent env (Windows needs SystemRoot, APPDATA, ...); on macOS make sure Homebrew binaries are on PATH
  const env = { ...process.env, ...(process.platform === "win32" ? {} : { PATH: `/usr/local/bin:/opt/homebrew/bin:${process.env.PATH ?? "/usr/bin:/bin"}` }), ...cfg.env, POB_TIMEOUT_MS: "180000", ...extraEnv };
  if (trade) env.POE_TRADE_ENABLED = "true";
  const p = spawn(cfg.command, cfg.args, { env, stdio: ["pipe", "pipe", "pipe"] });
  let buf = "";
  const pending = new Map();
  let id = 0;
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let m;
      try { m = JSON.parse(line); } catch { continue; }
      if (m.id != null && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    }
  });
  p.stderr.on("data", (d) => { if (debug) process.stderr.write(d); });
  const rpc = (method, params) => new Promise((resolve) => {
    const i = ++id;
    pending.set(i, resolve);
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: i, method, params }) + "\n");
  });
  await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "pob-mcp-tools", version: "1" } });
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  const client = {
    main: 1, // the loaded build's own main socket group (PoB "mainSocketGroup"); set_main_skill { group_index: "main" } uses it
    async call(name, args = {}) {
      if (name === "set_main_skill" && args.group_index === "main") args = { ...args, group_index: client.main };
      const r = await rpc("tools/call", { name, arguments: args });
      if (r.error) return `RPC ERROR: ${JSON.stringify(r.error)}`;
      const text = (r.result?.content ?? []).map((c) => c.text ?? "").join("\n");
      // a build that failed to load must stop the script: otherwise every number below is the empty default build
      if (name === "lua_load_build" && (r.result?.isError || /^Error: Failed to load build/m.test(text))) throw new Error(`${args.build_name}: ${text.split("\n")[0]}`);
      if (name === "lua_load_build") {
        try { client.main = Number((fs.readFileSync(path.join(BUILDS, args.build_name), "utf8").match(/<Build [^>]*mainSocketGroup="(\d+)"/) || [, 1])[1]); } catch { client.main = 1; }
      }
      return text;
    },
    async tools() { return (await rpc("tools/list", {})).result.tools; },
    close() { p.kill(); },
  };
  return client;
}

// Run as CLI: node pobmcp.mjs '[["tool", {args}], ...]'  -> runs the sequence in one server.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const seq = JSON.parse(process.argv[2] ?? "[]");
  const trade = process.env.TRADE === "1";
  const pob = await connect({ trade, debug: process.env.DEBUG === "1" });
  for (const [name, args] of seq) {
    const out = await pob.call(name, args ?? {});
    console.log(`\n### ${name} ${JSON.stringify(args ?? {})}\n${out}`);
  }
  pob.close();
  process.exit(0);
}
