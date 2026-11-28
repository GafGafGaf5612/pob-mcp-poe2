import assert from "node:assert/strict";
import {
  getMapProfile,
  getTargetBoss,
  MAP_MOD_PROFILE,
} from "../../src/services/poe2MapData.js";
import { packCoverage, simulateMapTime } from "../../src/services/mapModel.js";
import type { MapTimeInput } from "../../src/services/mapModel.js";

const profile = getMapProfile({ tier: 15, mods: MAP_MOD_PROFILE });

function timeInput(overrides: Partial<MapTimeInput> = {}): MapTimeInput {
  return {
    profile,
    movementSpeedMod: 1,
    hasMovementSkill: false,
    movementSkillBonusMps: 0.5,
    clear: {
      dps: 100_000,
      castTime: 0.1,
      radius: 4,
      projectiles: 0,
      chains: 0,
      pierce: 0,
    },
    bossDps: 100_000,
    swapsClear: 0,
    swapsBoss: 0,
    swapMs: 250,
    utilityCastSeconds: 0,
    ...overrides,
  };
}

describe("getMapProfile", () => {
  it("matches the T15 client row and the six-mod profile", () => {
    assert.equal(profile.level, 79);
    assert.equal(profile.monsterLife, 24852);
    assert.equal(profile.monsterDamage, 324.19);
    assert.equal(profile.monsterHit, 110.52);
    assert.equal(profile.bossLife, 62130);
    assert.equal(profile.bossHit, 442.08);
    assert.equal(profile.monsterLifeMultiplier, 2.1025);
    assert.equal(profile.bossLifeMultiplier, 2.838375);
    assert.equal(profile.monsterDamageMultiplier, 1.24);
    assert.equal(profile.monsterElementalResist, 40);
    assert.equal(profile.monsterChaosResist, 25);
  });
});

describe("packCoverage", () => {
  const clear = (overrides: Partial<MapTimeInput["clear"]> = {}) => ({
    dps: 100,
    castTime: 0.1,
    radius: 0,
    projectiles: 0,
    chains: 0,
    pierce: 0,
    ...overrides,
  });

  it("covers the whole pack with a full-screen radius", () => {
    assert.equal(packCoverage(clear({ radius: 4 }), 8), 8);
  });

  it("never covers less than one monster", () => {
    assert.equal(packCoverage(clear({ radius: 1 }), 8), 1);
  });

  it("covers four monsters with four projectiles", () => {
    assert.equal(packCoverage(clear({ projectiles: 4 }), 8), 4);
  });

  it("scales coverage with a proliferation multiplier", () => {
    assert.equal(packCoverage(clear({ radius: 2, coverageMultiplier: 1.25 }), 8), 2.5);
    assert.equal(packCoverage(clear({ radius: 4, coverageMultiplier: 1.25 }), 8), 8);
  });

  it("combines area and projectiles as a union, not a sum", () => {
    assert.equal(packCoverage(clear({ radius: 1, projectiles: 4 }), 8), 4.25);
  });
});

describe("simulateMapTime", () => {
  it("halves the DPS-dependent pack time when clear DPS doubles", () => {
    const base = simulateMapTime(timeInput());
    const doubled = simulateMapTime(
      timeInput({ clear: { ...timeInput().clear, dps: 200_000 } }),
    );
    const overhead = profile.packCount * 0.3;
    assert.ok(
      Math.abs(doubled.packsSeconds - overhead - (base.packsSeconds - overhead) / 2) < 1e-9,
    );
  });

  it("halves the DPS-dependent boss time when boss DPS doubles", () => {
    const base = simulateMapTime(timeInput());
    const doubled = simulateMapTime(timeInput({ bossDps: 200_000 }));
    assert.ok(Math.abs(doubled.bossSeconds - 3 - (base.bossSeconds - 3) / 2) < 1e-9);
  });

  it("scales HP and DPS together without changing phase times", () => {
    const base = simulateMapTime(timeInput());
    const scaled = simulateMapTime(
      timeInput({
        profile: {
          ...profile,
          monsterLife: profile.monsterLife * 2,
          bossLife: profile.bossLife * 2,
        },
        clear: { ...timeInput().clear, dps: 200_000 },
        bossDps: 200_000,
      }),
    );
    assert.ok(Math.abs(scaled.packsSeconds - base.packsSeconds) < 1e-9);
    assert.ok(Math.abs(scaled.raresSeconds - base.raresSeconds) < 1e-9);
    assert.ok(Math.abs(scaled.bossSeconds - base.bossSeconds) < 1e-9);
  });

  it("more clear or boss DPS never increases the phase time", () => {
    const base = simulateMapTime(timeInput());
    const more = simulateMapTime(
      timeInput({
        clear: { ...timeInput().clear, dps: 300_000 },
        bossDps: 300_000,
      }),
    );
    assert.ok(more.clearSeconds <= base.clearSeconds);
    assert.ok(more.bossSeconds <= base.bossSeconds);
  });

  it("charges every clear-phase swap and no boss-phase swap", () => {
    const base = simulateMapTime(timeInput());
    const swapped = simulateMapTime(timeInput({ swapsClear: 2 }));
    assert.ok(Math.abs(swapped.clearSeconds - base.clearSeconds - 0.5) < 1e-9);
    assert.ok(Math.abs(swapped.bossSeconds - base.bossSeconds) < 1e-9);
  });

  it("charges boss swaps and utility casts in the boss phase", () => {
    const base = simulateMapTime(timeInput());
    const swapped = simulateMapTime(timeInput({ swapsBoss: 1 }));
    assert.ok(Math.abs(swapped.totalSeconds - base.totalSeconds - 0.25) < 1e-9);
    const utility = simulateMapTime(timeInput({ utilityCastSeconds: 2 }));
    assert.ok(Math.abs(utility.totalSeconds - base.totalSeconds - 2) < 1e-9);
  });

  it("scales movement with the movement modifier and movement skill bonus", () => {
    const base = simulateMapTime(timeInput());
    const faster = simulateMapTime(timeInput({ movementSpeedMod: 2 }));
    assert.ok(Math.abs(faster.moveSeconds - base.moveSeconds / 2) < 1e-9);

    const withMove = simulateMapTime(
      timeInput({ hasMovementSkill: true, movementSkillBonusMps: 0.5 }),
    );
    assert.ok(withMove.moveSeconds < base.moveSeconds);
  });

  it("keeps the phase sum exact", () => {
    const t = simulateMapTime(
      timeInput({ swapsClear: 2, swapsBoss: 1, utilityCastSeconds: 2 }),
    );
    assert.ok(
      Math.abs(
        t.totalSeconds -
          (t.clearSeconds + t.bossSeconds + t.swapsBossSeconds + t.utilitySeconds),
      ) < 1e-9,
    );
    assert.ok(Math.abs(t.swapsSeconds - (t.swapsClearSeconds + t.swapsBossSeconds)) < 1e-9);
  });

  it("charges 250 ms per swap", () => {
    const t = simulateMapTime(timeInput({ swapsClear: 1, swapsBoss: 1 }));
    assert.ok(Math.abs(t.swapsSeconds - 0.5) < 1e-9);
  });
});

describe("getTargetBoss", () => {
  it("reads the pinnacle encounter and applies PoB2's default resistances", () => {
    const boss = getTargetBoss("The Arbiter of Ash");
    assert.ok(boss.hp > 0);
    assert.equal(boss.resistanceSource, "pob2-default");
    assert.equal(boss.fireResist, 50);
    assert.equal(boss.coldResist, 50);
    assert.equal(boss.lightningResist, 50);
    assert.equal(boss.chaosResist, 0);
  });

  it("honours an explicit resistance override", () => {
    const boss = getTargetBoss("The Arbiter of Ash", {
      fire: 10,
      cold: 20,
      lightning: 30,
      chaos: 5,
    });
    assert.equal(boss.resistanceSource, "override");
    assert.equal(boss.fireResist, 10);
    assert.equal(boss.chaosResist, 5);
  });

  it("throws for an unknown encounter", () => {
    assert.throws(() => getTargetBoss("Not A Boss"), /No pinnacle encounter/);
  });
});
