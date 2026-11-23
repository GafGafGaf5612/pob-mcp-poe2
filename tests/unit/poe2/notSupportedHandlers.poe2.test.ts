import { handleClassifyItemAffixes, handleListCraftableMods } from "../../../src/handlers/affixHandlers";
import { handlePlanLeveling } from "../../../src/handlers/levelingHandlers";
import { handleCreateBudgetBuild } from "../../../src/handlers/advancedOptimizationHandlers";
import { handleCheckBossReadiness } from "../../../src/handlers/bossReadinessHandlers";
import { handleGemUpgradePath } from "../../../src/handlers/skillGemHandlers";

const notSupported = (result: { content: Array<{ text: string }> }) =>
  result.content[0].text.startsWith("notSupported:");

describe("PoE1-only tools answer notSupported on PoE2", () => {
  beforeAll(() => {
    process.env.POB_GAME = "poe2";
  });

  test("affix and craft tables name the absent PoB2 data", async () => {
    const classify = await handleClassifyItemAffixes({ mod_lines: ["+10 to maximum Life"] });
    const crafts = await handleListCraftableMods({ item_class: "Helmet", item_level: 80 });
    expect(notSupported(classify)).toBe(true);
    expect(classify.content[0].text).toContain("ModMaster.lua");
    expect(notSupported(crafts)).toBe(true);
    expect(crafts.content[0].text).toContain("ModMaster.lua");
  });

  test("leveling, budget and boss advice name the PoE1 data they still use", async () => {
    const leveling = await handlePlanLeveling({} as never, { build_name: "reference.xml" });
    const budget = await handleCreateBudgetBuild({} as never, "reference.xml");
    const boss = await handleCheckBossReadiness({} as never, "pinnacle");
    expect(notSupported(leveling)).toBe(true);
    expect(leveling.content[0].text).toContain("PoE2 campaign");
    expect(notSupported(budget)).toBe(true);
    expect(budget.content[0].text).toContain("Exalted");
    expect(notSupported(boss)).toBe(true);
    expect(boss.content[0].text).toContain("PoE1 bosses");
  });

  test("gem upgrade advice names the PoE1 level/corruption model", async () => {
    const result = await handleGemUpgradePath({} as never, {});
    expect(result.content[0].text).toContain("notSupported: gem_upgrade_path");
    expect(result.content[0].text).toContain("PoE2 supports cap at level 1");
  });
});
