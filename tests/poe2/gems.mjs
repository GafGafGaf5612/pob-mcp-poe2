// Live PoE2 gem gate: a measured support swap must improve DPS and restore the group.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { PoBLuaApiClient } from "../../build/pobLuaBridge.js";

const root = process.env.POB2_ROOT || join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
const reference = resolve("builds/2026-11-23_poe2-port/reference/reference.xml");
if (!existsSync(root) || !existsSync(reference)) {
  console.log(`SKIP: PoB2 install or reference build missing (${root}; ${reference})`);
  process.exit(0);
}

const xml = readFileSync(reference, "utf8");
const crossbow = [...xml.matchAll(/<Item\b[^>]*>([\s\S]*?)<\/Item>/g)]
  .map((match) => match[1])
  .find((block) => block.includes("Bombard Crossbow"));
if (!crossbow) {
  console.log("SKIP: reference build has no Bombard Crossbow to make the build damage-capable");
  process.exit(0);
}
const itemText = crossbow
  .split("\n")
  .filter((line) => !line.trim().startsWith("<"))
  .join("\n")
  .trim();

const client = new PoBLuaApiClient({
  cwd: root,
  cmd: process.env.POB_CMD || "E:\\pob-mcp\\tools\\luajit\\luajit.exe",
  args: [resolve("lua/vanilla_stdio_bridge.lua")],
  env: { POB_GAME: "poe2", POB2_ROOT: root },
  timeoutMs: 180000,
});
const dps = (output) => Number(output?.CombinedDPS ?? output?.TotalDPS ?? 0);
try {
  await client.start();
  await client.loadBuildXml(xml, "reference");
  await client.addItem(itemText, "Weapon 1");
  const beforeSkills = await client.getSkills();
  const group = beforeSkills.groups.find((entry) => entry.index === 1);
  assert.ok(group?.gems?.length, "reference group 1 must have gems");
  const original = group.gems.map((gem) => gem.name);
  const candidate = "Ammo Conservation II";
  const next = original.length >= 6 ? [...original.slice(0, -1), candidate] : [...original, candidate];
  const { base, output } = await client.simulateGems({ groupIndex: 1, gems: next });
  assert.ok(dps(output) > dps(base), `expected a positive DPS delta, got ${dps(base)} -> ${dps(output)}`);
  const afterSkills = await client.getSkills();
  const after = afterSkills.groups.find((entry) => entry.index === 1)?.gems?.map((gem) => gem.name);
  assert.deepEqual(after, original, "simulate_gems must restore the original group");
  console.log(
    `PASS gems: ${candidate} ${Math.round(dps(base))} -> ${Math.round(dps(output))}, group restored (${original.length} gems)`,
  );
} finally {
  await client.stop().catch(() => {});
}
