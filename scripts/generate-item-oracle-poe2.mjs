#!/usr/bin/env node
/**
 * Capture how PoB2 itself parses a set of PoE2 items, into
 * tests/fixtures/poe2/item-oracle.json.
 *
 * The PoE1 oracle fixture is not valid for this port: PoB2's item vocabulary
 * differs (runes, no scourge/crucible keys, different catalyst names). This
 * runs the real PoB2 `parse_item` action and records its answers.
 *
 *   node scripts/generate-item-oracle-poe2.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { resolve } from "node:path";
import { PoBLuaApiClient } from "../build/pobLuaBridge.js";

const root =
  process.env.POB2_ROOT ||
  path.join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
if (!fs.existsSync(root)) {
  console.error(`generate-item-oracle-poe2: PoB2 install not found: ${root}`);
  process.exit(1);
}

const samplesPath = path.resolve("tests", "fixtures", "poe2", "item-oracle-samples.json");
const outPath = path.resolve("tests", "fixtures", "poe2", "item-oracle.json");
const samples = JSON.parse(fs.readFileSync(samplesPath, "utf8"));

const client = new PoBLuaApiClient({
  cwd: root,
  cmd: process.env.POB_CMD || "E:\\pob-mcp\\tools\\luajit\\luajit.exe",
  args: [resolve("lua/vanilla_stdio_bridge.lua")],
  env: { POB_GAME: "poe2", POB2_ROOT: root },
  timeoutMs: 180000,
});

try {
  await client.start();
  const capabilities = await client.getCapabilities();
  const captured = [];
  for (const sample of samples) {
    const parsed = await client.parseItem(sample.raw);
    captured.push({
      label: sample.label,
      raw: sample.raw,
      implicits: parsed.implicits ?? [],
      explicits: parsed.explicits ?? [],
      runes: parsed.runes ?? [],
      runeMods: parsed.runeMods ?? [],
      sockets: parsed.sockets ?? 0,
      unparsed: parsed.unparsed ?? [],
    });
  }
  const out = {
    pobVersion: capabilities?.pobVersion ?? null,
    treeVersion: capabilities?.treeVersion ?? null,
    samples: captured,
  };
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n", "utf8");
  console.log(`generate-item-oracle-poe2: wrote ${captured.length} samples to ${outPath}`);
} finally {
  await client.stop().catch(() => {});
}
