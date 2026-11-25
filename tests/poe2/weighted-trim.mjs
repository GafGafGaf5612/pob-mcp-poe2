// Offline: trade2 rejects >~10 weighted stats; trim keeps the top weights.
import assert from "node:assert/strict";

const { trimWeightedQuery } = await import("../../build/handlers/tradeHandlers.js");

const filters = Array.from({ length: 25 }, (_, index) => ({
  id: `explicit.stat_${index}`,
  value: { weight: index + 1 },
}));
const query = {
  query: {
    stats: [{ type: "weight", filters, value: { min: 100 } }],
  },
};

const trimmed = trimWeightedQuery(query);
assert.equal(trimmed.query.query.stats[0].filters.length, 8);
assert.equal(trimmed.query.query.stats[0].filters[0].value.weight, 25);
assert.equal(trimmed.query.query.stats[0].filters[7].value.weight, 18);
// sum(1..25) = 325, sum(18..25) = 172 -> floor(100 * 172 / 325) = 52
assert.equal(trimmed.query.query.stats[0].value.min, 52);
assert.match(trimmed.note, /trimmed by 17 stats/);

const small = { query: { stats: [{ type: "weight", filters: filters.slice(0, 5), value: { min: 10 } }] } };
const untouched = trimWeightedQuery(small);
assert.equal(untouched.query.query.stats[0].filters.length, 5);
assert.equal(untouched.query.query.stats[0].value.min, 10);
assert.equal(untouched.note, null);

console.log("PASS weighted-trim: 25 -> 8 stats, min 100 -> 52");
