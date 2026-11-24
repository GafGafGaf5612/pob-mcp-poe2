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
assert.ok(bases["Abyssal Cuirass"].implicit.includes("Regenerate"));
console.log("PASS data-json: bases");

const uniques = JSON.parse(readFileSync("tools/data/uniques_poe2.json", "utf8"));
assert.ok(uniques["amulet.lua"].some((text) => text.startsWith("The Anvil\nBloodstone Amulet")));
assert.ok(Object.keys(uniques).length >= 30);
console.log("PASS data-json: uniques");

const mods = JSON.parse(readFileSync("tools/data/mods_poe2.json", "utf8"));
const flask = mods.ModCharm["FlaskExtraCharges1"];
assert.equal(flask.group, "FlaskIncreasedMaxCharges");
assert.equal(flask.level, 1);
assert.deepEqual(flask.lines, ["(23-30)% increased Charges"]);
assert.equal(mods.Essence["Metadata/Items/Currency/CurrencyLesserEssenceLife"].name, "Lesser Essence of the Body");
assert.ok(Object.keys(mods.ModItem).length > 1000);
assert.ok(Object.keys(mods.ModRunes).length > 100);
console.log("PASS data-json: mods");
