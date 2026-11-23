import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolvePoE2Layout, readPob2Version, assertPob2Version } from "../../../src/utils/pob2Environment.js";
import { resolveConfiguredPoBLayout } from "../../../src/utils/pobLayout.js";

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

test("the configured PoE2 layout enforces the pinned version", () => {
  const root = mkdtempSync(join(tmpdir(), "pob2-"));
  mkdirSync(join(root, "Modules"));
  mkdirSync(join(root, "lua"));
  writeFileSync(join(root, "Launch.lua"), "--");
  writeFileSync(join(root, "manifest.xml"), '<PoBVersion><Version number="0.22.0"/></PoBVersion>');
  const oldGame = process.env.POB_GAME;
  const oldRoot = process.env.POB2_ROOT;
  process.env.POB_GAME = "poe2";
  process.env.POB2_ROOT = root;
  try {
    expect(() => resolveConfiguredPoBLayout()).toThrow(/0\.23\.1/);
  } finally {
    if (oldGame === undefined) delete process.env.POB_GAME; else process.env.POB_GAME = oldGame;
    if (oldRoot === undefined) delete process.env.POB2_ROOT; else process.env.POB2_ROOT = oldRoot;
  }
});
