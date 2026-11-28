import { handleEvaluateMap } from "../../src/handlers/mapEvaluationHandlers.js";

jest.mock("../../src/services/mapEvaluationService.js", () => ({
  evaluateMap: jest.fn(async () => ({
    verdict: "risk",
    score: 1.25,
    metrics: {
      tMapMinutes: 6.5,
      tClearMinutes: 5.8,
      tMoveSeconds: 24,
      tPacksSeconds: 10,
      tRaresSeconds: 2,
      tBossSeconds: 42,
      tSwapsSeconds: 0.5,
      tUtilitySeconds: 1,
      dpsBoss: 123456,
      mapBossDps: 234567,
      dpsRef: 5000,
      tClearRefMinutes: 7.5,
      ehpMargin: 1.35,
      rScore: 1.35,
      axisShares: { dps: 0.6, ehp: 0.2, tClear: 0.2 },
      weaponSwapSpeedMs: 250,
    },
    stressTest: { breakingMultiplier: 1.12, threshold: 1.2, status: "risk" },
    sets: [
      { set: 1, items: ["Staff"], groups: [], dpsBoss: 123456, ehpMargin: 1.35 },
      { set: 2, items: ["Crossbow"], groups: [], dpsBoss: 100000, ehpMargin: 1.4 },
    ],
    gates: [{ id: "ehp", status: "pass", detail: "margin ok" }],
    riskMatrix: [{ state: "A", scenario: "clear:hit_physical", margin: 1.35, status: "pass", flags: [] }],
    riskFlags: [],
    appliedEffects: ["curse"],
    assumptions: ["T_map is a model estimate"],
    notModeled: ["Minions"],
    sanityWarnings: ["movement is more than 60% of T_clear"],
    limitingFactor: "ehp",
  })),
}));

function context() {
  return {
    pobDirectory: "builds",
    luaEnabled: true,
    getLuaClient: () => ({
      getCapabilities: async () => ({ game: "poe2" }),
    }),
    ensureLuaClient: async () => {},
    stopLuaClient: async () => {},
  } as never;
}

describe("handleEvaluateMap", () => {
  it("formats the three axes, stress test and assumptions", async () => {
    const response = await handleEvaluateMap(context(), {});
    const text = response.content[0].text;
    for (const token of [
      "T_map",
      "T_clear",
      "DPS_boss",
      "DPS_map_boss",
      "EHP_margin",
      "R_score",
      "stress_test",
      "score",
      "applied_effects",
      "risk_flags",
      "axis_shares",
      "sanity_warnings",
      "assumptions",
      "not_modeled",
    ]) {
      expect(text).toContain(token);
    }
    expect(text).toContain("risk");
  });
});
