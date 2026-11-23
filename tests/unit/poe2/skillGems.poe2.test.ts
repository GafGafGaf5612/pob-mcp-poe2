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

  test("a fire support fits a fire skill and is rejected for a lightning skill", () => {
    const service = new SkillGemService();
    expect(service.isSupportCompatibleForSkill("Scouring Flame", "Fireball")).toBe(true);
    expect(service.isSupportCompatibleForSkill("Scouring Flame", "Lightning Arrow")).toBe(false);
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
