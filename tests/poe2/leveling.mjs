// PoE2 leveling plan: quest rewards from PoB2, area levels from the client.
import assert from "node:assert/strict";
import { join } from "node:path";

process.env.POB_GAME = "poe2";
process.env.POB2_ROOT ??= join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");

const { handlePlanLeveling } = await import("../../build/handlers/levelingHandlers.js");
const { buildPoe2LevelingData, findGemRequirement } = await import("../../build/services/poe2Leveling.js");

const plan = await buildPoe2LevelingData();
assert.equal(plan.rewards.length, 29);
assert.equal(plan.chapters.length, 8);
assert.deepEqual(
  plan.chapters.map((chapter) => `${chapter.chapter}:${chapter.rewards.length}`),
  [
    "Act 1:5",
    "Act 2:4",
    "Act 3:5",
    "Act 4:8",
    "Interlude 1:1",
    "Interlude 2:3",
    "Interlude 3:2",
    "Epilog:1",
  ],
);
assert.equal(plan.totalQuestPoints, 24);
// PoB2 0.26.0 QuestRewards still names six 0.5-era areas that the 1.0 client
// renamed or removed; they stay unmatched until PoB2 refreshes the table.
assert.equal(plan.unmatchedAreas, 6);
assert.deepEqual(
  plan.rewards.filter((reward) => !reward.clientLevel).map((reward) => reward.area),
  ["Wolvenhold", "Khari Bazaar", "Khari Crossing", "Qimah", "Kriar Village", "Howling Caves"],
);
assert.equal(plan.mismatchedLevels, 11);

const clearfell = plan.rewards.find((reward) => reward.area === "Clearfell");
assert.equal(clearfell.stat, "+10% to Cold Resistance");
assert.equal(clearfell.clientLevel, 2);

const spark = await findGemRequirement("Spark");
assert.equal(spark.minLevel, 1);
assert.equal(await findGemRequirement("no such gem"), null);

const context = {
  getLuaClient: () => null,
  ensureLuaClient: async () => {},
};
const response = await handlePlanLeveling(context, {
  class_name: "Ranger",
  ascendancy: "Deadeye",
  main_skill: "Spark",
});
const text = response.content[0].text;
assert.match(text, /^# Leveling Plan \(PoE2\): Ranger \(Deadeye\)/);
assert.match(text, /Main skill:\*\* Spark/);
assert.match(text, /SkillGems\.MinLevelReq; 2 rows/);
assert.match(text, /^## Act 1$/m);
assert.match(text, /\| Clearfell \| 2 \| \+10% to Cold Resistance \| Beira \|/);
assert.match(text, /30% increased Charm Charges Gained; \+1 Charm Slot/);
assert.doesNotMatch(text, /Gainednt/);
assert.match(text, /## Interlude 1 \(Act 5\)/);
assert.match(text, /\| Wolvenhold \| \? \(PoB2 records 64\) \|/);
assert.match(text, /## Epilog \(Act 6\)/);
assert.match(text, /\| Kingsmarch \| 53 \(PoB2 records 62\) \|/);
assert.match(text, /24 weapon-set passive points/);
assert.match(text, /- Level disagreements: 11; unmatched areas: 6\./);
assert.match(text, /no starter or support recommendation is invented/);
console.log("PASS leveling: 29 rewards, 8 chapters, 24 weapon-set points, client area levels");
