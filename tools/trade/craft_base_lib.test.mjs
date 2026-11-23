// TDD for the craft-base tool. Run: node --test tools/trade/craft_base_lib.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  benchCost,
  benchLegal,
  exaltGroupProbabilities,
  groupsFromTradeMods,
  maxLine,
  normalizeItemLine,
  openCountsFromGroups,
  parseSimDeltas,
  tradeQuery,
} from "./craft_base_lib.mjs";

test("maxLine takes the maximum of a bench range", () => {
  assert.equal(maxLine("+(71-85) to maximum Life"), "+85 to maximum Life");
  assert.equal(maxLine("(18-21)% increased Armour"), "21% increased Armour");
  assert.equal(maxLine("Regenerate 90 Energy Shield per second"), "Regenerate 90 Energy Shield per second");
});

test("benchCost knows the client 3.30 life craft", () => {
  const cost = benchCost({ group: "IncreasedLife", level: 80 });
  assert.equal(cost.amount, 4);
  assert.equal(cost.currency, "Chaos Orb");
});

test("benchLegal enforces ilvl, group and open slot", () => {
  const base = {
    type: "Prefix",
    group: "IncreasedLife",
    level: 80,
    cost: { amount: 4, currency: "Chaos Orb" },
  };
  assert.equal(benchLegal(base, { itemIlvl: 86, open: "prefix", existingGroups: new Set(), corrupted: false }), true);
  assert.equal(benchLegal(base, { itemIlvl: 79, open: "prefix", existingGroups: new Set(), corrupted: false }), false);
  assert.equal(benchLegal(base, { itemIlvl: 86, open: "suffix", existingGroups: new Set(), corrupted: false }), false);
  assert.equal(benchLegal(base, { itemIlvl: 86, open: "prefix", existingGroups: new Set(["IncreasedLife"]), corrupted: false }), false);
  assert.equal(benchLegal(base, { itemIlvl: 86, open: "prefix", existingGroups: new Set(), corrupted: true }), false);
  assert.equal(benchLegal(base, { itemIlvl: undefined, open: "prefix", existingGroups: new Set(), corrupted: false }), false);
});

test("tradeQuery for any open uses empty_affix, because the API rejects or-groups", () => {
  const q = tradeQuery({ base: "Majestic Plate", ilvl: 86, open: "any", keyMods: [], capChaos: 500 });
  assert.equal(q.query.stats.length, 1);
  assert.equal(q.query.stats[0].type, "and");
  assert.equal(q.query.stats[0].filters[0].id, "pseudo.pseudo_number_of_empty_affix_mods");
});

test("tradeQuery uses the verified empty-prefix filter and no price currency option", () => {
  const q = tradeQuery({
    base: "Majestic Plate",
    ilvl: 86,
    open: "prefix",
    keyMods: [{ id: "pseudo.pseudo_total_life", min: 80 }],
    capChaos: 500,
    req: { str: { max: 368 }, int: { max: 155 } },
    links: 6,
  });
  assert.equal(Array.isArray(q.query.stats), true);
  const ids = q.query.stats[0].filters.map((f) => f.id);
  assert.ok(ids.includes("pseudo.pseudo_number_of_empty_prefix_mods"));
  assert.ok(ids.includes("pseudo.pseudo_total_life"));
  assert.equal(q.query.filters.misc_filters.filters.corrupted.option, "false");
  assert.equal(q.query.filters.misc_filters.filters.mirrored.option, "false");
  assert.equal(q.query.filters.trade_filters.filters.price.max, 500);
  assert.equal("option" in q.query.filters.trade_filters.filters.price, false);
  assert.equal(q.query.filters.req_filters.filters.int.max, 155);
  assert.equal(q.query.filters.socket_filters.filters.links.min, 6);
});

test("exaltGroupProbabilities excludes existing groups and sums weights", () => {
  const pool = [
    { group: "IncreasedLife", type: "Prefix", weight: 1000 },
    { group: "IncreasedMana", type: "Prefix", weight: 1000 },
    { group: "FireResistance", type: "Prefix", weight: 2000 },
    { group: "ColdResistance", type: "Suffix", weight: 9999 },
  ];
  const res = exaltGroupProbabilities(pool, "Prefix", new Set(["IncreasedLife"]));
  assert.equal(res.total, 3000);
  assert.equal(res.groups.find((g) => g.group === "FireResistance").p, 2 / 3);
  assert.equal(res.groups.some((g) => g.group === "IncreasedLife"), false);
  assert.equal(res.groups.some((g) => g.group === "ColdResistance"), false);
});

test("normalizeItemLine removes values and trade markup", () => {
  assert.equal(normalizeItemLine("+30% to Fire Resistance"), normalizeItemLine("+(29-35)% to Fire Resistance"));
  assert.equal(normalizeItemLine("+8% to Quality of Socketed Gems"), normalizeItemLine("+(7-8)% to Quality of Socketed Gems"));
});

test("groupsFromTradeMods uses affix+level to resolve hybrid lines", () => {
  const rows = [
    {
      h: 4015621042,
      g: "LocalEnergyShieldAndStunRecoveryPercent",
      t: "Prefix",
      level: 30,
      affix: "Boggart's",
      text: ["(21-26)% increased Energy Shield", "(10-11)% increased Stun and Block Recovery"],
    },
    {
      h: 2511217560,
      g: "StunRecovery",
      t: "Suffix",
      level: 28,
      affix: "of Iron Skin",
      text: ["(17-19)% increased Stun and Block Recovery"],
    },
  ];
  const raw = [
    { hash: "stat.explicit.stat_4015621042", mods: [{ name: "Boggart's", level: 30 }], description: "22% increased Energy Shield" },
    { hash: "stat.explicit.stat_2511217560", mods: [{ name: "of Iron Skin", level: 28 }], description: "18% increased Stun and Block Recovery" },
  ];
  const res = groupsFromTradeMods(rows, raw);
  assert.deepEqual([...res.groups].sort(), ["LocalEnergyShieldAndStunRecoveryPercent", "StunRecovery"]);
});

test("openCountsFromGroups counts known groups only and caps at 3", () => {
  const types = new Map([
    ["IncreasedLife", "Prefix"],
    ["LocalEnergyShieldPercent", "Prefix"],
    ["FireResistance", "Suffix"],
    ["ColdResistance", "Suffix"],
  ]);
  const res = openCountsFromGroups(new Set(["IncreasedLife", "FireResistance", "RunesmithUnknown"]), types);
  assert.deepEqual(res, { prefix: 2, suffix: 2 });
  const full = openCountsFromGroups(new Set(["IncreasedLife", "LocalEnergyShieldPercent", "FireResistance", "ColdResistance"]), types);
  assert.deepEqual(full, { prefix: 1, suffix: 1 });
});

test("parseSimDeltas reads Windows-style thousands and requirement failures", () => {
  const d = parseSimDeltas(`
Combined DPS: 6.377.314 → 6.361.887  -15.427 (-0.2%)
Effective HP: 33.389 → 32.223  -1.166 (-3.5%)
Life: 4.835 → 4.823  -12 (-0.2%)
Attribute requirements not met — this gear would be disabled in game:
  Intelligence: needs 194, has 155
`);
  assert.equal(d.fromDps, 6377314);
  assert.equal(d.dps, 6361887);
  assert.equal(d.ehp, 32223);
  assert.equal(d.life, 4823);
  assert.equal(d.reqFail, true);
});
