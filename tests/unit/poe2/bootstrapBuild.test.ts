import { bootstrapBuildXml } from "../../../src/server/bootstrapBuild.js";

test("PoE2 bootstrap uses PathOfBuilding2 and tree 1_0", () => {
  const xml = bootstrapBuildXml("poe2", 1);
  expect(xml).toContain("<PathOfBuilding2>");
  expect(xml).toContain('targetVersion="1_0"');
  expect(xml).toContain('className="Ranger"');
  expect(xml).not.toContain("<PathOfBuilding>");
});
