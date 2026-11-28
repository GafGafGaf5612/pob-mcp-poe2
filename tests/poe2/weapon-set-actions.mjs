// Live PoE2 weapon-set action gate: switching the active weapon set must
// change stats and A->B->A must restore them.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { PoBLuaApiClient } from "../../build/pobLuaBridge.js";

const root =
  process.env.POB2_ROOT ||
  join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
const fixture =
  [
    resolve("tests/fixtures/weapon-swap.xml"),
    resolve("builds/2026-11-28_weapon-set-eval/sticky-oil.xml"),
  ].find((candidate) => existsSync(candidate)) ?? "";
if (!existsSync(root) || !existsSync(fixture)) {
  const message = `PoB2 install or weapon-set fixture missing (${root}; ${fixture})`;
  if (process.env.REQUIRE_LIVE === "1") {
    console.error(`FAIL: ${message}`);
    process.exit(1);
  }
  console.log(`SKIP: ${message}`);
  process.exit(0);
}

const client = new PoBLuaApiClient({
  cwd: root,
  cmd: process.env.POB_CMD || "E:\\pob-mcp\\tools\\luajit\\luajit.exe",
  args: [resolve("lua/vanilla_stdio_bridge.lua")],
  env: { POB_GAME: "poe2", POB2_ROOT: root },
  timeoutMs: 180000,
});

const stats = ["Life", "TotalEHP"];
const close = (a, b) =>
  Object.keys(b)
    .filter((k) => typeof b[k] === "number")
    .every((k) => Math.abs((a[k] ?? 0) - b[k]) <= 1e-6 * Math.max(1, Math.abs(b[k])));

try {
  await client.start();
  await client.loadBuildXml(readFileSync(fixture, "utf8"), "sticky-oil");

  const before = await client.getStats(stats);
  const sets = await client.listItemSets();
  assert.equal(
    sets.itemSets.find((s) => s.active).useSecondWeaponSet,
    false,
    "fixture starts on weapon set 1",
  );

  const after = await client.setWeaponSet(true);
  assert.equal(
    after.itemSets.find((s) => s.active).useSecondWeaponSet,
    true,
    "active item set must report weapon set 2",
  );

  const set2 = await client.getStats(stats);
  assert.ok(
    !close(set2, before),
    "weapon set 2 must change at least one of Life/TotalEHP",
  );

  await client.setWeaponSet(false);
  const restored = await client.getStats(stats);
  assert.ok(
    close(restored, before),
    `A->B->A must restore the same Life/TotalEHP (before=${JSON.stringify(before)} restored=${JSON.stringify(restored)})`,
  );

  const skills = await client.getSkills();
  const groupIndex = skills.groups[0].index;
  assert.ok(Array.isArray(skills.groups[0].skillTypes), "get_skills must expose skillTypes");
  assert.ok(Array.isArray(skills.groups[0].weaponTypes), "get_skills must expose weaponTypes");
  assert.ok(Array.isArray(skills.groups[0].supportGems), "get_skills must expose supportGems");
  const crossbow = skills.groups.find((group) =>
    (group.gems || []).some((gem) => gem.name === "Crossbow Shot"),
  );
  assert.ok(crossbow, "fixture must contain Crossbow Shot");
  assert.ok(
    crossbow.weaponTypes.some((types) => types.includes("Crossbow")),
    `Crossbow Shot weaponTypes must name Crossbow, got ${JSON.stringify(crossbow.weaponTypes)}`,
  );

  const metaGroup = skills.groups.find((group) =>
    (group.gems || []).some((gem) => gem.name === "Cast on Dodge"),
  );
  assert.ok(metaGroup, "fixture must contain Cast on Dodge");
  const metaGem = metaGroup.gems.find((gem) => gem.name === "Cast on Dodge");
  assert.ok(metaGem, "Cast on Dodge gem must be listed");
  await client.setGemEnabled({
    groupIndex: metaGroup.index,
    gemIndex: metaGem.index,
    enabled: false,
  });
  const disabled = (await client.getSkills()).groups.find(
    (group) => group.index === metaGroup.index,
  );
  assert.ok(
    !disabled.supportGems.some((name) => /^Cast on Dodge/i.test(name)),
    "a disabled meta gem must not appear in supportGems",
  );
  await client.setGemEnabled({
    groupIndex: metaGroup.index,
    gemIndex: metaGem.index,
    enabled: true,
  });
  const reenabled = (await client.getSkills()).groups.find(
    (group) => group.index === metaGroup.index,
  );
  assert.ok(
    reenabled.supportGems.some((name) => /^Cast on Dodge/i.test(name)),
    "a re-enabled meta gem must appear in supportGems",
  );

  const blasphemy = skills.groups.find((group) => /Blasphemy/.test(group.label));
  assert.ok(blasphemy, "fixture must contain a Blasphemy group");
  await client.setSocketGroupEnabled({ groupIndex: blasphemy.index, enabled: false });
  const disabledMeasure = await client.measureWeaponSets({});
  const disabledBlasphemy = disabledMeasure.groups.find(
    (group) => group.groupIndex === blasphemy.index,
  );
  assert.equal(disabledBlasphemy.enabled, false, "a disabled group must report enabled=false");
  await client.setSocketGroupEnabled({ groupIndex: blasphemy.index, enabled: true });

  await client.setSkillSlot(groupIndex, "Weapon 1");
  assert.equal((await client.getSkills()).groups[0].slot, "Weapon 1");
  await assert.rejects(() => client.setSkillSlot(groupIndex, "Not A Slot"));
  await client.setSkillSlot(groupIndex, null);
  assert.ok((await client.getSkills()).groups[0].slot == null, "slot must be cleared");

  console.log(
    `PASS weapon-set action: set1=${JSON.stringify(before)} set2=${JSON.stringify(set2)}`,
  );
} finally {
  await client.stop().catch(() => {});
}
