// PoB2 data JSON: bases, uniques, mods.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const bases = JSON.parse(readFileSync("tools/data/bases_poe2.json", "utf8"));
const shortsword = bases["Shortsword"];
assert.equal(shortsword.type, "One Hand Sword");
assert.equal(shortsword.weapon.PhysicalMin, 6);
assert.ok(shortsword.tags.includes("sword"));
assert.equal(bases["Abyssal Cuirass"].type, "Body Armour");
assert.equal(bases["Abyssal Cuirass"].quality, 20);
assert.equal(bases["Abyssal Cuirass"].armour.Armour, 570);
assert.ok(bases["Shortsword"].implicit.includes("Parry"));
// PoB2 0.26.0 loads Data/Bases/traptool.lua through Modules/Data.lua itemTypes.
assert.equal(bases["Clay Trap"].type, "Trap");
assert.ok(bases["Clay Trap"].implicit.includes("Shrapnel Trap"));
console.log("PASS data-json: bases");

const uniques = JSON.parse(readFileSync("tools/data/uniques_poe2.json", "utf8"));
assert.ok(uniques["amulet.lua"].some((text) => text.startsWith("The Anvil\nBloodstone Amulet")));
assert.ok(Object.keys(uniques).length >= 30);
console.log("PASS data-json: uniques");

const mods = JSON.parse(readFileSync("tools/data/mods_poe2.json", "utf8"));
const flask = mods.ModCharm["FlaskExtraCharges1"];
assert.equal(flask.group, "FlaskIncreasedMaxCharges");
assert.equal(flask.level, 1);
assert.deepEqual(flask.lines, ["(23-30)% increased maximum Charges"]);
assert.equal(mods.Essence["Metadata/Items/Currency/CurrencyLesserEssenceLife"].name, "Lesser Essence of the Body");
const rune = mods.ModRunes["Desert Rune"];
assert.equal(rune.weapon.type, "Rune");
assert.deepEqual(rune.weapon.lines, ["Adds 7 to 11 Fire Damage"]);
assert.ok(Object.keys(mods.ModItem).length > 1000);
assert.ok(Object.keys(mods.ModRunes).length > 200);
console.log("PASS data-json: mods");

const tree = JSON.parse(readFileSync("tools/data/tree05.json", "utf8"));
assert.equal(tree._meta.nodeCount, 4914);
assert.equal(tree.sockets.length, 18);
assert.equal(tree.nodes["64601"].name, "Hollow Palm Technique");

const tree10 = JSON.parse(readFileSync("tools/data/tree10.json", "utf8"));
assert.equal(tree10._meta.nodeCount, 5422);
assert.equal(tree10.sockets.length, 66);
assert.equal(tree10.nodes["65193"].name, "Viciousness");

const gems = JSON.parse(readFileSync("tools/data/gems_poe2.json", "utf8"));
assert.equal(gems._meta.count, 1243);
assert.equal(Object.values(gems.gems).find((gem) => gem.name === "Lightning Arrow").tier, 1);

const monster = JSON.parse(readFileSync("tools/data/monster_dmg_poe2.json", "utf8"));
assert.equal(monster.damage.length, 100);
assert.equal(monster.life[0], 15);
assert.equal(monster.life[99], 56106);
assert.ok(Math.abs(monster.damage[0] - 9.16) < 0.01);
console.log("PASS data-json: derived tables");

const rates = JSON.parse(readFileSync("tools/data/rates_poe2.json", "utf8"));
assert.equal(rates.chaos, 1);
assert.ok(rates.divine > 0);
assert.equal(rates._meta.primary, "divine");
assert.equal(rates._meta.secondary, "chaos");
console.log("PASS data-json: rates");
