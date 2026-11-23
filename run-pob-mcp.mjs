#!/usr/bin/env node
// Cross-platform launcher for the pob MCP server (Windows uses it; macOS can use it or run-pob-mcp.sh).
// Picks up POE_SESSION_ID from .poe-session.env next to this file. The value is never printed or logged.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
try {
  const text = fs.readFileSync(path.join(root, ".poe-session.env"), "utf8").replace(/^﻿/, "");
  const m = text.match(/^POE_SESSION_ID=(.*)$/m);
  const value = m ? m[1].trim().replace(/^["']|["']$/g, "") : "";
  if (value) process.env.POE_SESSION_ID = value;
} catch {
  // no session file: trade tools stay unauthenticated (agents must not search anonymously, see AGENTS.md)
}
await import(pathToFileURL(path.join(root, "build", "index.js")).href);
