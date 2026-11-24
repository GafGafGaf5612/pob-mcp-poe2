// Point budget checker: counts, budget, level, ceiling.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkBuild } from "../../tools/poe2/points_check.mjs";
import { PoBLuaApiClient } from "../../build/pobLuaBridge.js";

const reference = "builds/2026-11-23_poe2-port/reference/reference.xml";
const xml = readFileSync(reference, "utf8");

const report = checkBuild(xml);
assert.equal(report.level, 93);
assert.equal(report.specNodes, 152);
assert.equal(report.weaponSet1, 24);
assert.equal(report.weaponSet2, 24);
assert.equal(report.classStarts, 1);
assert.equal(report.ascendancyStarts, 1);
assert.equal(report.ascendancyPoints, 8);
assert.equal(report.secondaryAscendancyPoints, 0);
assert.equal(report.multipleChoiceOptions, 1);
assert.equal(report.sockets, 6);
assert.equal(report.pointsUsed, 141);
assert.equal(report.commonPoints, 117);
assert.equal(report.usedMax, 123);
assert.equal(report.spare, 6);
assert.equal(report.minimumLevel, 94);
console.log("PASS points-check: reference counts");

// The fixture is one level short: minimum 94, recorded 93.
assert.match(report.errors.join("\n"), /needs level 94/);

const lowLevel = xml.replace(/level="93"/, 'level="90"');
assert.match(checkBuild(lowLevel).errors.join("\n"), /needs level 94/);

const unknown = xml.replace(/nodes="([0-9]+)/, 'nodes="$1,999999999');
assert.match(checkBuild(unknown).errors.join("\n"), /unknown node 999999999/);

const stray = xml.replace(/<WeaponSet1 nodes="/, '<WeaponSet1 nodes="999999998,');
assert.match(checkBuild(stray).errors.join("\n"), /weapon set node 999999998/);

const ceiling = spawnSync(process.execPath, [resolve("tools/poe2/points_check.mjs"), "--ceiling", reference], {
  encoding: "utf8",
});
assert.equal(ceiling.status, 1);
assert.match(ceiling.stdout, /spare 6/);

const json = spawnSync(process.execPath, [resolve("tools/poe2/points_check.mjs"), "--json", reference], {
  encoding: "utf8",
});
assert.equal(json.status, 1, "fixture is one level short");
const parsed = JSON.parse(json.stdout);
assert.equal(parsed.commonPoints, 117);
assert.equal(parsed.minimumLevel, 94);
console.log("PASS points-check: budget, level, ceiling");

const root = process.env.POB2_ROOT || join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
if (existsSync(root)) {
  const client = new PoBLuaApiClient({
    cwd: root,
    cmd: process.env.POB_CMD || "E:\\pob-mcp\\tools\\luajit\\luajit.exe",
    args: [resolve("lua/vanilla_stdio_bridge.lua")],
    env: { POB_GAME: "poe2", POB2_ROOT: root },
    timeoutMs: 180000,
  });
  try {
    await client.start();
    await client.loadBuildXml(xml, "reference");
    const tree = await client.getTree();
    assert.equal(tree.commonPointsUsed, report.commonPoints);
    assert.equal(tree.weaponSet1Used, report.weaponSet1);
    assert.equal(tree.weaponSet2Used, report.weaponSet2);
    assert.equal(tree.ascendancyPointsUsed, report.ascendancyPoints);
    assert.equal(tree.pointsBudget, report.usedMax);
    console.log("PASS points-check: matches PoB2 get_tree");
  } finally {
    await client.stop().catch(() => {});
  }
} else {
  console.log("SKIP points-check: PoB2 install not found");
}
