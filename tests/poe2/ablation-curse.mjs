#!/usr/bin/env node
// Live ablation: the engine already applies the enabled persistent curse, so
// the model must not add a second resistance delta.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { PoBLuaApiClient } from "../../build/pobLuaBridge.js";
import { assignGroups, measureBuildWeaponSets } from "../../build/services/weaponSetService.js";
import { combineBossDps } from "../../build/services/crossSetEffects.js";

const root =
  process.env.POB2_ROOT ||
  join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
const fixture =
  [
    resolve("tests/fixtures/weapon-swap.xml"),
    resolve("builds/2026-11-28_weapon-set-eval/sticky-oil.xml"),
  ].find((candidate) => existsSync(candidate)) ?? "";
if (!existsSync(root) || !existsSync(fixture)) {
  const message = `PoB2 install or weapon-swap fixture missing (${root}; ${fixture})`;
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

const config = {
  enemyIsBoss: "Pinnacle",
  enemyLevel: 82,
  enemyFireResist: 50,
  enemyColdResist: 50,
  enemyLightningResist: 50,
  enemyChaosResist: 0,
};

try {
  await client.start();
  await client.loadBuildXml(readFileSync(fixture, "utf8"), "weapon-swap");
  const skills = await client.getSkills();
  const primary = skills.groups.find((group) =>
    (group.skills || []).some((name) => name === "Flameblast"),
  );
  assert.ok(primary, "fixture must contain Flameblast");
  const curse = skills.groups.find((group) => /Blasphemy/.test(group.label));
  assert.ok(curse, "fixture must contain a Blasphemy group");

  await client.setConfig(config);
  await client.setMainSelection({ mainSocketGroup: primary.index });
  const enabled = (await client.getStats(["CombinedDPS"])).CombinedDPS;
  await client.setSocketGroupEnabled({ groupIndex: curse.index, enabled: false });
  const disabled = (await client.getStats(["CombinedDPS"])).CombinedDPS;
  await client.setSocketGroupEnabled({ groupIndex: curse.index, enabled: true });
  const back = (await client.getStats(["CombinedDPS"])).CombinedDPS;
  assert.ok(enabled > disabled, `curse must raise DPS: ${enabled} vs ${disabled}`);
  assert.ok(
    Math.abs(back - enabled) <= 1e-6 * Math.max(1, enabled),
    "re-enabling the curse must restore the DPS",
  );

  const measurement = await measureBuildWeaponSets(client, {
    baseline: {
      enemyIsBoss: "None",
      enemyLevel: 79,
      enemyDamageType: "Average",
      enemyPhysicalDamage: 0,
      enemyFireDamage: 0,
      enemyColdDamage: 0,
      enemyLightningDamage: 0,
      enemyChaosDamage: 0,
      enemyFireResist: 0,
      enemyColdResist: 0,
      enemyLightningResist: 0,
      enemyChaosResist: 0,
    },
    config,
  });
  assert.ok(measurement.restored, "measurement must restore the build");
  const assigned = assignGroups({
    groups: measurement.groups,
    weaponTypes: measurement.weaponTypes,
  });
  const cross = combineBossDps({
    groups: assigned,
    primaryGroupIndex: primary.index,
    clearGroupIndex: primary.index,
  });
  assert.ok(cross.appliedEffects.includes("curse"), "the curse must be recorded as applied");
  assert.equal(cross.resistanceDelta, 0, "the model must not add a second curse delta");
  assert.ok(
    Math.abs(cross.dps - enabled) <= 1e-3 * Math.max(1, enabled),
    `model DPS ${cross.dps} must equal the engine DPS ${enabled}`,
  );

  console.log(
    `PASS curse ablation: enabled=${enabled.toFixed(2)} disabled=${disabled.toFixed(2)} ` +
      `model=${cross.dps.toFixed(2)} delta=${cross.resistanceDelta}`,
  );
} finally {
  await client.stop().catch(() => {});
}
