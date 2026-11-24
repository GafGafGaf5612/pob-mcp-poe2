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
    maxSlots: 3,
    paceMs: 0,
  },
  "reference.xml",
);

assert.equal(plan.markets.size, 3);
assert.equal(plan.deferred.length, 6);
assert.ok(plan.skipped.some((entry) => entry.slot === "Weapon 2"));
assert.ok(plan.skipped.some((entry) => /Charm 1|Leg 1|Arm 1/.test(entry.slot)));
assert.equal(plan.totalFourthExalted, 12);

const text = formatPoe2ShoppingPlan(plan);
assert.match(text, /Total \(priced slots, 4th lots\): 12 ex/);
assert.match(text, /Slots priced: 3 \(with a 4th lot: 3\); deferred: 6/);
assert.match(text, /Deferred \(6\):/);
assert.match(text, /4th lot: 4 ex/);
assert.match(text, /Rate snapshot: 1 divine = /);
assert.match(text, /no universal PoE2 life target/);

// A band with no 4th priced lot must print n/a, not 0 ex.
const weakTrade = {
  searchItems: async () => ({ id: "weak", total: 4, result: ["a", "b", "c", "d"] }),
  fetchItems: async (idsIn) =>
    idsIn.map((id, index) => ({
      id,
      listing: {
        price: { amount: index + 1, currency: index === 2 ? "mystery" : "exalted" },
      },
      item: {},
    })),
};
const weakPlan = await buildPoe2ShoppingPlan(
  {
    buildService: new BuildService("builds/2026-11-23_poe2-port/reference"),
    tradeClient: weakTrade,
    league: "Forbidden Rites",
    tier: "budget",
    maxSlots: 1,
    paceMs: 0,
  },
  "reference.xml",
);
assert.equal(weakPlan.markets.size, 1);
assert.equal(weakPlan.markets.get("Helmet").fourthCheapestExalted, null);
const weakText = formatPoe2ShoppingPlan(weakPlan);
assert.match(weakText, /Total \(priced slots, 4th lots\): n\/a/);
assert.match(weakText, /with a 4th lot: 0/);

console.log("PASS shopping-plan: 3 priced, 6 deferred, weak band n/a");
