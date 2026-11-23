import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolvePoE2Layout, readPob2Version, assertPob2Version } from "../../../src/utils/pob2Environment.js";

test("release layout points at root, lua/ modules and the repo wrapper", () => {
  const root = mkdtempSync(join(tmpdir(), "pob2-"));
  mkdirSync(join(root, "Modules"));
  mkdirSync(join(root, "lua"));
  writeFileSync(join(root, "Launch.lua"), "--");
  writeFileSync(join(root, "manifest.xml"), '<PoBVersion><Version number="0.23.1"/></PoBVersion>');
  const layout = resolvePoE2Layout(root);
  expect(layout.kind).toBe("release");
  expect(layout.src).toBe(root);
  expect(layout.luaPath).toContain(join(root, "lua", "?.lua"));
  expect(layout.luaPath).toContain(join(root, "lua", "?", "init.lua"));
  expect(layout.luaCPath).toContain(join(root, "?.dll"));
  expect(layout.wrapper.endsWith(join("lua", "headless_pob2.lua"))).toBe(true);
  expect(readPob2Version(root)).toBe("0.23.1");
});

test("version mismatch is a hard error", () => {
  const root = mkdtempSync(join(tmpdir(), "pob2-"));
  mkdirSync(join(root, "Modules"));
  mkdirSync(join(root, "lua"));
  writeFileSync(join(root, "Launch.lua"), "--");
  writeFileSync(join(root, "manifest.xml"), '<PoBVersion><Version number="0.22.0"/></PoBVersion>');
  expect(() => assertPob2Version(resolvePoE2Layout(root))).toThrow(/0\.23\.1/);
});
