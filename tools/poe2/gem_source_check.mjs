#!/usr/bin/env node
// PoE2 gem source audit: PoB2 Data/Gems.lua vs the client SkillGems table.
//
//   node tools/poe2/gem_source_check.mjs [--json]
//
// The client `SkillGems.CraftingLevel` is the uncut gem tier (1-5 in Act 1,
// higher later); 0 means "not an uncut gem" (inherent weapon skill, quest,
// ascendancy or unique grant). PoB2 `Data/Gems.lua` has its own `Tier` field;
// for real gems the two must be equal. This check catches the Firebolt class
// of error at the data level: a skill may look like a gem in PoB2 but have no
// uncut gem in the client.
//
// It is a data audit, not a build check. Use tools/poe2/weapon_check.mjs for a
// saved build. Exit code 1 on a Tier/CraftingLevel mismatch.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const asJson = process.argv.includes("--json");

let root = process.env.POB2_ROOT;
if (!root) {
  try {
    const cfg = JSON.parse(fs.readFileSync(new URL("../../.mcp.json", import.meta.url), "utf8"));
    root = cfg.mcpServers?.pob?.env?.POB2_ROOT;
  } catch {}
}
if (!root) {
  console.error("POB2_ROOT is not set and .mcp.json has no POB2_ROOT");
  process.exit(2);
}
const gemsLua = fs.readFileSync(path.join(root, "Data", "Gems.lua"), "utf8");

function bestByName(rows, nameOf, valueOf) {
  const map = new Map();
  for (const row of rows) {
    const name = nameOf(row);
    if (!name) continue;
    const value = valueOf(row);
    if (value == null) continue;
    const prev = map.get(name);
    if (prev == null || value > prev) map.set(name, value);
  }
  return map;
}

// --- PoB2 gems
const gemBlocks = [...gemsLua.matchAll(/\["[^"]+"\] = \{([\s\S]*?)\n\t\},/g)].map((m) => m[1]);
const pobRows = [];
for (const block of gemBlocks) {
  const name = block.match(/name = "([^"]+)"/)?.[1];
  if (!name) continue;
  pobRows.push({
    name,
    tier: Number(block.match(/\bTier = (\d+)/)?.[1] ?? 0),
    gemType: block.match(/gemType = "([^"]+)"/)?.[1] ?? null,
  });
}
const pobTier = bestByName(pobRows, (r) => r.name, (r) => r.tier);
const pobType = new Map();
for (const r of pobRows) if (!pobType.has(r.name) || r.tier === pobTier.get(r.name)) pobType.set(r.name, r.gemType);

// --- client gems
const dataDir = new URL("../data/poe2-client/json/", import.meta.url);
const load = (n) => JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`${n}.json.gz`, dataDir))));
const skillgems = load("skillgems");
const baseItems = load("baseitemtypes");
const clientRows = [];
for (const row of skillgems) {
  const name = baseItems[row.BaseItemType]?.Name;
  if (!name) continue;
  clientRows.push({ name, craftingLevel: row.CraftingLevel });
}
const clientCl = bestByName(clientRows, (r) => r.name, (r) => r.craftingLevel);

const ACTIVE_TYPES = new Set(["Spell", "Attack", "Minion", "Buff", "Warcry", "Banner", "Meta"]);
const tier0 = [];
const mismatches = [];
const missingClient = [];
for (const [name, tier] of pobTier) {
  const type = pobType.get(name);
  if (!ACTIVE_TYPES.has(type)) continue;
  if (!clientCl.has(name)) { missingClient.push({ name, tier, gemType: type }); continue; }
  const cl = clientCl.get(name);
  if (tier !== cl) mismatches.push({ name, tier, craftingLevel: cl, gemType: type });
  if (tier === 0) tier0.push(name);
}

const result = {
  pobActiveNames: [...pobTier.keys()].filter((n) => ACTIVE_TYPES.has(pobType.get(n))).length,
  clientNames: clientCl.size,
  tier0Count: tier0.length,
  tier0,
  mismatches,
  missingClient,
  verdict: mismatches.length || missingClient.length ? "FAIL" : "PASS",
};
if (asJson) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`${result.verdict} PoB2 actives=${result.pobActiveNames}, client names=${result.clientNames}`);
  console.log(`Tier 0 (not uncut gems): ${tier0.length}`);
  const grouped = tier0.slice().sort();
  for (let i = 0; i < grouped.length; i += 4) console.log(`  ${grouped.slice(i, i + 4).join(", ")}`);
  if (mismatches.length) {
    console.log(`MISMATCHES (PoB2 Tier != client CraftingLevel): ${mismatches.length}`);
    for (const m of mismatches) console.log(`  ${m.name}: Tier ${m.tier} vs CraftingLevel ${m.craftingLevel} (${m.gemType})`);
  }
  if (missingClient.length) {
    console.log(`MISSING IN CLIENT: ${missingClient.length}`);
    for (const m of missingClient) console.log(`  ${m.name}: Tier ${m.tier} (${m.gemType})`);
  }
}
process.exit(result.verdict === "FAIL" ? 1 : 0);
