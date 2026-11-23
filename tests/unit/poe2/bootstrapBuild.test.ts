import { bootstrapBuildXml } from "../../../src/server/bootstrapBuild.js";

test("PoE2 bootstrap uses PathOfBuilding2 and tree 0_5", () => {
  const xml = bootstrapBuildXml("poe2", 1);
  expect(xml).toContain("<PathOfBuilding2>");
  expect(xml).toContain('targetVersion="0_5"');
  expect(xml).toContain('className="Ranger"');
  expect(xml).not.toContain("<PathOfBuilding>");
});
