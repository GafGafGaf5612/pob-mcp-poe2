// Live gate for the PoB2 parity tools: sets, loadouts, minions, power report,
// breakdown, compare session and tree conversion. Runs against the installed
// PoB2 through the same Lua bridge the MCP server uses.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import zlib from "node:zlib";

process.env.POB_GAME = "poe2";

const { PoBLuaApiClient } = await import("../../build/pobLuaBridge.js");
const { simulateVolley, simulateReflect, simulateSurvive } = await import("../../build/services/poe2Simulation.js");

const root = process.env.POB2_ROOT || join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
const client = new PoBLuaApiClient({
  cwd: root,
  cmd: process.env.POB_CMD || "E:\\pob-mcp\\tools\\luajit\\luajit.exe",
  args: [resolve("lua/vanilla_stdio_bridge.lua")],
  env: { POB_GAME: "poe2", POB2_ROOT: root },
  timeoutMs: 180000,
});

const referencePath = resolve("builds/2026-11-23_poe2-port/reference/reference.xml");
const minionPath = resolve("builds/2026-12-05_act1-singletarget/stage2/Raise_Zombie_witch_b3_best.xml");
const referenceXml = readFileSync(referencePath, "utf8");
const minionXml = readFileSync(minionPath, "utf8");
const whiteBow = readFileSync(resolve("tests/fixtures/poe2/trade2-item-text.txt"), "utf8");

const find = (list, predicate, what) => {
  const value = list.find(predicate);
  assert.ok(value, `${what} not found in ${JSON.stringify(list)}`);
  return value;
};

try {
  await client.start();

  // --- sets and loadouts on the reference build ---------------------------
  await client.loadBuildXml(referenceXml, "parity-ref");

  let sets = await client.setManage({ kind: "item", action: "list" });
  assert.ok(sets.sets.length >= 1, "reference should have an item set");

  sets = await client.setManage({ kind: "item", action: "create", name: "Parity Item" });
  const parityItem = find(sets.sets, (s) => s.title === "Parity Item", "created item set");
  assert.equal(sets.activeId, parityItem.id, "create should activate the new item set");

  sets = await client.setManage({ kind: "item", action: "copy", id: parityItem.id, name: "Parity Copy", activate: true });
  const parityCopy = find(sets.sets, (s) => s.title === "Parity Copy", "copied item set");
  assert.equal(sets.activeId, parityCopy.id);

  sets = await client.setManage({ kind: "item", action: "rename", id: parityCopy.id, name: "Parity Renamed" });
  find(sets.sets, (s) => s.title === "Parity Renamed", "renamed item set");

  sets = await client.setManage({ kind: "item", action: "delete", id: parityCopy.id });
  assert.ok(!sets.sets.some((s) => s.id === parityCopy.id), "copied item set should be gone");

  for (const kind of ["skill", "config"]) {
    const created = await client.setManage({ kind, action: "create", name: `Parity ${kind}` });
    assert.ok(created.sets.some((s) => s.title === `Parity ${kind}`), `${kind} set not created`);
  }

  let loadouts = await client.loadoutManage({ action: "create", name: "Parity Loadout" });
  const createdLoadout = find(loadouts.loadouts, (l) => l.name === "Parity Loadout", "created loadout");
  assert.ok(createdLoadout.specId && createdLoadout.itemSetId && createdLoadout.skillSetId && createdLoadout.configSetId);

  loadouts = await client.loadoutManage({ action: "rename", copyFrom: "Parity Loadout", name: "Parity Loadout 2" });
  find(loadouts.loadouts, (l) => l.name === "Parity Loadout 2", "renamed loadout");

  loadouts = await client.loadoutManage({ action: "select", name: "Parity Loadout 2" });
  assert.ok(loadouts.loadouts.some((l) => l.name === "Parity Loadout 2" && l.active), "loadout should be active");

  loadouts = await client.loadoutManage({ action: "delete", name: "Parity Loadout 2" });
  assert.ok(!loadouts.loadouts.some((l) => l.name === "Parity Loadout 2"), "loadout should be gone");
  console.log("PASS sets/loadouts");

  // --- power report and breakdown on the untouched reference --------------
  await client.loadBuildXml(referenceXml, "parity-power");

  const stats = await client.powerReport({ action: "list" });
  assert.ok(stats.stats.length > 10, "power stat list should be populated");
  assert.ok(stats.stats.some((s) => s.stat === "CombinedDPS"), "CombinedDPS stat missing");

  const report = await client.powerReport({ action: "report", stat: "CombinedDPS", limit: 10 });
  assert.ok("nodes" in report, "report should return nodes");
  assert.ok(report.total > 0, "power report should scan nodes");
  assert.ok(report.nodes.length > 0 && report.nodes.length <= 10);
  assert.ok(report.ms >= 0);

  const breakdownList = await client.breakdown({ action: "list" });
  assert.ok(breakdownList.count > 50, "breakdown key list should be large");
  const life = await client.breakdown({ action: "get", key: "Life" });
  assert.ok(Array.isArray(life.lines) && life.lines.length > 0, "Life breakdown should have lines");
  await assert.rejects(() => client.breakdown({ action: "get", key: "NotAKey" }), /Available:/);
  console.log("PASS power report/breakdown");

  // --- compare session -----------------------------------------------------
  await client.loadBuildXml(referenceXml, "parity-compare");
  let compare = await client.compareManage({ action: "import_xml", xml: referenceXml, label: "copy" });
  assert.equal(compare.count, 1, "one comparison build expected");

  const summary = await client.compareManage({ action: "summary", index: 1 });
  assert.equal(summary.label, "copy");
  assert.ok(Array.isArray(summary.stats) && summary.stats.length > 0, "summary stats missing");
  assert.ok(summary.tree.primaryNodes > 0, "tree node count missing");
  assert.equal(summary.tree.primaryNodes, summary.tree.compareNodes, "identical build should have equal node counts");

  const configDiff = await client.compareManage({ action: "config_diff", index: 1 });
  assert.equal(configDiff.count, 0, "identical build should have an empty config diff");

  await client.compareManage({ action: "copy_spec", index: 1, andUse: false });
  await client.compareManage({ action: "copy_item", index: 1, slot: "Helmet", andUse: false });

  compare = await client.compareManage({ action: "select", index: 1 });
  assert.equal(compare.activeIndex, 1);
  compare = await client.compareManage({ action: "remove", index: 1 });
  assert.equal(compare.count, 0, "comparison build should be removed");
  console.log("PASS compare");

  // --- tree conversion -----------------------------------------------------
  await client.loadBuildXml(referenceXml, "parity-tree");
  const versions = await client.listTreeVersions();
  assert.ok(versions.versions.length >= 2, "tree version list expected");
  assert.ok(versions.current);

  const before = (await client.listSpecs()).specs.length;
  const converted = await client.convertTreeVersion({ version: "0_1", remove: false });
  assert.equal(converted.specs.length, before + 1, "conversion should add a spec");
  assert.equal(converted.specs.find((s) => s.active)?.treeVersion, "0_1");
  console.log("PASS tree conversion");

  // --- minions -------------------------------------------------------------
  await client.loadBuildXml(minionXml, "parity-minion");
  const options = await client.minionOptions();
  assert.ok(options.minionList.some((m) => m.id === "RaisedZombie"), "Raised Zombie missing");
  assert.ok(options.minionCombinedDPS > 0, "minion DPS should be positive");

  const selected = await client.minionManage({ action: "select", minionId: "RaisedZombie" });
  assert.equal(selected.current.minionId, "RaisedZombie");

  // PoB2 only offers the minion-skill dropdown when activeSkill.minion exists;
  // Raise Zombie in 0.23.1 does not expose one, so this branch is conditional.
  if (options.minionSkills.length > 0) {
    const withSkill = await client.minionManage({ action: "set_skill", skillIndex: 1 });
    assert.equal(withSkill.current.skillIndex, 1);
  }

  const minionSets = await client.setManage({ kind: "item", action: "create", name: "Minion Gear", activate: false });
  const minionSet = find(minionSets.sets, (s) => s.title === "Minion Gear", "minion item set");

  const afterEquip = await client.minionManage({
    action: "equip_item",
    itemSetId: minionSet.id,
    itemText: whiteBow,
  });
  assert.ok(afterEquip.itemSets.some((s) => s.id === minionSet.id), "minion item set vanished");

  await client.selectItemSet(minionSet.id);
  const equipped = await client.getItems();
  assert.ok(equipped.length > 0, "equipped item should be readable from the minion item set");

  const spectreSearch = await client.minionLibrary({ kind: "spectre", action: "search", query: "Lightless" });
  if (spectreSearch.total > 0) {
    const spectreId = spectreSearch.minions[0].id;
    await client.minionLibrary({ kind: "spectre", action: "add", id: spectreId });
    const library = await client.minionLibrary({ kind: "spectre", action: "list" });
    assert.ok(library.minions.some((minion) => minion.id === spectreId), "spectre should be added");
    await client.minionLibrary({ kind: "spectre", action: "remove", id: spectreId });
  }
  console.log("PASS minions");

  // --- share code, calcs rows, item DB, runes, party, undo -----------------
  await client.loadBuildXml(referenceXml, "parity-extras");

  const codeXml = await client.exportBuildXml();
  assert.ok(codeXml.includes("<PathOfBuilding2"));
  const shareCode = zlib.deflateSync(Buffer.from(codeXml, "utf8")).toString("base64url");
  assert.ok(shareCode.length > 100);
  const reimported = await client.importCode(shareCode, "share-roundtrip");
  assert.ok(reimported, "share code should round-trip through PoB2 import");

  const calcs = await client.calcsRows({});
  assert.ok(calcs.count > 10, "calcs rows should be populated");
  assert.ok(calcs.sections.length > 0, "calcs sections missing");

  const db = await client.itemDb({ source: "both", query: "a", limit: 5 });
  assert.ok(db.total > 0, "local item DB should have matches");
  assert.ok(db.items.length <= 5);

  const dbAddName = db.items[0].name;
  const dbAdded = await client.itemDb({ action: "add", name: dbAddName });
  assert.equal(dbAdded.action, "add");
  assert.ok((dbAdded.raw ?? "").includes(dbAddName.split(",")[0].trim()));

  const bases = await client.craft({ action: "list_bases", query: "Crimson", limit: 5 });
  assert.ok(bases.total > 0, "base DB should contain Crimson bases");
  const created = await client.craft({
    action: "create_item",
    base: "Crimson Amulet",
    name: "Parity Crafted",
    rarity: "RARE",
    mods: ["+10 to maximum Life"],
    slot: "Amulet",
  });
  assert.match(created.raw, /Parity Crafted/);
  const notables = await client.searchNodes({ keyword: "life", nodeType: "notable", maxResults: 1 });
  const notable = notables.nodes?.[0]?.name;
  if (notable) {
    const anointed = await client.craft({ action: "anoint", slot: "Amulet", node: notable });
    assert.match(anointed.raw, /Allocates/);
  }
  const corrupted = await client.craft({
    action: "corrupt",
    slot: "Amulet",
    mods: ["+1 to Level of all Skill Gems"],
  });
  assert.match(corrupted.raw, /Corrupted/);
  assert.match(corrupted.raw, /\+1 to Level of all Skill Gems/);
  await assert.rejects(() => client.craft({ action: "corrupt", slot: "Amulet" }), /requires mods/);

  const attributeList = await client.switchAttributeNode({});
  assert.equal(attributeList.action, "list");
  assert.ok((attributeList.nodes ?? []).length > 0, "tree should expose attribute nodes");
  const allocatedAttribute = (attributeList.nodes ?? []).find((node) => node.allocated);
  if (allocatedAttribute) {
    const next = allocatedAttribute.attributeIndex === 1 ? 2 : 1;
    const switched = await client.switchAttributeNode({ nodeId: allocatedAttribute.nodeId, attributeIndex: next });
    assert.equal(switched.action, "set");
    assert.equal(switched.attributeIndex, next);
  }

  const volley = await simulateVolley(client, { monster_level: 80 });
  assert.ok(volley.projectile.types.Physical.hitsToDie >= 0);
  assert.ok(volley.spell.pack7 >= 0 && volley.spell.pack7 <= 1);
  const reflect = await simulateReflect(client, { reflection_prevention: { physical: 0.5, elemental: 0.5 } });
  assert.ok(reflect.groups.length > 0);
  const survive = await simulateSurvive(client, { max_attacks: 5 });
  assert.equal(typeof survive.trauma, "boolean");

  const runeList = await client.runes({ action: "list", slot: "Helmet" });
  assert.ok(runeList.socketCount >= 1, "reference helmet should have sockets");
  if (runeList.valid.length > 0) {
    const rune = runeList.valid[0].name;
    const set = await client.runes({ action: "set", slot: "Helmet", index: 1, rune });
    assert.equal(set.runes[0], rune);
    const cleared = await client.runes({ action: "clear", slot: "Helmet", index: 1 });
    assert.equal(cleared.runes[0], "None");
  }

  const party0 = await client.party({ action: "get" });
  assert.ok(party0.data && "aura" in party0.data, "party get should return fields");
  const party1 = await client.party({ action: "set", data: { aura: "Hatred" } });
  assert.equal(party1.enableExportBuffs, false);
  const party2 = await client.party({ action: "get" });
  assert.match(party2.data.aura, /Hatred/);
  await client.party({ action: "clear" });

  const undo0 = await client.undoRedo({ tab: "items", action: "status" });
  assert.equal(undo0.tab, "items");
  assert.ok(undo0.undoDepth >= 0);
  console.log("PASS extras (share code, calcs, item DB, runes, party, undo)");

  // --- persistence ---------------------------------------------------------
  await client.selectItemSet(1);
  await client.loadBuildXml(referenceXml, "parity-save");
  await client.setManage({ kind: "item", action: "create", name: "Persist Item" });
  await client.loadoutManage({ action: "create", name: "Persist Loadout" });
  const saved = await client.exportBuildXml();
  assert.match(saved, /Persist Item/);
  assert.match(saved, /Persist Loadout/);

  await client.loadBuildXml(saved, "parity-reload");
  const reloadedSets = await client.setManage({ kind: "item", action: "list" });
  assert.ok(reloadedSets.sets.some((s) => s.title === "Persist Item"), "set did not survive reload");
  const reloadedLoadouts = await client.loadoutManage({ action: "list" });
  assert.ok(reloadedLoadouts.loadouts.some((l) => l.name === "Persist Loadout"), "loadout did not survive reload");
  console.log("PASS persistence");

  console.log("PASS pob2 parity (sets, loadouts, minions, power, breakdown, compare, tree, persistence)");
} finally {
  await client.stop().catch(() => {});
}
