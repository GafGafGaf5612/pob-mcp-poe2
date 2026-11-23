// Live PoE2 point-budget gate: get_tree must report PoB2's own accounting.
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

const client = new PoBLuaApiClient({
  cwd: root,
  cmd: process.env.POB_CMD || "E:\\pob-mcp\\tools\\luajit\\luajit.exe",
  args: [resolve("lua/vanilla_stdio_bridge.lua")],
  env: { POB_GAME: "poe2", POB2_ROOT: root },
  timeoutMs: 180000,
});
try {
  await client.start();
  await client.loadBuildXml(readFileSync(reference, "utf8"), "reference");
  const tree = await client.getTree();
  assert.equal(tree.treeVersion, "0_5");
  assert.equal(tree.maxWeaponSets, 24);
  assert.equal(tree.pointsBudget, 123);
  assert.ok((tree.commonPointsUsed ?? Infinity) <= tree.pointsBudget);
  assert.equal(tree.ascendancyPointsUsed, 8);
  assert.equal(tree.ascendancyPointsMax, 8);
  assert.ok((tree.secondaryAscendancyPointsUsed ?? 0) <= (tree.secondaryAscendancyPointsMax ?? 8));
  console.log(
    `PASS points: common=${tree.commonPointsUsed}/${tree.pointsBudget}, ` +
    `weaponSets=${tree.weaponSet1Used}/${tree.weaponSet2Used} of ${tree.weaponSetBudget}, ` +
    `asc=${tree.ascendancyPointsUsed}/${tree.ascendancyPointsMax}, ` +
    `secondary=${tree.secondaryAscendancyPointsUsed}/${tree.secondaryAscendancyPointsMax}`,
  );
} finally {
  await client.stop().catch(() => {});
}
