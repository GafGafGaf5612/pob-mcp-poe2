// PoE2 pinnacle tool: encounter index, HP math and snapshot check.
import assert from "node:assert/strict";

const { collectEncounters, findEncounter, describeEncounter, buildReport, checkPinnacleData } =
  await import("../../tools/poe2/pinnacle.mjs");

const encounters = collectEncounters();
assert.equal(encounters.length, 22);
assert.equal(encounters.filter((encounter) => encounter.campaign).length, 5);
assert.equal(new Set(encounters.map((encounter) => encounter.name)).size >= 18, true);

const arbiter = findEncounter("the arbiter of ash");
assert.equal(arbiter.areaId, "MapUberBoss_Monolith");
assert.equal(arbiter.level, 74);
assert.equal(arbiter.lifeMultiplier, 990);
assert.equal(arbiter.hp, 147381);

const jamanra = findEncounter("Jamanra, the Abomination");
assert.equal(jamanra.areaId, "MapUberBoss_CopperCitadel");
assert.equal(jamanra.hp, 188875);

const xesht = findEncounter("Xesht, We That Are One");
assert.equal(xesht.areaId, "BreachDomain_01");
assert.equal(xesht.level, 79);

const zarokh = findEncounter("Zarokh, the Temporal");
assert.equal(zarokh.campaign, true);
assert.equal(zarokh.level, 22);

assert.equal(findEncounter("no such boss"), null);
assert.match(describeEncounter(arbiter), /DPS for 60 s: 2,456/);
assert.match(describeEncounter(zarokh), /WARNING: WorldAreas records level 22/);
assert.match(describeEncounter(jamanra), /Base hit model:/);

const report = buildReport(jamanra, 500000, 40000);
assert.match(report, /Kill in 15 s \| 12,592/);
assert.match(report, /Build DPS: 500,000 → 15 s/);
assert.match(report, /Build EHP: 40,000/);

const check = checkPinnacleData();
assert.equal(check.ok, true, check.problems.join("; "));
assert.equal(check.encounters, 22);
console.log("PASS pinnacle: 22 encounters, Arbiter 147,381 HP, Jamanra 188,875 HP, Zarokh campaign");
