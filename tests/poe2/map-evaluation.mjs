// Live PoE2 map evaluation gate: both weapon sets are measured and the
// result carries finite axes, gates and assumptions.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { PoBLuaApiClient } from "../../build/pobLuaBridge.js";
import { evaluateMap } from "../../build/services/mapEvaluationService.js";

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

try {
  await client.start();
  await client.loadBuildXml(readFileSync(fixture, "utf8"), "sticky-oil");

  const result = await evaluateMap(client, {
    mapTier: 15,
    mapMods: 6,
    boss: "The Arbiter of Ash",
    targetMapMinutes: 8,
    maxMapMinutes: 16,
    targetBossSeconds: 30,
    targetMapBossSeconds: 10,
    ehpBuffer: 0.2,
    rSat: 2,
    policy: "auto",
  });

  assert.ok(["pass", "fail", "risk"].includes(result.verdict), `verdict ${result.verdict}`);
  if (result.verdict === "fail") {
    assert.equal(result.score, null, `a failed build must not have a score (got ${result.score})`);
  } else {
    assert.ok(Number.isFinite(result.score), `score ${result.score}`);
  }
  assert.ok(result.assumptions.length > 0, "assumptions must not be empty");
  assert.ok(result.notModeled.length > 0, "not_modeled must not be empty");
  assert.ok(Array.isArray(result.sanityWarnings), "sanity_warnings must be an array");
  assert.ok(result.metrics.tClearMinutes > 0, `T_clear ${result.metrics.tClearMinutes}`);
  assert.ok(result.metrics.dpsBoss > 0, `DPS_boss ${result.metrics.dpsBoss}`);
  assert.ok(result.metrics.mapBossDps > 0, `DPS_map_boss ${result.metrics.mapBossDps}`);
  assert.ok(result.metrics.ehpMargin > 0, `EHP_margin ${result.metrics.ehpMargin}`);
  assert.ok(result.metrics.rScore <= 2, `R_score ${result.metrics.rScore}`);
  assert.ok(result.riskFlags.includes("shock_risk"), `risk_flags ${result.riskFlags}`);
  assert.ok(result.appliedEffects.includes("curse"), `applied_effects ${result.appliedEffects}`);
  assert.ok(
    result.notModeled.some((line) => /Cast on Dodge/.test(line)),
    `not_modeled must list the trigger group: ${result.notModeled}`,
  );
  assert.ok(
    Math.abs(
      result.metrics.tMapMinutes -
        (result.metrics.tClearMinutes + result.metrics.tBossSeconds / 60),
    ) < 0.01,
    "T_map must equal T_clear + T_boss",
  );

  const dump = process.env.MAP_EVAL_OUT;
  if (dump) writeFileSync(dump, JSON.stringify(result, null, 2), "utf8");

  const numOrNa = (value, digits = 2) =>
    value == null ? "n/a" : value.toFixed(digits);
  console.log(
    `PASS map evaluation: verdict=${result.verdict} score=${numOrNa(result.score, 3)} ` +
      `T_clear=${result.metrics.tClearMinutes.toFixed(2)}min T_map=${result.metrics.tMapMinutes.toFixed(2)}min ` +
      `DPS_boss=${Math.round(result.metrics.dpsBoss)} DPS_map_boss=${Math.round(result.metrics.mapBossDps)} ` +
      `EHP_margin=${numOrNa(result.metrics.ehpMargin)} R_score=${numOrNa(result.metrics.rScore)}`,
  );
  console.log("gates:", result.gates.map((g) => `${g.id}=${g.status}`).join(", "));
  console.log("sets:", result.sets.map((s) => `set${s.set}:${s.items.join("/")} dps=${Math.round(s.dpsBoss)}`).join(" | "));
  console.log("limiting:", result.limitingFactor);
  console.log("assumptions:", result.assumptions.join(" | "));
} finally {
  await client.stop().catch(() => {});
}
