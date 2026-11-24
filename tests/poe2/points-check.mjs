// Point budget checker: counts, budget, level, ceiling, multi-spec.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { checkBuild } from "../../tools/poe2/points_check.mjs";
import { PoBLuaApiClient } from "../../build/pobLuaBridge.js";
import { TREE05 } from "../../build/data/tree05.generated.js";

const reference = "builds/2026-11-23_poe2-port/reference/reference.xml";
const xml = readFileSync(reference, "utf8");
const cli = resolve("tools/poe2/points_check.mjs");
const tempDir = mkdtempSync(join(tmpdir(), "points-check-"));

const report = checkBuild(xml);
assert.equal(report.level, 93);
assert.equal(report.specCount, 1);
assert.equal(report.activeSpec, 1);
assert.equal(report.specNodes, 152);
assert.equal(report.weaponSet1, 24);
assert.equal(report.weaponSet2, 24);
assert.equal(report.classStarts, 1);
assert.equal(report.ascendancyStarts, 1);
assert.equal(report.ascendancyPoints, 8);
assert.equal(report.secondaryAscendancyPoints, 0);
assert.equal(report.multipleChoiceOptions, 1);
assert.equal(report.freeNodes, 0);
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

// A stray id in both sets must not change the counted common points.
const strayBoth = stray.replace(/<WeaponSet2 nodes="/, '<WeaponSet2 nodes="999999998,');
const strayBothReport = checkBuild(strayBoth);
assert.equal(strayBothReport.commonPoints, 117);
assert.equal(strayBothReport.spare, 6);
assert.equal(strayBothReport.errors.filter((error) => /999999998/.test(error)).length, 1);

const ceiling = spawnSync(process.execPath, [cli, "--ceiling", reference], { encoding: "utf8" });
assert.equal(ceiling.status, 1);
assert.match(ceiling.stdout, /spare 6/);

const json = spawnSync(process.execPath, [cli, "--json", reference], { encoding: "utf8" });
assert.equal(json.status, 1, "fixture is one level short");
const parsed = JSON.parse(json.stdout);
assert.equal(parsed.commonPoints, 117);
assert.equal(parsed.minimumLevel, 94);
console.log("PASS points-check: budget, level, ceiling");

// Free nodes are granted by the tree and must not count (PoB2 skips them).
const withFree = xml.replace(/nodes="([0-9]+)/, 'nodes="$1,8415');
const freeReport = checkBuild(withFree);
assert.equal(freeReport.freeNodes, 1);
assert.equal(freeReport.pointsUsed, 141);
assert.equal(freeReport.ascendancyPoints, 8);
assert.ok(!freeReport.errors.some((error) => /ascendancy points 9/.test(error)));

// PoE2 0.5 has no secondary ascendancies: the attribute is ignored like PoB2 does.
const withSecondary = xml.replace('secondaryAscendClassId="nil"', 'secondaryAscendClassId="3"');
const secondaryReport = checkBuild(withSecondary);
assert.equal(secondaryReport.ascendancyPoints, 8);
assert.equal(secondaryReport.secondaryAscendancyPoints, 0);
assert.match(secondaryReport.warnings.join("\n"), /secondaryAscendClassId/);
console.log("PASS points-check: free nodes and secondary ascendancy");

// Multi-spec: <Tree activeSpec="2"> must select the second loadout.
const specBlock = xml.match(/<Spec\b[^>]*>[\s\S]*?<\/Spec>/)[0];
const smallSpec =
  '<Spec classId="9" classInternalId="9" ascendClassId="3" ascendancyInternalId="Mercenary3" treeVersion="0_5" secondaryAscendClassId="nil" nodes="55,7218"></Spec>';
const twoSpecs = xml.replace('activeSpec="1"', 'activeSpec="2"').replace(specBlock, specBlock + smallSpec);
const twoReport = checkBuild(twoSpecs);
assert.equal(twoReport.specCount, 2);
assert.equal(twoReport.activeSpec, 2);
assert.equal(twoReport.specNodes, 2);
console.log("PASS points-check: active spec");

// Ceiling pass: level 100, 123 common points, 8 ascendancy.
const specIds = new Set(
  (xml.match(/<Spec\b[^>]*\bnodes="([^"]*)"/)?.[1] ?? "")
    .split(",")
    .filter(Boolean)
    .map(Number),
);
const extraIds = Object.values(TREE05.nodes)
  .filter((node) => !node.ascendancyName && !node.classesStart && !node.isAscendancyStart && !node.isFreeAllocate)
  .filter((node) => !specIds.has(node.id))
  .slice(0, 6)
  .map((node) => node.id);
assert.equal(extraIds.length, 6);
const ceilingXml = xml
  .replace(/level="93"/, 'level="100"')
  .replace(/(<Spec\b[^>]*\bnodes="[^"]*)"/, `$1,${extraIds.join(",")}"`);
const ceilingReport = checkBuild(ceilingXml, { ceiling: true });
assert.equal(ceilingReport.pointsUsed, 147);
assert.equal(ceilingReport.commonPoints, 123);
assert.equal(ceilingReport.spare, 0);
assert.equal(ceilingReport.minimumLevel, 100);
assert.deepEqual(ceilingReport.errors, []);
const ceilingFile = join(tempDir, "ceiling.xml");
writeFileSync(ceilingFile, ceilingXml);
const ceilingPass = spawnSync(process.execPath, [cli, "--ceiling", ceilingFile], { encoding: "utf8" });
assert.equal(ceilingPass.status, 0, ceilingPass.stdout + ceilingPass.stderr);
console.log("PASS points-check: ceiling pass");

// Tool errors still emit JSON with --json.
const badFile = join(tempDir, "bad.xml");
writeFileSync(badFile, "<Build/>");
const badJson = spawnSync(process.execPath, [cli, "--json", badFile], { encoding: "utf8" });
assert.equal(badJson.status, 2);
assert.equal(JSON.parse(badJson.stdout).errors.length, 1);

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
