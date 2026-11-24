// Offline plan shape: four priced slots, deferred rest, skipped non-trade slots.
import assert from "node:assert/strict";

process.env.POB_GAME = "poe2";

const { BuildService } = await import("../../build/services/buildService.js");
const { buildPoe2ShoppingPlan, formatPoe2ShoppingPlan } = await import(
  "../../build/services/poe2Shopping.js"
);

const ids = (prefix) => Array.from({ length: 10 }, (_, index) => `${prefix}${index}`);
const fakeTrade = {
  searchItems: async (_league, query) => {
    const capped = query.query.filters?.trade_filters?.filters?.price?.max !== undefined;
    return capped
      ? { id: "capped", total: 10, result: ids("c") }
      : { id: "wide", total: 25, result: ids("w") };
  },
  fetchItems: async (idsIn) =>
    idsIn.map((id, index) => ({
      id,
      listing: { price: { amount: index + 1, currency: "exalted" } },
      item: {},
    })),
};

const plan = await buildPoe2ShoppingPlan(
  {
    buildService: new BuildService("builds/2026-11-23_poe2-port/reference"),
    tradeClient: fakeTrade,
    league: "Forbidden Rites",
    tier: "budget",
    maxSlots: 4,
    paceMs: 0,
  },
  "reference.xml",
);

assert.equal(plan.markets.size, 4);
assert.equal(plan.deferred.length, 5);
assert.ok(plan.skipped.some((entry) => entry.slot === "Weapon 2"));
assert.ok(plan.skipped.some((entry) => /Charm 1|Leg 1|Arm 1/.test(entry.slot)));
assert.equal(plan.totalFourthExalted, 16);

const text = formatPoe2ShoppingPlan(plan);
assert.match(text, /Total \(priced slots, 4th lots\): 16 ex/);
assert.match(text, /Slots priced: 4; deferred: 5/);
assert.match(text, /Deferred \(5\):/);
assert.match(text, /4th lot: 4 ex/);
assert.match(text, /Rate snapshot: 1 divine = /);
assert.match(text, /no universal PoE2 life target/);

console.log("PASS shopping-plan: 4 priced, 5 deferred, non-trade slots skipped");
