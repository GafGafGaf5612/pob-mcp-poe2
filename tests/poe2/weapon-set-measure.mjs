// Live PoE2 weapon-set measurement gate: every group is measured in the set
// that owns its slot, and the build is restored afterwards.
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

const stats = ["Life", "TotalEHP", "CombinedDPS"];
const close = (a, b) =>
  Object.keys(b)
    .filter((k) => typeof b[k] === "number")
    .every((k) => Math.abs((a[k] ?? 0) - b[k]) <= 1e-6 * Math.max(1, Math.abs(b[k])));

try {
  await client.start();
  await client.loadBuildXml(readFileSync(fixture, "utf8"), "sticky-oil");

  const skills = await client.getSkills();
  await client.setSkillSlot(skills.groups[0].index, "Weapon 1");
  const before = await client.getStats(stats);
  const m = await client.measureWeaponSets({});

  assert.ok(m.restored, "measurement must restore the build");
  assert.ok(m.groups.length > 0, "measurement must return groups");
  assert.ok(
    Array.isArray(m.weaponTypes["1"]) && Array.isArray(m.weaponTypes["2"]),
    "measurement must report equipped weapon types per set",
  );

  const crossbow = m.groups.find((x) => x.label === "Crossbow Shot");
  assert.ok(crossbow, "measurement must label Crossbow Shot");
  assert.ok(
    crossbow.weaponTypes.some((types) => types.includes("Crossbow")),
    `Crossbow Shot weaponTypes must name Crossbow, got ${JSON.stringify(crossbow.weaponTypes)}`,
  );
  const meta = m.groups.find((x) =>
    x.supportGems.some((name) => /^Cast on Dodge/i.test(name)),
  );
  assert.ok(meta, "meta/trigger gems must be visible in supportGems");

  const g = m.groups.find((x) => x.slot === "Weapon 1 Swap") ?? m.groups[0];
  assert.ok(g.perSet["1"] && g.perSet["2"], "every group must have both set entries");
  assert.ok(
    g.perSet["1"].defense?.maximumHitTaken?.Physical > 0,
    "defense must be measured per group",
  );
  assert.ok(
    Number.isFinite(g.perSet["1"].defense?.shockAvoidChance),
    "shock avoid chance must be measured",
  );

  const differs = m.groups.some(
    (x) =>
      Math.abs((x.perSet["1"].combinedDps ?? 0) - (x.perSet["2"].combinedDps ?? 0)) >
      0.01,
  );
  assert.ok(differs, "at least one group must differ between weapon sets");

  const slotted = m.groups.find(
    (x) => x.slot === "Weapon 1" || x.slot === "Weapon 1 Swap",
  );
  if (slotted) {
    const inactiveSet = slotted.slot.endsWith("Swap") ? "1" : "2";
    assert.equal(
      slotted.perSet[inactiveSet].available,
      false,
      "a group in the inactive weapon set must be skipped, not measured through the main-skill exception",
    );
  }

  assert.ok(
    close(await client.getStats(stats), before),
    "measurement must restore the same stats",
  );

  const beforeInvalid = await client.getStats(stats);
  await assert.rejects(
    () => client.measureWeaponSets({ config: { enemyPhysicalResist: -20 } }),
    /config rejected/,
    "an unknown config key must be rejected",
  );
  assert.ok(
    close(await client.getStats(stats), beforeInvalid),
    "a rejected config must still restore the build",
  );

  await client.setSkillSlot(skills.groups[0].index, null);

  console.log(
    `PASS weapon-set measure: groups=${m.groups.length} weaponTypes=${JSON.stringify(m.weaponTypes)} restored=${m.restored}`,
  );
} finally {
  await client.stop().catch(() => {});
}
