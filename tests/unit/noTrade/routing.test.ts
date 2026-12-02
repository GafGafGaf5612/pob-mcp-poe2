import { routeToolCall } from "../../../src/server/toolRouter";

function deps() {
  return {
    contextBuilder: {
      buildHandlerContext: () => ({}),
      buildWatchContext: () => ({}),
      buildLuaContext: () => ({}),
      buildItemSkillContext: () => ({}),
      buildOptimizationContext: () => ({}),
      buildExportContext: () => ({}),
      buildSkillGemContext: () => ({}),
      buildValidationContext: () => ({}),
      buildAdvancedOptimizationContext: () => ({
        pobDirectory: "builds",
        ensureLuaClient: async () => {},
        getLuaClient: () => null,
      }),
    },
    tradeClient: null,
    statMapper: null,
    recommendationEngine: null,
    ninjaClient: {},
    getLuaClient: () => null,
    ensureLuaClient: async () => {},
  } as never;
}

test("create_no_trade_build is dispatched (assemble validates class_name)", async () => {
  await expect(
    routeToolCall("create_no_trade_build", { mode: "assemble" }, deps()),
  ).rejects.toThrow(/class_name/);
});

test("an invalid mode is rejected by the tool, not treated as unknown", async () => {
  await expect(
    routeToolCall("create_no_trade_build", { mode: "trade" }, deps()),
  ).rejects.toThrow(/mode must be/);
});
