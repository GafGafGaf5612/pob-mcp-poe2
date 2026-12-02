/**
 * MCP handler for `create_no_trade_build`.
 *
 * Builds or re-gears a PoE2 build without trade: white bases plus emulated
 * crafting. No trade client is part of its context, so the mode cannot price
 * or search the market even by accident.
 */
import fs from "node:fs";
import path from "node:path";
import type { PoBLuaApiClient } from "../pobLuaBridge.js";
import { SkillGemService } from "../services/skillGemService.js";
import { loadPoe2Data } from "../services/noTrade/data.js";
import { loadNoTradePolicy, loadUniqueExclusions } from "../services/noTrade/config.js";
import { runNoTrade, type FlowLua } from "../services/noTrade/flows.js";
import { GEAR_SLOTS } from "../services/noTrade/gearOptimizer.js";
import { buildArtifact, renderReport } from "../services/noTrade/report.js";
import type { CraftEffort } from "../services/noTrade/policy.js";
import { uniqueCandidatesForSlot, type UniquePolicy } from "../services/noTrade/uniquePolicy.js";

export interface NoTradeContext {
  pobDirectory: string;
  ensureLuaClient: () => Promise<void>;
  getLuaClient: () => PoBLuaApiClient | null;
  readBuildXml: (name: string) => Promise<string>;
  now?: () => Date;
}

export interface NoTradeArgs {
  mode?: string;
  build_name?: string;
  class_name?: string;
  ascendancy?: string;
  primary_skill?: string;
  weapon_base?: string;
  level?: number;
  effort?: string;
  unique_policy?: string;
  detail?: boolean;
  seed?: number;
  grow_budget?: number;
  max_candidates?: number;
}

const EFFORTS: CraftEffort[] = ["league-start", "mid", "endgame"];
const POLICIES: UniquePolicy[] = ["none", "droppable", "all"];

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function safeName(text: string): string {
  return text
    .replace(/\.xml$/i, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
}

export async function handleCreateNoTradeBuild(
  context: NoTradeContext,
  args: NoTradeArgs,
): Promise<{ content: Array<{ type: "text"; text: string }> }> {
  const mode = args.mode;
  if (mode !== "regear" && mode !== "assemble") {
    throw new Error("create_no_trade_build: mode must be 'regear' or 'assemble'");
  }
  if (mode === "regear" && !args.build_name) {
    throw new Error("create_no_trade_build: regear requires build_name");
  }
  if (mode === "assemble") {
    if (!args.class_name) throw new Error("create_no_trade_build: assemble requires class_name");
    if (!args.primary_skill) {
      throw new Error("create_no_trade_build: assemble requires primary_skill");
    }
    if (!args.weapon_base) throw new Error("create_no_trade_build: assemble requires weapon_base");
  }

  const effort = (args.effort ?? "league-start") as CraftEffort;
  if (!EFFORTS.includes(effort)) {
    throw new Error(`create_no_trade_build: effort must be one of ${EFFORTS.join(", ")}`);
  }
  const uniquePolicy = (args.unique_policy ?? "droppable") as UniquePolicy;
  if (!POLICIES.includes(uniquePolicy)) {
    throw new Error(`create_no_trade_build: unique_policy must be one of ${POLICIES.join(", ")}`);
  }
  const level = args.level ?? 90;
  if (!Number.isInteger(level) || level < 1 || level > 100) {
    throw new Error("create_no_trade_build: level must be an integer 1..100");
  }

  await context.ensureLuaClient();
  const lua = context.getLuaClient();
  if (!lua) throw new Error("create_no_trade_build: the PoB Lua bridge is not available");

  const data = await loadPoe2Data();
  const policy = loadNoTradePolicy();
  const exclusions = loadUniqueExclusions();
  const uniqueCandidates: Record<string, ReturnType<typeof uniqueCandidatesForSlot>> = {};
  if (uniquePolicy !== "none") {
    for (const slot of GEAR_SLOTS) {
      uniqueCandidates[slot] = uniqueCandidatesForSlot(data, slot, uniquePolicy, exclusions);
    }
  }

  const goal = args.build_name ?? `${args.class_name}-${args.primary_skill}`;
  const seed = args.seed ?? fnv1a(goal);
  const date = (context.now?.() ?? new Date()).toISOString().slice(0, 10);
  const buildDir = path.join(context.pobDirectory, `${date}_notrade`);
  fs.mkdirSync(buildDir, { recursive: true });

  const safeGoal = safeName(goal) || `build-${fnv1a(goal).toString(16)}`;
  const saveName = `${safeGoal}-notrade.xml`;
  const gemService = new SkillGemService();

  const result = await runNoTrade({
    mode,
    buildName: args.build_name,
    className: args.class_name,
    ascendancy: args.ascendancy,
    primarySkill: args.primary_skill,
    weaponBase: args.weapon_base,
    level,
    effort,
    uniquePolicy,
    detail: args.detail ?? false,
    seed,
    saveName,
    buildDir,
    data,
    policy,
    lua: lua as unknown as FlowLua,
    readBuildXml: context.readBuildXml,
    uniqueCandidates,
    supportsFor: (skill) => gemService.getCompatibleSupportNames(skill),
    growBudget: args.grow_budget,
    maxCandidatesPerSlot: args.max_candidates,
  });

  const reportOptions = { seed, effort, uniquePolicy, detail: args.detail ?? false, level };
  const artifact = buildArtifact(result, reportOptions);
  const artifactPath = path.join(buildDir, saveName.replace(/\.xml$/i, ".json"));
  fs.writeFileSync(artifactPath, JSON.stringify(artifact, null, 2), "utf8");

  return {
    content: [
      {
        type: "text",
        text: `${renderReport(result, reportOptions)}\n\nArtifact: ${artifactPath}`,
      },
    ],
  };
}
