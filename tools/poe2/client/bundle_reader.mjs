#!/usr/bin/env node
// Read-only CLI for the PoE2 Steam Bundles2 index.
//
//   node tools/poe2/client/bundle_reader.mjs list [--datc64] [--client <root>]
//   node tools/poe2/client/bundle_reader.mjs find <substring> [--client <root>]
//   node tools/poe2/client/bundle_reader.mjs read <path> [--out <file>] [--client <root>]
//   node tools/poe2/client/bundle_reader.mjs extract <path...> --out <dir> [--client <root>]
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { openClient } from "./bundle.mjs";

const args = process.argv.slice(2);
const command = args[0];
const flags = new Map();
const positional = [];
for (let i = 1; i < args.length; i++) {
  if (args[i] === "--client" || args[i] === "--out") {
    const key = args[i].slice(2);
    const value = args[i + 1];
    if (!value) throw new Error(`${args[i]} requires a value`);
    flags.set(key, value);
    i++;
  } else if (args[i].startsWith("--")) {
    flags.set(args[i].slice(2), true);
  } else {
    positional.push(args[i]);
  }
}

const gameRoot = flags.get("client") || process.env.POE2_CLIENT || "D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2";
const client = await openClient({ gameRoot });

function safeRelative(indexPath) {
  const normalized = path.posix.normalize(String(indexPath).replace(/\\/g, "/"));
  if (normalized.startsWith("../") || normalized === ".." || path.posix.isAbsolute(normalized)) {
    throw new Error(`refusing path outside the index: ${indexPath}`);
  }
  return normalized;
}

function writeOutput(indexPath, data, outputDir) {
  const relative = safeRelative(indexPath);
  const target = path.resolve(outputDir, relative);
  const root = path.resolve(outputDir);
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error(`refusing to write outside ${outputDir}: ${indexPath}`);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, data);
  return target;
}

switch (command) {
  case "list": {
    const onlyData = flags.get("datc64") === true;
    const selected = onlyData ? client.paths.filter((p) => p.endsWith(".datc64")) : client.paths;
    for (const p of selected) console.log(p);
    console.error(`paths=${selected.length}`);
    break;
  }
  case "find": {
    const needle = positional[0]?.toLowerCase();
    if (!needle) throw new Error("find requires a substring");
    const matches = client.paths.filter((p) => p.toLowerCase().includes(needle));
    for (const p of matches) console.log(p);
    console.error(`matches=${matches.length}`);
    break;
  }
  case "read": {
    const indexPath = positional[0];
    if (!indexPath) throw new Error("read requires an index path");
    const data = client.readFile(indexPath);
    console.log(`path=${indexPath}`);
    console.log(`size=${data.length}`);
    console.log(`sha256=${createHash("sha256").update(data).digest("hex")}`);
    if (flags.get("out")) {
      const target = path.resolve(String(flags.get("out")));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, data);
      console.log(`wrote=${target}`);
    }
    break;
  }
  case "extract": {
    const output = flags.get("out");
    if (!output) throw new Error("extract requires --out <dir>");
    if (positional.length === 0) throw new Error("extract requires at least one index path");
    for (const indexPath of positional) {
      const data = client.readFile(indexPath);
      const target = writeOutput(indexPath, data, String(output));
      const hash = createHash("sha256").update(data).digest("hex");
      console.log(`${target}\t${data.length}\t${hash}`);
    }
    break;
  }
  default:
    throw new Error(
      "usage: bundle_reader.mjs list|find|read|extract ... [--client <PoE2 root>] [--out <dir>] [--datc64]",
    );
}
