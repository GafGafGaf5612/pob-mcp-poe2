import assert from "node:assert/strict";
import {
  assignGroups,
  detectGroupRole,
  measureBuildWeaponSets,
} from "../../src/services/weaponSetService.js";
import type { MeasuredWeaponGroup } from "../../src/types/weaponSet.js";

function stats(overrides: Record<string, unknown> = {}) {
  return {
    available: true,
    combinedDps: 0,
    ...overrides,
  };
}

function group(overrides: Partial<MeasuredWeaponGroup> = {}): MeasuredWeaponGroup {
  return {
    groupIndex: 1,
    label: "Group",
    slot: null,
    weaponTypes: [],
    skillTypes: [],
    supportGems: [],
    perSet: {
      "1": stats(),
      "2": stats(),
    },
    ...overrides,
  };
}

describe("detectGroupRole", () => {
  it("marks movement skills as move", () => {
    assert.equal(detectGroupRole(group({ skillTypes: ["Movement"] })), "move");
    assert.equal(detectGroupRole(group({ skillTypes: ["Travel"] })), "move");
    assert.equal(detectGroupRole(group({ skillTypes: ["Blink"] })), "move");
  });

  it("marks non-damaging curses and auras as utility", () => {
    assert.equal(detectGroupRole(group({ skillTypes: ["AppliesCurse"] })), "utility");
    assert.equal(detectGroupRole(group({ skillTypes: ["Aura"] })), "utility");
  });

  it("marks area damage as clear and single-target damage as boss", () => {
    assert.equal(
      detectGroupRole(
        group({
          skillTypes: ["Area", "Projectile"],
          perSet: { "1": stats({ combinedDps: 1000 }), "2": stats({ combinedDps: 500 }) },
        }),
      ),
      "clear",
    );
    assert.equal(
      detectGroupRole(
        group({
          skillTypes: ["Attack"],
          perSet: { "1": stats({ combinedDps: 1000 }), "2": stats({ combinedDps: 500 }) },
        }),
      ),
      "boss",
    );
  });

  it("refuses a Cast on meta group and says why", () => {
    const meta = group({
      supportGems: ["Cast on Dodge"],
      skillTypes: ["Area", "Spell"],
      perSet: { "1": stats({ combinedDps: 1000 }), "2": stats() },
    });
    assert.equal(detectGroupRole(meta), "unknown");
    const assigned = assignGroups({
      groups: [meta],
      weaponTypes: { "1": ["Staff"], "2": [] },
    })[0];
    assert.equal(assigned.role, "unknown");
    assert.match(assigned.reason, /trigger\/meta/);
  });

  it("refuses entity and trigger skills, but not support permissions", () => {
    for (const skillType of ["Minion", "SummonsTotem", "Brand", "Triggered", "InbuiltTrigger"]) {
      assert.equal(detectGroupRole(group({ skillTypes: [skillType] })), "unknown");
    }
    assert.equal(
      detectGroupRole(
        group({
          skillTypes: ["Totemable", "Attack"],
          perSet: { "1": stats({ combinedDps: 100 }), "2": stats() },
        }),
      ),
      "boss",
    );
  });

  it("marks a group with no damage as utility", () => {
    assert.equal(detectGroupRole(group({ skillTypes: ["Buff"] })), "utility");
  });
});

describe("assignGroups", () => {
  it("pins an explicit weapon slot", () => {
    const assigned = assignGroups({
      groups: [group({ slot: "Weapon 1 Swap" })],
      weaponTypes: { "1": ["Staff"], "2": ["Crossbow"] },
    });
    assert.equal(assigned[0].set, 2);
    assert.equal(assigned[0].reason, "explicit slot");
  });

  it("does not pin a non-weapon slot", () => {
    const assigned = assignGroups({
      groups: [
        group({
          slot: "Helmet",
          weaponTypes: [["Crossbow"]],
          perSet: { "1": stats(), "2": stats() },
        }),
      ],
      weaponTypes: { "1": ["Staff"], "2": ["Crossbow"] },
    });
    assert.equal(assigned[0].set, 2);
    assert.equal(assigned[0].reason, "weapon requirement");
  });

  it("chooses the set whose weapons match the skill", () => {
    const assigned = assignGroups({
      groups: [group({ weaponTypes: [["Crossbow"]] })],
      weaponTypes: { "1": ["Staff"], "2": ["Crossbow"] },
    });
    assert.equal(assigned[0].set, 2);
    assert.equal(assigned[0].reason, "weapon requirement");
  });

  it("chooses the higher measured DPS when both sets are available", () => {
    const assigned = assignGroups({
      groups: [
        group({
          perSet: {
            "1": stats({ combinedDps: 100 }),
            "2": stats({ combinedDps: 250 }),
          },
        }),
      ],
      weaponTypes: { "1": [], "2": [] },
    });
    assert.equal(assigned[0].set, 2);
    assert.equal(assigned[0].reason, "higher dps");
  });

  it("defaults to set 1 on a DPS tie", () => {
    const assigned = assignGroups({
      groups: [
        group({
          perSet: {
            "1": stats({ combinedDps: 100 }),
            "2": stats({ combinedDps: 100 }),
          },
        }),
      ],
      weaponTypes: { "1": [], "2": [] },
    });
    assert.equal(assigned[0].set, 1);
    assert.equal(assigned[0].reason, "tie default");
  });

  it("leaves an unresolvable group unassigned", () => {
    const assigned = assignGroups({
      groups: [
        group({
          perSet: {
            "1": { available: false, reason: "inactive weapon set" },
            "2": { available: false, reason: "inactive weapon set" },
          },
        }),
      ],
      weaponTypes: { "1": [], "2": [] },
    });
    assert.equal(assigned[0].set, null);
    assert.equal(assigned[0].role, "unknown");
    assert.match(assigned[0].reason, /no available/);
  });
});

describe("measureBuildWeaponSets", () => {
  it("throws when the bridge could not restore the build", async () => {
    const client = {
      measureWeaponSets: async () => ({
        groups: [],
        weaponTypes: { "1": [], "2": [] },
        weaponSwapSpeedMs: 0,
        weaponSwapSpeedMod: 1,
        activeItemSetId: 1,
        restored: false,
      }),
    } as never;
    await assert.rejects(
      () => measureBuildWeaponSets(client),
      /did not restore/,
    );
  });
});
