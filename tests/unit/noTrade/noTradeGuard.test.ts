import fs from "node:fs";
import path from "node:path";
import { handleCreateNoTradeBuild } from "../../../src/handlers/noTradeHandler";
import type { FlowLua } from "../../../src/services/noTrade/flows";

const NO_TRADE_FILES = [
  "src/handlers/noTradeHandler.ts",
  ...fs
    .readdirSync(path.join(process.cwd(), "src/services/noTrade"))
    .filter((name) => name.endsWith(".ts"))
    .map((name) => path.join("src/services/noTrade", name)),
];

test("no-trade sources never reference a trade client or trade service", () => {
  for (const file of NO_TRADE_FILES) {
    const source = fs.readFileSync(path.join(process.cwd(), file), "utf8");
    expect({ file, trade: /TradeApiClient|tradeClient|poe2Shopping|poe2TradeBands/.test(source) }).toEqual({
      file,
      trade: false,
    });
  }
});

function fakeLua(): FlowLua {
  const stats = { TotalDPS: 10, TotalEHP: 100, Life: 100, Str: 50, Dex: 50, Int: 50 };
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
      return [];
    },
    async addItem() {
      return { id: 1 };
    },
    async getStats() {
      return stats;
    },
    async getTree() {
      return { pointsBudget: 1, commonPointsUsed: 1, nodes: [1] };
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

test("the handler runs with no session and trade disabled", async () => {
  const previousSession = process.env.POE_SESSION_ID;
  const previousTrade = process.env.POE_TRADE_ENABLED;
  delete process.env.POE_SESSION_ID;
  process.env.POE_TRADE_ENABLED = "false";
  try {
    const dir = fs.mkdtempSync(path.join(process.cwd(), "builds/.pob-mcp/notrade-guard-"));
    const result = await handleCreateNoTradeBuild(
      {
        pobDirectory: dir,
        ensureLuaClient: async () => {},
        getLuaClient: () => fakeLua() as never,
        readBuildXml: async () => "<PathOfBuilding2 />",
        now: () => new Date("2026-12-02T12:00:00Z"),
      },
      { mode: "regear", build_name: "reference.xml", unique_policy: "none" },
    );
    expect(result.content[0].text).toContain("Saved:");
    expect(result.content[0].text).not.toMatch(/Market:|price|trade2/i);
  } finally {
    if (previousSession === undefined) delete process.env.POE_SESSION_ID;
    else process.env.POE_SESSION_ID = previousSession;
    if (previousTrade === undefined) delete process.env.POE_TRADE_ENABLED;
    else process.env.POE_TRADE_ENABLED = previousTrade;
  }
});
