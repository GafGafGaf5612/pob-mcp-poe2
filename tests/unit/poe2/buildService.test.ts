import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { XMLParser } from "fast-xml-parser";
import { asArray, unwrapBuild, weaponSetsOf } from "../../../src/utils/pobXml.js";

test("PoE2 root is accepted and weapon sets are read", () => {
  const xml = readFileSync(resolve("tests/fixtures/poe2/new-build.xml"), "utf8");
  // Same parser options as BuildService: attributes become plain keys.
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "" });
  const parsed = parser.parse(xml);
  const build = unwrapBuild(parsed);
  expect(build?.Build?.className).toBe("Ranger");
  expect(asArray(build?.Tree?.Spec)[0]?.treeVersion).toBe("0_5");
  const sets = weaponSetsOf({ WeaponSet1: { nodes: "1,2" }, WeaponSet2: { nodes: "3" } });
  expect(sets).toEqual({ 1: [1, 2], 2: [3] });
});
