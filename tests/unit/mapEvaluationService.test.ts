import assert from "node:assert/strict";
import { evaluateMap, scoreFor } from "../../src/services/mapEvaluationService.js";
import type { EvaluateMapOptions } from "../../src/services/mapEvaluationService.js";
import type { WeaponSetMeasurement, MeasuredWeaponGroup } from "../../src/types/weaponSet.js";

interface MockOptions {
  clearDps?: number;
  bossDps?: number;
  mapBossDps?: number;
  clearEhp?: number;
  bossEhp?: number;
  totalHits?: number;
  swapMs?: number;
  swapMod?: number;
  skillTypes?: string[];
  includeSecondary?: boolean;
  slot?: string;
  available1?: boolean;
  available2?: boolean;
  supportGems?: string[];
  totalDotDps?: number;
  igniteDuration?: number;
  bossDot?: boolean;
  radius?: number;
}

function defense(ehp: number, totalHits = 20) {
  if (ehp < 0) {
    // Negative sentinel: the engine returned no defence data at all.
    return {
      maximumHitTaken: {},
      dotEhp: {},
      totalNumberOfHits: undefined,
      effectiveMovementSpeedMod: 1.776,
      manaRegenRecovery: 100,
      manaLeechGainRate: 0,
      lifeRegenRecovery: 0,
      lifeLeechGainRate: 0,
      shockAvoidChance: 100,
      freezeAvoidChance: 100,
    };
  }
  return {
    maximumHitTaken: {
      Physical: ehp,
      Fire: ehp,
      Cold: ehp,
      Lightning: ehp,
      Chaos: ehp,
    },
    dotEhp: {
      Physical: ehp * 2,
      Fire: ehp * 2,
      Cold: ehp * 2,
      Lightning: ehp * 2,
      Chaos: ehp * 2,
    },
    totalNumberOfHits: totalHits,
    effectiveMovementSpeedMod: 1.776,
    manaRegenRecovery: 100,
    manaLeechGainRate: 0,
    lifeRegenRecovery: 0,
    lifeLeechGainRate: 0,
    shockAvoidChance: 100,
    freezeAvoidChance: 100,
  };
}

function setStats(
  dps: number,
  ehp: number,
  totalHits: number | undefined,
  totalDotDps: number,
  igniteDuration: number,
  radius = 4,
) {
  return {
    available: true,
    combinedDps: dps,
    speed: 2,
    areaOfEffectRadiusMetres: radius,
    projectileCount: 0,
    chainMax: 0,
    pierceCount: 0,
    totalDotDps,
    igniteDuration,
    manaCost: 10,
    manaUnreserved: 100,
    manaPerSecondCost: 5,
    manaRegenRecovery: 100,
    manaLeechGainRate: 0,
    lifeCost: 0,
    lifePerSecondCost: 0,
    lifeUnreserved: 1000,
    defense: defense(ehp, totalHits),
  };
}

function group(options: {
  dps: number;
  ehp: number;
  totalHits?: number;
  skillTypes?: string[];
  groupIndex?: number;
  label?: string;
  slot?: string;
  available1?: boolean;
  available2?: boolean;
  supportGems?: string[];
  totalDotDps?: number;
  igniteDuration?: number;
  radius?: number;
}): MeasuredWeaponGroup {
  const set1 =
    options.available1 === false
      ? { available: false, reason: "inactive weapon set" }
      : setStats(
          options.dps,
          options.ehp,
          options.totalHits,
          options.totalDotDps ?? 0,
          options.igniteDuration ?? 0,
          options.radius,
        );
  const set2 =
    options.available2 === true
      ? setStats(
          options.dps,
          options.ehp,
          options.totalHits,
          options.totalDotDps ?? 0,
          options.igniteDuration ?? 0,
          options.radius,
        )
      : { available: false, reason: "inactive weapon set" };
  return {
    groupIndex: options.groupIndex ?? 1,
    label: options.label ?? "Main",
    slot: options.slot ?? null,
    weaponTypes: [],
    skillTypes: options.skillTypes ?? ["Area", "Fire"],
    supportGems: options.supportGems ?? [],
    perSet: { "1": set1, "2": set2 },
  };
}

function measurement(
  options: MockOptions,
  dps: number,
  ehp: number,
): WeaponSetMeasurement {
  const groups = [
    group({
      dps,
      ehp,
      totalHits: options.totalHits,
      skillTypes: options.skillTypes,
      slot: options.slot,
      available1: options.available1,
      available2: options.available2,
      supportGems: options.supportGems,
      totalDotDps: options.totalDotDps,
      igniteDuration: options.igniteDuration,
      radius: options.radius,
    }),
  ];
  if (options.includeSecondary) {
    groups.push(
      group({
        dps: 0,
        ehp,
        groupIndex: 2,
        label: "Minions",
        skillTypes: ["Minion"],
      }),
    );
  }
  if (options.bossDot) {
    groups.push(
      group({
        dps: 100,
        ehp,
        groupIndex: 2,
        label: "Dot",
        skillTypes: ["Attack"],
        totalDotDps: 200,
        igniteDuration: 4,
      }),
    );
  }
  return {
    groups,
    weaponTypes: { "1": ["Staff"], "2": [] },
    weaponSwapSpeedMs: options.swapMs ?? 0,
    weaponSwapSpeedMod: options.swapMod ?? 1,
    activeItemSetId: 1,
    restored: true,
  };
}

function clientFor(options: MockOptions) {
  const clear = measurement(options, options.clearDps ?? 100_000, options.clearEhp ?? 1_000_000);
  const boss = measurement(
    options,
    options.bossDps ?? 1_000_000,
    options.bossEhp ?? options.clearEhp ?? 1_000_000,
  );
  const mapBoss = measurement(
    options,
    options.mapBossDps ?? 1_000_000,
    options.bossEhp ?? options.clearEhp ?? 1_000_000,
  );
  const volley = measurement(
    options,
    options.clearDps ?? 100_000,
    options.clearEhp ?? 1_000_000,
  );
  return {
    measureWeaponSets: async ({ config }: { config?: Record<string, unknown> }) => {
      if (config?.enemyPhysicalDamage != null) return volley;
      if (config?.enemyIsBoss === "Pinnacle") return boss;
      if (config?.enemyIsBoss === "Boss") return mapBoss;
      return clear;
    },
    getItems: async () => [],
  } as never;
}

const baseOptions: EvaluateMapOptions = {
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
};

describe("evaluateMap", () => {
  it("passes a fast, survivable build with finite score", async () => {
    const result = await evaluateMap(clientFor({}), baseOptions);
    assert.equal(result.verdict, "pass");
    assert.ok(result.score != null && Number.isFinite(result.score));
    assert.ok(result.metrics.tClearMinutes > 0);
    assert.ok(result.metrics.dpsBoss > 0);
  });

  it("fails when the map boss takes too long", async () => {
    const result = await evaluateMap(
      clientFor({ bossDps: 1, mapBossDps: 1 }),
      baseOptions,
    );
    assert.equal(result.verdict, "fail");
    assert.ok(result.gates.some((gate) => gate.id === "boss_kill" && gate.status === "fail"));
  });

  it("fails when the EHP margin is below the buffer", async () => {
    const result = await evaluateMap(clientFor({ clearEhp: 100, bossEhp: 100 }), baseOptions);
    assert.equal(result.verdict, "fail");
    assert.ok(result.gates.some((gate) => gate.id === "ehp" && gate.status === "fail"));
  });

  it("fails when the map time exceeds the maximum", async () => {
    const result = await evaluateMap(clientFor({ clearDps: 1 }), baseOptions);
    assert.equal(result.verdict, "fail");
    assert.ok(result.gates.some((gate) => gate.id === "map_time" && gate.status === "fail"));
  });

  it("reports missing scenario data as risk", async () => {
    const result = await evaluateMap(clientFor({ clearEhp: -1, bossEhp: -1 }), baseOptions);
    assert.equal(result.verdict, "risk");
  });

  it("uses a single area group for both clear and boss and records the fallback", async () => {
    const result = await evaluateMap(clientFor({}), baseOptions);
    assert.ok(result.metrics.dpsBoss > 0);
    assert.ok(result.assumptions.some((line) => /boss = clear fallback/.test(line)));
  });

  it("does not count the pinnacle DPS in T_clear and does not count clear DPS in DPS_boss", async () => {
    const fastClear = await evaluateMap(clientFor({ clearDps: 100_000 }), baseOptions);
    const slowClear = await evaluateMap(clientFor({ clearDps: 200_000 }), baseOptions);
    assert.equal(fastClear.metrics.dpsBoss, slowClear.metrics.dpsBoss);
    assert.notEqual(fastClear.metrics.tClearMinutes, slowClear.metrics.tClearMinutes);

    const lowBoss = await evaluateMap(clientFor({ bossDps: 10, mapBossDps: 1_000_000 }), baseOptions);
    const highBoss = await evaluateMap(clientFor({ bossDps: 1_000_000 }), baseOptions);
    assert.equal(lowBoss.metrics.tClearMinutes, highBoss.metrics.tClearMinutes);
  });

  it("saturates R_score at rSat", async () => {
    const result = await evaluateMap(clientFor({ clearEhp: 1_000_000_000 }), {
      ...baseOptions,
      rSat: 2,
    });
    assert.equal(result.metrics.rScore, 2);
  });

  it("uses the 250 ms weapon-swap fallback divided by the swap modifier", async () => {
    const result = await evaluateMap(clientFor({ swapMs: 0, swapMod: 1.25 }), baseOptions);
    assert.equal(result.metrics.weaponSwapSpeedMs, 200);
    assert.ok(result.assumptions.some((line) => /250 ms/.test(line)));
  });

  it("marks a stress-test band as risk, not pass", async () => {
    const result = await evaluateMap(
      clientFor({ clearEhp: 171, bossEhp: 1_000_000 }),
      baseOptions,
    );
    assert.equal(result.verdict, "risk");
  });

  it("fails a minion-only build and ignores a secondary minion group", async () => {
    const onlyMinions = await evaluateMap(
      clientFor({ skillTypes: ["Minion"], includeSecondary: false }),
      baseOptions,
    );
    assert.equal(onlyMinions.verdict, "fail");

    const secondary = await evaluateMap(
      clientFor({ includeSecondary: true }),
      baseOptions,
    );
    assert.equal(secondary.verdict, "pass");
    assert.ok(secondary.notModeled.includes("Minions"));
  });

  it("fails when the chosen clear group has zero DPS", async () => {
    const result = await evaluateMap(clientFor({ clearDps: 0 }), baseOptions);
    assert.equal(result.verdict, "fail");
  });

  it("picks the highest-DPS clear group, not the first one", async () => {
    const measurement = (dps: number, groupIndex: number, label: string) => ({
      groups: [group({ dps, ehp: 1_000_000, groupIndex, label })],
      weaponTypes: { "1": ["Staff"], "2": [] as string[] },
      weaponSwapSpeedMs: 0,
      weaponSwapSpeedMod: 1,
      activeItemSetId: 1,
      restored: true,
    });
    const low = measurement(100, 1, "Low");
    const high = measurement(10_000, 2, "High");
    const combined = { ...high, groups: [...low.groups, ...high.groups] };
    const client = {
      measureWeaponSets: async () => combined,
      getItems: async () => [],
    } as never;
    const result = await evaluateMap(client, baseOptions);
    assert.equal(result.metrics.mapBossDps, 10_000);
  });

  it("honours an explicit policy group and fails a missing policy group", async () => {
    const measurement = (dps: number, groupIndex: number, label: string) => ({
      groups: [group({ dps, ehp: 1_000_000, groupIndex, label })],
      weaponTypes: { "1": ["Staff"], "2": [] as string[] },
      weaponSwapSpeedMs: 0,
      weaponSwapSpeedMod: 1,
      activeItemSetId: 1,
      restored: true,
    });
    const first = measurement(100, 1, "Low");
    const second = measurement(10_000, 2, "High");
    const combined = { ...second, groups: [...first.groups, ...second.groups] };
    const client = {
      measureWeaponSets: async () => combined,
      getItems: async () => [],
    } as never;

    const lowBoss = await evaluateMap(client, { ...baseOptions, policy: { bossGroup: 1 } });
    assert.equal(lowBoss.metrics.dpsBoss, 100);
    assert.ok(!lowBoss.gates.some((gate) => gate.id === "policy"));

    const missing = await evaluateMap(client, { ...baseOptions, policy: { bossGroup: 99 } });
    assert.equal(missing.verdict, "fail");
    assert.ok(
      missing.gates.some(
        (gate) => gate.id === "policy" && gate.status === "fail" && /group 99/.test(gate.detail),
      ),
    );
  });

  it("records mods 7+ as not modelled and a short mod profile as conservative", async () => {
    const many = await evaluateMap(clientFor({}), { ...baseOptions, mapMods: 8 });
    assert.ok(many.notModeled.some((line) => /mods 7\+/.test(line)));

    const few = await evaluateMap(clientFor({}), { ...baseOptions, mapMods: 3 });
    assert.ok(few.assumptions.some((line) => /map_mods=3/.test(line)));
  });

  it("honours an explicit utility-group list", async () => {
    const main = group({ dps: 1000, ehp: 1_000_000, groupIndex: 1, label: "Main" });
    const curse = group({
      dps: 0,
      ehp: 1_000_000,
      groupIndex: 2,
      label: "Curse",
      skillTypes: ["Aura", "IsBlasphemy", "Persistent"],
    });
    const measurement = {
      groups: [main, curse],
      weaponTypes: { "1": ["Staff"], "2": [] as string[] },
      weaponSwapSpeedMs: 0,
      weaponSwapSpeedMod: 1,
      activeItemSetId: 1,
      restored: true,
    };
    const client = {
      measureWeaponSets: async () => measurement,
      getItems: async () => [],
    } as never;

    const applied = await evaluateMap(client, {
      ...baseOptions,
      policy: { utilityGroups: [2] },
    });
    assert.ok(applied.appliedEffects.includes("curse"));
    assert.equal(applied.metrics.dpsBoss, 1000);

    const blocked = await evaluateMap(client, {
      ...baseOptions,
      policy: { utilityGroups: [] },
    });
    assert.ok(!blocked.appliedEffects.includes("curse"));
    assert.equal(blocked.metrics.dpsBoss, 1000);
  });

  it("prefixes every risk-matrix scenario with its phase", async () => {
    const result = await evaluateMap(clientFor({}), baseOptions);
    const scenarios = result.riskMatrix.map((cell) => cell.scenario);
    assert.ok(scenarios.every((name) => name === "swap" || name.includes(":")));
    assert.ok(scenarios.includes("clear:hit_physical"));
    assert.ok(scenarios.includes("boss_slam:hit_physical"));
    assert.ok(scenarios.includes("target:hit_physical"));
  });

  it("does not evaluate an unavailable weapon set", async () => {
    const result = await evaluateMap(
      clientFor({ slot: "Weapon 1 Swap", available1: false, available2: true }),
      baseOptions,
    );
    assert.equal(result.sets[0].ehpMargin, null);
    assert.ok(result.sets[1].ehpMargin != null && result.sets[1].ehpMargin > 0);
    assert.ok(!result.riskFlags.includes("shock_risk"));
    assert.ok(!result.riskFlags.some((flag) => flag.startsWith("missing_max_hit_")));
    assert.ok(!result.assumptions.some((line) => /defense was not measured/.test(line)));
    assert.equal(result.verdict, "pass");
  });

  it("records the 1.25 proliferation coverage multiplier and shortens T_clear", async () => {
    const without = await evaluateMap(clientFor({ radius: 2 }), baseOptions);
    const withProliferation = await evaluateMap(
      clientFor({ radius: 2, supportGems: ["Ignite Proliferation"] }),
      baseOptions,
    );
    assert.ok(
      withProliferation.assumptions.some((line) => /1\.25/.test(line)),
      "the 1.25 multiplier must be an explicit assumption",
    );
    assert.ok(
      withProliferation.metrics.tClearMinutes < without.metrics.tClearMinutes,
      "proliferation must shorten the clear time when coverage is the limit",
    );
  });

  it("applies the map-boss cross-set DoT to mapBossDps", async () => {
    const result = await evaluateMap(
      clientFor({ bossDot: true, skillTypes: ["Attack"] }),
      baseOptions,
    );
    assert.equal(result.metrics.dpsBoss, 1_000_200);
    assert.equal(result.metrics.mapBossDps, 1_000_200);
    assert.equal(result.metrics.tUtilitySeconds, 0.5);
  });

  it("returns a null score when a hard gate fails", async () => {
    const result = await evaluateMap(clientFor({ bossDps: 1 }), baseOptions);
    assert.equal(result.verdict, "fail");
    assert.equal(result.score, null);
  });

  it("marks the pinnacle gate n/a for a map-boss evaluation", async () => {
    const result = await evaluateMap(clientFor({}), { ...baseOptions, boss: "map" });
    assert.equal(
      result.gates.find((gate) => gate.id === "pinnacle_kill")?.status,
      "n/a",
    );
  });

  it("more EHP never lowers the raw margin and more clear DPS never slows T_clear", async () => {
    const low = await evaluateMap(clientFor({ clearEhp: 1_000_000 }), baseOptions);
    const high = await evaluateMap(clientFor({ clearEhp: 2_000_000 }), baseOptions);
    assert.ok(
      (high.metrics.ehpMargin ?? 0) >= (low.metrics.ehpMargin ?? 0),
      "more max hit must not lower EHP_margin",
    );

    const slow = await evaluateMap(clientFor({ clearDps: 100_000 }), baseOptions);
    const fast = await evaluateMap(clientFor({ clearDps: 200_000 }), baseOptions);
    assert.ok(
      fast.metrics.tClearMinutes <= slow.metrics.tClearMinutes,
      "more clear DPS must not increase T_clear",
    );
  });

  it("keeps T_map equal to T_clear plus the boss phase", async () => {
    const result = await evaluateMap(clientFor({}), baseOptions);
    assert.ok(
      Math.abs(
        result.metrics.tMapMinutes -
          (result.metrics.tClearMinutes + result.metrics.tBossSeconds / 60),
      ) < 0.01,
    );
  });
});

describe("scoreFor", () => {
  const base = { dpsBoss: 1000, rScore: 2, tClearMinutes: 5, dpsRef: 500, tClearRefMinutes: 8 };

  it("is monotone in each axis", () => {
    const score = scoreFor(base);
    assert.ok(scoreFor({ ...base, dpsBoss: 2000 }) > score);
    assert.ok(scoreFor({ ...base, rScore: 1 }) < score);
    assert.ok(scoreFor({ ...base, tClearMinutes: 10 }) < score);
  });
});
