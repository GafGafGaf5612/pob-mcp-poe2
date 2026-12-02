import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { handleCreateNoTradeBuild, type NoTradeContext } from "../../../src/handlers/noTradeHandler";
import type { FlowLua } from "../../../src/services/noTrade/flows";

function fakeLua(): FlowLua {
  const stats = { TotalDPS: 1000, TotalEHP: 2000, Life: 1500, Str: 300, Dex: 300, Int: 300 };
  return {
    async loadBuildXml() {
      return {};
    },
    async newBuild() {
      return {};
    },
    async setLevel() {},
    async createSocketGroup() {
      return { index: 1 };
    },
    async addGem() {
      return {};
    },
    async getItems() {
      return [{ slot: "Helmet", baseName: "Ancient Visor" }];
    },
    async addItem() {
      return { id: 1 };
    },
    async getStats() {
      return stats;
    },
    async getTree() {
      return { pointsBudget: 1, commonPointsUsed: 0, nodes: [] };
    },
    async calcWith() {
      return { output: stats, base: stats };
    },
    async updateTreeDelta() {
      return { tree: { nodes: [1] } };
    },
    async saveBuild(filePath: string) {
      return { path: filePath, size: 1 };
    },
  };
}

function context(dir: string): NoTradeContext {
  return {
    pobDirectory: dir,
    ensureLuaClient: async () => {},
    getLuaClient: () => fakeLua() as never,
    readBuildXml: async () => "<PathOfBuilding2 />",
    now: () => new Date("2026-12-02T12:00:00Z"),
  };
}

test("regear writes the XML path and a JSON artifact", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "notrade-"));
  const result = await handleCreateNoTradeBuild(context(dir), {
    mode: "regear",
    build_name: "reference.xml",
  });
  const text = result.content[0].text;
  expect(text).toContain("Saved:");
  expect(text).toContain("Seed:");

  const folder = path.join(dir, "2026-12-02_notrade");
  const files = fs.readdirSync(folder);
  expect(files.some((file) => file.endsWith(".json"))).toBe(true);
});

test("assemble without primary_skill fails with a named argument", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "notrade-"));
  await expect(
    handleCreateNoTradeBuild(context(dir), {
      mode: "assemble",
      class_name: "Ranger",
      weapon_base: "Bow",
    }),
  ).rejects.toThrow(/primary_skill/);
});

test("regear without build_name fails with a named argument", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "notrade-"));
  await expect(
    handleCreateNoTradeBuild(context(dir), { mode: "regear" }),
  ).rejects.toThrow(/build_name/);
});
