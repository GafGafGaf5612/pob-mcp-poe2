// The trade limiter must use integer Bottleneck reservoirs and explicit spacing.
import assert from "node:assert/strict";

process.env.POB_GAME = "poe2";

const { TradeApiClient } = await import("../../build/services/tradeClient.js");

const slow = new TradeApiClient({ requestsPerSecond: 1, minTimeMs: 5000 });
assert.deepEqual(slow.getLimiterConfig(), {
  reservoir: 2,
  refreshAmount: 1,
  minTime: 5000,
});

// A fractional rate used to leave a 0.4-token reservoir and hang the first job.
const fractional = new TradeApiClient({ requestsPerSecond: 0.2 });
const config = fractional.getLimiterConfig();
assert.equal(config.reservoir, 1);
assert.equal(config.refreshAmount, 1);
assert.equal(config.minTime, 5000);

console.log("PASS trade-limiter: integer reservoirs, 5 s spacing");
