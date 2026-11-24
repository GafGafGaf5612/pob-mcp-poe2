// Monster data layer: level tables, map difficulty, varieties, areas.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  defaultMonsterStats,
  mapDifficulty,
  bossDifficulty,
  monsterVariety,
  monster,
  worldArea,
  areaMonsters,
} from "../../tools/poe2/data/monsters.mjs";

const l1 = defaultMonsterStats(1);
assert.equal(l1.level, 1);
assert.equal(l1.life, 15);
assert.equal(l1.experience, 17);
assert.equal(l1.ailmentThreshold, 15);
assert.equal(l1.poiseThreshold, 30);
assert.equal(Math.round(l1.damage * 100) / 100, 9.16);

const l100 = defaultMonsterStats(100);
assert.equal(l100.life, 56106);
assert.equal(Math.round(l100.damage * 100) / 100, 584.05);
assert.equal(l100.ailmentThreshold, 123287);

assert.throws(() => defaultMonsterStats(0), /level 0/);
assert.throws(() => defaultMonsterStats(101), /level 101/);

const mmd = mapDifficulty(66);
assert.equal(mmd.mapLevel, 66);
assert.deepEqual(mmd.stats.map((s) => s.stat), [
  "map_hidden_monster_life_+%_final",
  "map_hidden_monster_damage_+%_final",
]);
assert.throws(() => mapDifficulty(65), /level 65/);

const boss = bossDifficulty(1);
assert.equal(boss.mapLevel, 1);
assert.deepEqual(boss.stats.map((s) => s.stat), [
  "map_hidden_monster_life_+%_final",
  "map_hidden_monster_damage_+%_final",
  "monster_dropped_item_quantity_+%",
  "monster_dropped_item_rarity_+%",
  "ailment_threshold_pluspercent_final_for_map_boss",
]);
console.log("PASS monsters: level tables");

const monkey = monsterVariety("Metadata/Monsters/Monkeys/MonkeyJungle");
assert.equal(monkey.name, "Feral Primate");
assert.equal(monkey.lifeMultiplier, 65);
assert.equal(monkey.damageMultiplier, 65);
assert.equal(monkey.attackSpeed, 1005);
assert.equal(monkey.monsterType.id, "BloodMonkeyJungle");
assert.equal(monkey.monsterType.resistanceProfiles[0].id, "None");

const chief = monster("Metadata/Monsters/BloodChieftain/MonkeyChiefJungle");
assert.equal(chief.name, "Alpha Primate");
assert.equal(chief.lifeMultiplier, 175);
assert.equal(chief.monsterType.id, "BloodChieftainUpdatedRig");

const bramble = monsterVariety("Metadata/Monsters/MudBurrower/BrambleBurrower");
assert.deepEqual(
  bramble.monsterType.resistanceProfiles.map((profile) => profile.id),
  ["MinorFireVuln", "MinorColdResist"],
);
assert.equal(bramble.monsterType.resistanceProfiles[0].fire[0][0], -30);
assert.equal(bramble.monsterType.resistanceProfiles[1].cold[0][0], 30);
assert.equal(bramble.monsterType.resistanceProfiles[0].fire.length, 5);

assert.throws(() => monsterVariety("No/Such/Monster"), /No\/Such\/Monster/);
console.log("PASS monsters: varieties and resistance profiles");

const hideout = worldArea("PersonalHideout");
assert.equal(hideout.name, "Your Hideout");
assert.equal(hideout.areaLevel, 0);
assert.equal(hideout.isMapArea, false);

const design = worldArea("Design");
assert.equal(design.areaLevel, 1);
assert.deepEqual(design.bossIndices, [2490]);

const area = areaMonsters("Design");
assert.equal(area.bosses.length, 1);
assert.equal(area.bosses[0].id, "Metadata/Monsters/RitualWendigo/RitualWendigoBoss");
assert.equal(area.bosses[0].name, "The Bodach");

// The returned arrays are copies: mutating one must not poison the cache.
design.bossIndices.push(999);
assert.deepEqual(worldArea("Design").bossIndices, [2490]);
assert.equal(areaMonsters("Design").bosses.length, 1);

assert.throws(() => worldArea("NoSuchArea"), /NoSuchArea/);
console.log("PASS monsters: world areas");

const root = process.env.POB2_ROOT || join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
if (existsSync(join(root, "Data", "Misc.lua"))) {
  const lua = readFileSync(join(root, "Data", "Misc.lua"), "utf8");
  const numbers = (name) => {
    const body = lua.match(new RegExp(`${name}\\s*=\\s*\\{([^}]*)\\}`))?.[1] ?? "";
    return body.split(",").map((value) => Number(value.trim())).filter(Number.isFinite);
  };
  const life = numbers("monsterLifeTable");
  const damage = numbers("monsterDamageTable");
  for (let level = 1; level <= 100; level++) {
    const row = defaultMonsterStats(level);
    assert.equal(row.life, life[level - 1], `life level ${level}`);
    assert.ok(Math.abs(row.damage - damage[level - 1]) < 0.01, `damage level ${level}`);
  }
  console.log("PASS monsters: 100 levels match PoB2 monsterLifeTable/monsterDamageTable");
} else {
  console.log("SKIP monsters: PoB2 install not found, cross-check skipped");
}

