import { SkillGemService } from "../../../src/services/skillGemService";
import { GEMS05 } from "../../../src/data/gems05.generated";

describe("PoE2 gem data and support compatibility", () => {
  test("the snapshot carries active and support gems with PoE2 tags", () => {
    const gems = Object.values(GEMS05);
    expect(gems.length).toBe(966);
    const lightningArrow = gems.find((gem) => gem.name === "Lightning Arrow");
    expect(lightningArrow?.tags).toEqual(expect.arrayContaining(["attack", "projectile"]));
    const rapidAttacks = gems.find((gem) => gem.name === "Rapid Attacks I");
    expect(rapidAttacks?.tags).toEqual(expect.arrayContaining(["support", "attack"]));
  });

  test("a support is rejected when its non-damage tag does not fit the skill", () => {
    const service = new SkillGemService();
    expect(service.isSupportCompatibleForSkill("Rapid Attacks I", "Crossbow Shot")).toBe(true);
    expect(service.isSupportCompatibleForSkill("Rapid Attacks I", "Fireball")).toBe(false);
  });

  test("a physical-tagged support can support a crossbow hit", () => {
    const service = new SkillGemService();
    expect(service.isSupportCompatibleForSkill("Bleed I", "Crossbow Shot")).toBe(true);
    expect(service.isSupportCompatibleForSkill("Armour Break I", "Crossbow Shot")).toBe(true);
    expect(service.isSupportCompatibleForSkill("Brutality III", "Crossbow Shot")).toBe(true);
  });

  test("analysis rates a compatible PoE2 support without the PoE1 recommended list", () => {
    const build = {
      Skills: {
        SkillSet: {
          Skill: {
            slot: "Weapon 1",
            Gem: [
              { nameSpec: "Crossbow Shot", level: "20", quality: "0" },
              { nameSpec: "Ammo Conservation II", level: "1", quality: "0" },
            ],
          },
        },
      },
    } as never;
    const analysis = new SkillGemService().analyzeSkillLinks(build, 0);
    const support = analysis.supports[0];
    expect(support.rating).toBe("good");
    expect(support.issues ?? []).not.toEqual(
      expect.arrayContaining(["Not in recommended support list for this archetype"]),
    );
  });
});
