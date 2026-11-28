import assert from "node:assert/strict";
import { evaluateEhpPhase } from "../../src/services/ehpScenarios.js";
import type { EhpPhaseInput } from "../../src/services/ehpScenarios.js";

const base: Omit<EhpPhaseInput, "set"> = {
  maxHit: { Physical: 10000, Fire: 12000, Cold: 12000, Lightning: 12000, Chaos: 8000 },
  dotEhp: { Physical: 20000, Fire: 20000, Cold: 20000, Lightning: 20000, Chaos: 12000 },
  totalNumberOfHits: 20,
  incomingHits: { Physical: 8000, Fire: 0, Cold: 0, Lightning: 0, Chaos: 0 },
  incomingDotDps: { Physical: 0, Fire: 0, Cold: 0, Lightning: 0, Chaos: 0 },
  volleyHits: 7,
  buffer: 0.2,
  hasShockImmunity: true,
  hasFreezeImmunity: true,
  volleyKnown: true,
};

describe("evaluateEhpPhase", () => {
  it("passes a 1.25 hit margin", () => {
    const result = evaluateEhpPhase({ ...base, set: 1 });
    assert.equal(result.failed, false);
    assert.equal(result.margin, 1.25);
  });

  it("fails a 1.11 hit margin", () => {
    const result = evaluateEhpPhase({
      ...base,
      incomingHits: { ...base.incomingHits, Physical: 9000 },
      set: 1,
    });
    assert.equal(result.failed, true);
  });

  it("fails a two-second DoT that outpaces DotEHP", () => {
    const result = evaluateEhpPhase({
      ...base,
      dotEhp: { ...base.dotEhp, Physical: 10000 },
      incomingDotDps: { ...base.incomingDotDps, Physical: 5000 },
      set: 1,
    });
    assert.equal(result.failed, true);
    assert.ok(result.margin != null && result.margin < 1.2);
  });

  it("fails a seven-projectile volley when fewer than seven hits fit", () => {
    const result = evaluateEhpPhase({ ...base, totalNumberOfHits: 6, set: 1 });
    assert.equal(result.failed, true);
    assert.ok(result.matrix.some((cell) => cell.scenario === "volley" && cell.status === "fail"));
  });

  it("computes the stress breaking multiplier from the raw margin", () => {
    const result = evaluateEhpPhase({ ...base, set: 1 });
    assert.equal(result.breakingMultiplier, 1.25 / 1.2);
    assert.equal(result.stressStatus, "risk");

    const safe = evaluateEhpPhase({
      ...base,
      incomingHits: { ...base.incomingHits, Physical: 5000 },
      set: 1,
    });
    assert.equal(safe.stressStatus, "pass");

    const unsafe = evaluateEhpPhase({
      ...base,
      incomingHits: { ...base.incomingHits, Physical: 11000 },
      set: 1,
    });
    assert.equal(unsafe.stressStatus, "fail");
  });

  it("reports shock and freeze as risk flags, not hit failures", () => {
    const result = evaluateEhpPhase({
      ...base,
      hasShockImmunity: false,
      hasFreezeImmunity: false,
      set: 1,
    });
    assert.equal(result.failed, false);
    assert.equal(result.risk, true);
    assert.ok(result.flags.includes("shock_risk"));
    assert.ok(result.flags.includes("freeze_risk"));
  });

  it("marks a positive hit with no measured max hit as risk, not pass", () => {
    const result = evaluateEhpPhase({
      ...base,
      maxHit: { ...base.maxHit, Physical: undefined },
      incomingHits: { ...base.incomingHits, Physical: 8000, Fire: 0 },
      set: 1,
    });
    assert.equal(result.failed, false);
    assert.equal(result.risk, true);
    assert.ok(result.flags.includes("missing_max_hit_physical"));
    assert.equal(
      result.matrix.find((cell) => cell.scenario === "hit_physical")?.status,
      "risk",
    );
  });

  it("marks an unknown volley measurement as risk, not pass", () => {
    const result = evaluateEhpPhase({ ...base, volleyKnown: false, set: 1 });
    assert.equal(result.risk, true);
    assert.ok(result.flags.includes("volley_unknown"));
    assert.equal(result.matrix.find((cell) => cell.scenario === "volley")?.status, "risk");
  });

  it("marks zero incoming damage as n/a, not pass or risk", () => {
    const result = evaluateEhpPhase({
      ...base,
      incomingHits: { Physical: 0, Fire: 0, Cold: 0, Lightning: 0, Chaos: 0 },
      set: 1,
    });
    assert.equal(result.margin, null);
    assert.equal(result.failed, false);
    assert.equal(result.risk, false);
    assert.equal(
      result.matrix.find((cell) => cell.scenario === "hit_physical")?.status,
      "n/a",
    );
  });

  it("has one matrix cell per damage type and scenario", () => {
    const result = evaluateEhpPhase({ ...base, set: 1 });
    assert.equal(result.matrix.filter((cell) => cell.scenario.startsWith("hit_")).length, 5);
    assert.equal(result.matrix.filter((cell) => cell.scenario.startsWith("dot_")).length, 5);
    assert.equal(result.matrix.filter((cell) => cell.scenario === "volley").length, 1);
  });
});
