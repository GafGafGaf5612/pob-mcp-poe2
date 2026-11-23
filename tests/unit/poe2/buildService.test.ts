import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { XMLParser } from "fast-xml-parser";
import { unwrapBuild, weaponSetsOf } from "../../../src/utils/pobXml.js";

test("PoE2 root is accepted and weapon sets are read", () => {
  const xml = readFileSync(resolve("builds/2026-11-23_poe2-port/probe-new-build.xml"), "utf8");
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" });
  const parsed = parser.parse(xml);
  const build = unwrapBuild(parsed);
  expect(build?.Build?.["@_className"]).toBe("Ranger");
  expect(build?.Tree?.Spec?.["@_treeVersion"]).toBe("0_5");
  const sets = weaponSetsOf({ WeaponSet1: { "@_nodes": "1,2" }, WeaponSet2: { "@_nodes": "3" } });
  expect(sets).toEqual({ 1: [1, 2], 2: [3] });
});
