import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { PoBLuaApiClient } from "../../build/pobLuaBridge.js";
import { handleSetConfig } from "../../build/handlers/configHandlers.js";
import { handleLuaSetTree } from "../../build/handlers/luaHandlers.js";

const logDir = resolve("builds/2026-11-23_poe2-port/logs");
mkdirSync(logDir, { recursive: true });
const logFile = join(logDir, "reference.log");
const log = (message) => {
  console.log(message);
  appendFileSync(logFile, message + "\n");
};

const root =
  process.env.POB2_ROOT ||
  join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
if (!existsSync(root)) {
  log(`SKIP: PoB2 install not found: ${root}`);
  process.exit(0);
}

const referenceDir = resolve("builds/2026-11-23_poe2-port/reference");
const referenceXml = join(referenceDir, "reference.xml");
const sourceJson = join(referenceDir, "poe_api_response.json");
if (!existsSync(referenceXml)) {
  if (!existsSync(sourceJson)) {
    // The reference character is local-only and never committed; a clone
    // without it cannot run this gate, and that is a SKIP, not a failure.
    log(`SKIP: no reference fixture and no source character JSON in ${referenceDir}`);
    process.exit(0);
  }
  const generated = spawnSync(process.execPath, ["tools/poe2/import-character.mjs"], { stdio: "inherit" });
  if (generated.status !== 0) throw new Error("reference fixture generation failed");
}

const expected = JSON.parse(readFileSync(join(referenceDir, "reference.expected.json"), "utf8"));
const xml = readFileSync(referenceXml, "utf8");

assert.equal(expected.source.commonPassives, 102);
assert.equal(expected.source.weaponSet1, 24);
assert.equal(expected.source.weaponSet2, 24);
assert.equal(expected.source.equipment, 15);
assert.equal(expected.source.gemTabs, 13);
assert.equal(expected.tree.specNodes, 152);
assert.equal(expected.tree.weaponSet1, 24);
assert.equal(expected.tree.weaponSet2, 24);

const runeCount = (xml.match(/^Rune:/gm) ?? []).length;
assert.ok(runeCount > 0, "reference.xml must contain rune lines");

const client = new PoBLuaApiClient({
  cwd: root,
  cmd: process.env.POB_CMD || "E:\\pob-mcp\\tools\\luajit\\luajit.exe",
  args: [resolve("lua/vanilla_stdio_bridge.lua")],
  env: { POB_GAME: "poe2", POB2_ROOT: root },
  timeoutMs: 180000,
});

const statsFields = Object.keys(expected.stats).filter((key) => key !== "_meta");

try {
  await client.start();
  await client.loadBuildXml(xml, "reference");
  const info = await client.getBuildInfo();
  const tree = await client.getTree();
  const items = await client.getItems();
  const skills = await client.getSkills();
  const populated = items.filter((item) => Number(item.id) > 0);
  assert.ok(
    populated.length >= expected.source.equipment,
    `expected at least ${expected.source.equipment} equipped items, got ${populated.length}`,
  );
  const stats = await client.getStats(statsFields);

  assert.equal(info.className, "Mercenary");
  assert.equal(info.ascendClassName, "Gemling Legionnaire");
  assert.equal(info.level, 93);
  assert.equal(info.treeVersion, "0_5");
  assert.equal(tree.treeVersion, "0_5");
  assert.equal(tree.nodes.length, expected.tree.nodes);
  assert.equal(tree.weaponSet1.length, 24);
  assert.equal(tree.weaponSet2.length, 24);
  assert.equal(items.length, expected.items);
  assert.equal(skills.groups.length, expected.groups);
  for (const group of skills.groups) {
    assert.ok(
      Array.isArray(group.gems) && group.gems.length > 0,
      `skill group ${group.index} (${group.label ?? "unlabelled"}) has no gems`,
    );
  }
  assert.ok(stats.Life > 0, `Life: ${stats.Life}`);
  assert.ok(stats.TotalEHP > 0, `TotalEHP: ${stats.TotalEHP}`);
  assert.ok(stats.Spirit > 0, `Spirit: ${stats.Spirit}`);
  assert.ok(Number.isFinite(stats.DeflectChance), `DeflectChance: ${stats.DeflectChance}`);
  assert.equal(stats._meta?.treeVersion, "0_5");
  for (const key of ["className", "ascendClassName", "level", "treeVersion"]) {
    assert.equal(info[key], expected.info[key], `info.${key} drifted from the pinned fixture`);
  }
  for (const field of statsFields) {
    const want = Number(expected.stats[field]);
    const live = Number(stats[field]);
    assert.ok(Number.isFinite(live), `${field} missing from live stats`);
    const scale = Math.max(1, Math.abs(want));
    assert.ok(
      Math.abs(live - want) / scale <= 1e-6,
      `${field} drifted from the pinned fixture: ${want} -> ${live}`,
    );
  }
  const defaults = await client.getStats();
  assert.ok("Spirit" in defaults, "default getStats must include Spirit");
  assert.ok("DeflectChance" in defaults, "default getStats must include DeflectChance");

  await client.setFlaskActive(1, true);
  await client.setFlaskActive(1, false);
  const charm = populated.find((item) => String(item.slot ?? "").startsWith("Charm"));
  if (charm?.slot) {
    await client.setFlaskActive(0, true, String(charm.slot));
    await client.setFlaskActive(0, false, String(charm.slot));
  }

  await client.setConfig({ enemyIsBoss: "Pinnacle", enemyLevel: 82 });
  const config = await client.getConfig();
  assert.equal(String(config.enemyIsBoss), "Pinnacle");
  assert.equal(Number(config.enemyLevel), 82);
  const fakeContext = { ensureLuaClient: async () => {}, getLuaClient: () => client };
  let banditText = "";
  try {
    const result = await handleSetConfig(fakeContext, { config_name: "bandit", value: "None" });
    banditText = result?.content?.[0]?.text ?? JSON.stringify(result);
  } catch (error) {
    banditText = error instanceof Error ? error.message : String(error);
  }
  assert.match(banditText, /does not exist in PoE2/);

  const restored = await client.setTree({
    ...tree,
    weaponSets: { 1: tree.weaponSet1, 2: tree.weaponSet2 },
  });
  assert.equal(restored.weaponSet1?.length, 24);
  assert.equal(restored.weaponSet2?.length, 24);
  const restoredStats = await client.getStats(["Life", "TotalEHP"]);
  log(`setTree round-trip: Life=${restoredStats.Life} EHP=${restoredStats.TotalEHP}`);
  const withoutSet2 = await client.setTree({
    ...tree,
    weaponSets: { 1: tree.weaponSet1, 2: [] },
  });
  assert.equal(withoutSet2.weaponSet1?.length, 24);
  assert.equal(withoutSet2.weaponSet2?.length, 0);
  const restoredAgain = await client.setTree({
    ...tree,
    weaponSets: { 1: tree.weaponSet1, 2: tree.weaponSet2 },
  });
  assert.equal(restoredAgain.weaponSet1?.length, 24);
  assert.equal(restoredAgain.weaponSet2?.length, 24);

  const handlerContext = { ensureLuaClient: async () => {}, getLuaClient: () => client };
  await handleLuaSetTree(handlerContext, {
    nodes: tree.nodes,
    classId: tree.classId,
    ascendClassId: tree.ascendClassId,
    weaponSet1: tree.weaponSet1,
    weaponSet2: tree.weaponSet2,
  });
  const handlerTree = await client.getTree();
  assert.equal(handlerTree.weaponSet1?.length, 24, "lua_set_tree must accept lua_get_tree weaponSet1");
  assert.equal(handlerTree.weaponSet2?.length, 24, "lua_set_tree must accept lua_get_tree weaponSet2");

  // 58714 = Grenadier, a leaf in the reference's weapon-set 2 (degree 1 in
  // TreeData/0_5), so removing it cannot disconnect other nodes.
  const set2Leaf = 58714;
  assert.ok(tree.weaponSet2.includes(set2Leaf), "reference set2 no longer contains 58714");
  const removed = await client.updateTreeDelta({ removeNodes: [set2Leaf] });
  assert.equal(removed.tree.weaponSet2?.length, 23);
  assert.equal(removed.tree.nodes.length, 151);
  const readded = await client.updateTreeDelta({ addNodes: [set2Leaf], weaponSet: 2 });
  assert.equal(readded.tree.weaponSet2?.length, 24);
  assert.equal(readded.tree.nodes.length, 152);
  const noop = await client.updateTreeDelta({ addNodes: [set2Leaf] });
  assert.ok(noop.tree.weaponSet2.includes(set2Leaf), "a no-op re-add must keep the node in weapon set 2");
  assert.equal(noop.tree.nodes.length, 152);
  const readdedStats = await client.getStats(["Life", "TotalEHP"]);
  log(`weapon-set delta: Life=${readdedStats.Life} EHP=${readdedStats.TotalEHP}`);

  const roundTrip = join(referenceDir, "round-trip.xml");
  await client.saveBuild(roundTrip, true);
  await client.loadBuildXml(readFileSync(roundTrip, "utf8"), "reference-round-trip");
  const after = await client.getStats(statsFields);
  const roundTripXml = readFileSync(roundTrip, "utf8");
  assert.equal((roundTripXml.match(/^Rune:/gm) ?? []).length, runeCount, "runes must survive save/load");
  for (const field of statsFields) {
    const beforeValue = Number(stats[field]);
    const afterValue = Number(after[field]);
    if (!Number.isFinite(beforeValue) || !Number.isFinite(afterValue)) continue;
    const scale = Math.max(1, Math.abs(beforeValue));
    assert.ok(
      Math.abs(beforeValue - afterValue) / scale <= 1e-6,
      `${field} changed on round-trip: ${beforeValue} -> ${afterValue}`,
    );
  }

  log(
    `PASS reference: tree=${tree.nodes.length} (spec ${expected.tree.specNodes}, sets ${expected.tree.weaponSet1}/${expected.tree.weaponSet2}), items=${items.length}, groups=${skills.groups.length}, Life=${stats.Life}, EHP=${stats.TotalEHP}, Spirit=${stats.Spirit}`,
  );
} catch (error) {
  log(`FAIL reference: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await client.stop().catch(() => {});
}
