// Offline band math: conversion, cap, widening and unknown currencies.
import assert from "node:assert/strict";

const { findBand } = await import("../../build/services/poe2TradeBands.js");
const { loadPoe2Rates } = await import("../../build/services/poe2Rates.js");

const rates = loadPoe2Rates();
const ids = (prefix) => Array.from({ length: 10 }, (_, index) => `${prefix}${index}`);
const lots = (idsIn, currency = () => "exalted") =>
  idsIn.map((id, index) => ({
    id,
    listing: { price: { amount: index + 1, currency: currency(index) } },
    item: {},
  }));

const request = { slot: "Body Armour", category: "body armour", lifeMin: 60, resMin: 60 };

// Broad band: 25 lots, cap at the 10th fetched price, one extra search only.
let searchCalls = 0;
let fetchCalls = 0;
const broad = {
  searchItems: async (_league, query) => {
    searchCalls += 1;
    const capped = query.query.filters?.trade_filters?.filters?.price?.max !== undefined;
    return capped
      ? { id: "capped", total: 10, result: ids("c") }
      : { id: "wide", total: 25, result: ids("w") };
  },
  fetchItems: async (idsIn) => {
    fetchCalls += 1;
    return lots(idsIn);
  },
};

const band = await findBand(broad, "Forbidden Rites", rates, request);
assert.equal(searchCalls, 2);
assert.equal(fetchCalls, 1);
assert.equal(band.total, 10);
assert.equal(band.band, "ok");
assert.equal(band.fourthCheapestExalted, 4);
assert.equal(band.medianExalted, 5.5);
assert.equal(band.filter.priceMaxExalted, 10);
assert.match(band.searchUrl, /capped/);

// Weak first band widens life/res by 10 and keeps the second search.
let widenCalls = 0;
const widen = {
  searchItems: async () => {
    widenCalls += 1;
    return widenCalls === 1
      ? { id: "s1", total: 2, result: ids("a") }
      : { id: "s2", total: 6, result: ids("b") };
  },
  fetchItems: async (idsIn) => lots(idsIn),
};
const widened = await findBand(widen, "Forbidden Rites", rates, request);
assert.equal(widenCalls, 2);
assert.equal(widened.filter.lifeMin, 50);
assert.equal(widened.filter.resMin, 50);
assert.equal(widened.total, 6);
assert.equal(widened.band, "ok");

// A divine lot converts at the snapshot rate, not at 1:1.
const divineBand = {
  searchItems: async () => ({ id: "divine", total: 4, result: ["a", "b", "c", "d"] }),
  fetchItems: async (idsIn) => lots(idsIn, (index) => (index === 0 ? "divine" : "exalted")),
};
const converted = await findBand(divineBand, "Forbidden Rites", rates, request);
const divineLot = converted.lots.find((lot) => lot.currency === "divine");
assert.ok(
  Math.abs(divineLot.exalted - rates.units.divine / rates.units.exalted) < 1e-6,
  `divine lot ${divineLot.exalted} ex`,
);

// Unknown currency is excluded, never zero; three priced lots are a weak band.
const unknownBand = {
  searchItems: async () => ({ id: "unknown", total: 4, result: ["a", "b", "c", "d"] }),
  fetchItems: async (idsIn) => lots(idsIn, (index) => (index === 2 ? "mystery" : "exalted")),
};
const unknown = await findBand(unknownBand, "Forbidden Rites", rates, request);
assert.equal(unknown.lots.length, 3);
assert.equal(unknown.fourthCheapestExalted, null);
assert.equal(unknown.band, "weak");
assert.match(unknown.notes.join("\n"), /Unknown currency "mystery"/);

console.log("PASS bands-offline: cap, widening, divine conversion, unknown currency");
