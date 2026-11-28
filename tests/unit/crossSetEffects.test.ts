import assert from "node:assert/strict";
import { combineBossDps } from "../../src/services/crossSetEffects.js";
import type { AssignedGroup, MeasuredSetStats } from "../../src/types/weaponSet.js";

function stats(overrides: Partial<MeasuredSetStats> = {}): MeasuredSetStats {
  return {
    available: true,
    combinedDps: 0,
    totalDotDps: 0,
    igniteDuration: 0,
    speed: 1,
    ...overrides,
  };
}

function assigned(overrides: Partial<AssignedGroup> = {}): AssignedGroup {
  return {
    groupIndex: 1,
    label: "Group",
    slot: null,
    weaponTypes: [],
    skillTypes: [],
    supportGems: [],
    perSet: { "1": stats(), "2": stats() },
    set: 1,
    role: "boss",
    reason: "test",
    ...overrides,
  };
}

const BLASPHEMY = ["Aura", "Buff", "HasReservation", "IsBlasphemy", "Persistent"];

describe("combineBossDps", () => {
  it("carries a full-duration DoT from another boss group and charges its cast", () => {
    const primary = assigned({
      groupIndex: 1,
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const dot = assigned({
      groupIndex: 2,
      set: 2,
      perSet: { "1": stats(), "2": stats({ totalDotDps: 200, igniteDuration: 4, speed: 2 }) },
    });
    const result = combineBossDps({ groups: [primary, dot], primaryGroupIndex: 1 });
    assert.equal(result.dps, 1200);
    assert.equal(result.dotDps, 200);
    const action = result.utilityActions.find((entry) => entry.effect === "dot");
    assert.ok(action, "a carried DoT must be an explicit rotation action");
    assert.equal(action.castTime, 0.5);
    assert.equal(action.swap, true);
  });

  it("scales the DoT by its uptime inside the four-second window", () => {
    const primary = assigned({
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const dot = assigned({
      groupIndex: 2,
      set: 2,
      perSet: { "1": stats(), "2": stats({ totalDotDps: 200, igniteDuration: 2 }) },
    });
    const result = combineBossDps({ groups: [primary, dot], primaryGroupIndex: 1 });
    assert.equal(result.dps, 1100);
  });

  it("ignores a DoT from a clear group that is never cast at the boss", () => {
    const primary = assigned({
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const clearDot = assigned({
      groupIndex: 2,
      set: 1,
      role: "clear",
      perSet: { "1": stats({ totalDotDps: 500, igniteDuration: 4 }), "2": stats() },
    });
    const result = combineBossDps({ groups: [primary, clearDot], primaryGroupIndex: 1 });
    assert.equal(result.dps, 1000);
    assert.equal(result.dotDps, 0);
  });

  it("records a persistent Blasphemy curse without a resistance delta", () => {
    const primary = assigned({
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const curse = assigned({
      groupIndex: 2,
      set: 1,
      role: "utility",
      skillTypes: BLASPHEMY,
      perSet: { "1": stats(), "2": stats() },
    });
    const result = combineBossDps({ groups: [primary, curse], primaryGroupIndex: 1 });
    assert.ok(result.appliedEffects.includes("curse"));
    // PoB2 already applies the enabled curse to its measured DPS.
    assert.equal(result.resistanceDelta, 0);
    assert.equal(result.dps, 1000);
  });

  it("records a manual curse as not modelled instead of inventing a delta", () => {
    const primary = assigned({
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const curse = assigned({
      groupIndex: 2,
      set: 1,
      role: "utility",
      skillTypes: ["AppliesCurse"],
      perSet: { "1": stats(), "2": stats() },
    });
    const result = combineBossDps({ groups: [primary, curse], primaryGroupIndex: 1 });
    assert.ok(result.notModeled.some((line) => /manual curse not modelled/.test(line)));
    assert.equal(result.resistanceDelta, 0);
  });

  it("records exposure as not applied, not as a silent delta", () => {
    const primary = assigned({
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const exposure = assigned({
      groupIndex: 2,
      set: 2,
      role: "utility",
      supportGems: ["Fire Exposure"],
      perSet: { "1": stats(), "2": stats() },
    });
    const result = combineBossDps({ groups: [primary, exposure], primaryGroupIndex: 1 });
    assert.ok(result.notModeled.some((line) => /exposure not applied separately/.test(line)));
    assert.equal(result.resistanceDelta, 0);
  });

  it("records an unsupported utility effect instead of silently adding DPS", () => {
    const primary = assigned({
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const aura = assigned({
      groupIndex: 2,
      set: 2,
      role: "utility",
      label: "Unmodelled Aura",
      skillTypes: ["Aura"],
      perSet: { "1": stats(), "2": stats() },
    });
    const result = combineBossDps({ groups: [primary, aura], primaryGroupIndex: 1 });
    assert.equal(result.dps, 1000);
    assert.ok(result.notModeled.includes("Unmodelled Aura"));
  });

  it("charges a ground effect with a visible DoT", () => {
    const primary = assigned({
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const ground = assigned({
      groupIndex: 2,
      set: 2,
      role: "utility",
      skillTypes: ["CreatesGroundEffect"],
      perSet: {
        "1": stats(),
        "2": stats({ totalDotDps: 100, igniteDuration: 4, speed: 2 }),
      },
    });
    const result = combineBossDps({ groups: [primary, ground], primaryGroupIndex: 1 });
    assert.equal(result.dps, 1100);
    assert.ok(result.appliedEffects.includes("ground"));
    assert.equal(result.utilityActions.length, 1);
    assert.equal(result.utilityActions[0].effect, "dot");
    assert.equal(result.utilityActions[0].castTime, 0.5);
    assert.equal(result.utilityActions[0].swap, true);
  });

  it("records a ground effect without visible DPS as not modelled", () => {
    const primary = assigned({
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const ground = assigned({
      groupIndex: 10,
      set: 1,
      role: "clear",
      label: "Oil Grenade",
      skillTypes: ["CreatesGroundEffect"],
      perSet: { "1": stats({ totalDotDps: 0 }), "2": stats() },
    });
    const result = combineBossDps({ groups: [primary, ground], primaryGroupIndex: 1 });
    assert.equal(result.dps, 1000);
    assert.ok(result.notModeled.some((line) => /ground effect not modelled: Oil Grenade/.test(line)));
  });

  it("does not apply a disabled curse group", () => {
    const primary = assigned({
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const curse = assigned({
      groupIndex: 2,
      set: 1,
      role: "utility",
      enabled: false,
      skillTypes: BLASPHEMY,
      perSet: { "1": stats(), "2": stats() },
    });
    const result = combineBossDps({ groups: [primary, curse], primaryGroupIndex: 1 });
    assert.ok(!result.appliedEffects.includes("curse"));
    assert.ok(result.notModeled.some((line) => /group is disabled/.test(line)));
  });

  it("records an inactive utility ground effect instead of applying it", () => {
    const primary = assigned({
      set: 1,
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const ground = assigned({
      groupIndex: 2,
      set: 2,
      role: "utility",
      skillTypes: ["CreatesGroundEffect"],
      perSet: {
        "1": { available: false, reason: "inactive weapon set" },
        "2": stats({ totalDotDps: 100, igniteDuration: 4 }),
      },
    });
    const result = combineBossDps({ groups: [primary, ground], primaryGroupIndex: 1 });
    assert.ok(!result.appliedEffects.includes("ground"));
    assert.equal(result.utilityActions.length, 0);
    assert.ok(result.notModeled.some((line) => /ground effect in an inactive set/.test(line)));
  });

  it("records an inactive clear ground effect instead of dropping it", () => {
    const primary = assigned({
      set: 1,
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const ground = assigned({
      groupIndex: 10,
      set: 2,
      role: "clear",
      label: "Oil Grenade",
      skillTypes: ["CreatesGroundEffect"],
      perSet: {
        "1": { available: false, reason: "inactive weapon set" },
        "2": stats({ totalDotDps: 100, igniteDuration: 4 }),
      },
    });
    const result = combineBossDps({ groups: [primary, ground], primaryGroupIndex: 1 });
    assert.ok(result.notModeled.some((line) => /ground effect in an inactive set/.test(line)));
  });

  it("records a clear-role manual curse", () => {
    const primary = assigned({
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const curse = assigned({
      groupIndex: 2,
      set: 1,
      role: "clear",
      skillTypes: ["AppliesCurse"],
      perSet: { "1": stats({ combinedDps: 100 }), "2": stats() },
    });
    const result = combineBossDps({ groups: [primary, curse], primaryGroupIndex: 1 });
    assert.ok(result.notModeled.some((line) => /manual curse not modelled/.test(line)));
  });

  it("does not assume an inactive persistent curse is in the primary set", () => {
    const primary = assigned({
      set: 1,
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const curse = assigned({
      groupIndex: 2,
      set: 2,
      role: "utility",
      skillTypes: BLASPHEMY,
      perSet: {
        "1": { available: false, reason: "inactive weapon set" },
        "2": stats(),
      },
    });
    const result = combineBossDps({ groups: [primary, curse], primaryGroupIndex: 1 });
    assert.ok(!result.appliedEffects.includes("curse"));
    assert.ok(result.notModeled.some((line) => /curse in an inactive set/.test(line)));
  });

  it("records a clear-role exposure instead of dropping it", () => {
    const primary = assigned({
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const exposure = assigned({
      groupIndex: 2,
      set: 1,
      role: "clear",
      supportGems: ["Fire Exposure"],
      perSet: { "1": stats({ combinedDps: 100 }), "2": stats() },
    });
    const result = combineBossDps({ groups: [primary, exposure], primaryGroupIndex: 1 });
    assert.ok(result.notModeled.some((line) => /exposure not applied separately/.test(line)));
  });

  it("records a boss-role proliferation as not applied to the clear phase", () => {
    const primary = assigned({
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const proliferation = assigned({
      groupIndex: 2,
      set: 1,
      role: "boss",
      supportGems: ["Ignite Proliferation"],
      perSet: { "1": stats(), "2": stats() },
    });
    const result = combineBossDps({ groups: [primary, proliferation], primaryGroupIndex: 1 });
    assert.equal(result.clearCoverageMultiplier, 1);
    assert.ok(result.notModeled.some((line) => /proliferation on a non-clear group/.test(line)));
  });

  it("does not count a ground DoT with no known duration", () => {
    const primary = assigned({
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const ground = assigned({
      groupIndex: 2,
      set: 1,
      role: "utility",
      skillTypes: ["CreatesGroundEffect"],
      perSet: {
        "1": stats({ totalDotDps: 100, igniteDuration: 0 }),
        "2": stats(),
      },
    });
    const result = combineBossDps({ groups: [primary, ground], primaryGroupIndex: 1 });
    assert.equal(result.dps, 1000);
    assert.equal(result.utilityActions.length, 0);
    assert.ok(result.notModeled.some((line) => /DoT without a known duration/.test(line)));
  });

  it("raises clear coverage for proliferation on the clear group", () => {
    const primary = assigned({
      supportGems: ["Ignite Proliferation"],
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const result = combineBossDps({ groups: [primary], primaryGroupIndex: 1 });
    assert.equal(result.dps, 1000);
    assert.ok(result.clearCoverageMultiplier > 1);
    assert.ok(result.appliedEffects.includes("proliferation"));
  });

  it("does not apply proliferation from a non-clear group", () => {
    const primary = assigned({
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const proliferation = assigned({
      groupIndex: 2,
      set: 2,
      role: "utility",
      supportGems: ["Ignite Proliferation"],
      perSet: { "1": stats(), "2": stats() },
    });
    const result = combineBossDps({ groups: [primary, proliferation], primaryGroupIndex: 1 });
    assert.equal(result.clearCoverageMultiplier, 1);
    assert.ok(result.notModeled.some((line) => /proliferation on a non-clear group/.test(line)));
  });

  it("honours an explicit utility-group list", () => {
    const primary = assigned({
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    const curse = assigned({
      groupIndex: 2,
      set: 2,
      role: "utility",
      skillTypes: BLASPHEMY,
      perSet: { "1": stats(), "2": stats() },
    });
    const allowed = combineBossDps({
      groups: [primary, curse],
      primaryGroupIndex: 1,
      utilityGroupIndexes: [2],
    });
    assert.ok(allowed.appliedEffects.includes("curse"));

    const blocked = combineBossDps({
      groups: [primary, curse],
      primaryGroupIndex: 1,
      utilityGroupIndexes: [],
    });
    assert.ok(!blocked.appliedEffects.includes("curse"));
  });
});
