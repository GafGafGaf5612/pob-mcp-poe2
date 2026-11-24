// PoE2 rate loader: the dated poe.ninja snapshot must convert lots explicitly.
import assert from "node:assert/strict";

process.env.POB_GAME = "poe2";

const { loadPoe2Rates, chaosPerUnit, toChaos, toExalted, formatRateSnapshot } =
  await import("../../build/services/poe2Rates.js");

const rates = loadPoe2Rates();
assert.equal(rates.league, "Forbidden Rites");
assert.match(rates.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
assert.equal(chaosPerUnit(rates, "chaos"), 1);
assert.ok(chaosPerUnit(rates, "divine") > 1, "divine must be worth more than one chaos");
assert.ok(
  chaosPerUnit(rates, "exalted") > 0 && chaosPerUnit(rates, "exalted") < 1,
  "exalted must be worth less than one chaos in this snapshot",
);

assert.equal(toChaos(rates, 2, "divine"), 2 * rates.units.divine);
assert.equal(toExalted(rates, 1, "divine"), rates.units.divine / rates.units.exalted);
assert.equal(toExalted(rates, 1, "exalted"), 1);
assert.throws(() => toChaos(rates, 1, "not-a-currency"), /Unknown currency/);

const snapshot = formatRateSnapshot(rates);
assert.match(snapshot, /Forbidden Rites/);
assert.match(snapshot, /1 divine = /);
assert.match(snapshot, /1 exalted = /);

const missing = `${process.cwd()}/does-not-exist-rates.json`;
assert.throws(() => loadPoe2Rates(missing), /rates/i);

console.log(
  `PASS rates: 1 divine = ${rates.units.divine} chaos, 1 exalted = ${rates.units.exalted} chaos (${rates.league})`,
);
