import type { PoBLuaApiClient } from "../pobLuaBridge.js";
import { wrapHandler } from "../utils/errorHandling.js";
import { readNamedBuild } from "../utils/namedBuild.js";
import {
  evaluateMap,
  type EvaluateMapOptions,
  type EvaluateMapResult,
} from "../services/mapEvaluationService.js";

interface MapEvaluationContext {
  pobDirectory: string;
  getLuaClient: () => PoBLuaApiClient | null;
  ensureLuaClient: () => Promise<void>;
}

export interface EvaluateMapArgs {
  build_name?: string;
  map_tier?: number;
  map_mods?: number;
  boss?: string;
  boss_resistances?: { fire: number; cold: number; lightning: number; chaos: number };
  target_map_minutes?: number;
  target_clear_minutes?: number;
  max_map_minutes?: number;
  target_boss_seconds?: number;
  target_map_boss_seconds?: number;
  ehp_buffer?: number;
  r_sat?: number;
  policy?:
    | "auto"
    | {
        clear_group?: number;
        boss_group?: number;
        move_group?: number;
        utility_groups?: number[];
      };
}

function toOptions(args: EvaluateMapArgs): EvaluateMapOptions {
  const policy =
    args.policy === "auto" || args.policy == null
      ? "auto"
      : {
          clearGroup: args.policy.clear_group,
          bossGroup: args.policy.boss_group,
          moveGroup: args.policy.move_group,
          utilityGroups: args.policy.utility_groups,
        };
  return {
    buildName: args.build_name,
    mapTier: args.map_tier ?? 15,
    mapMods: args.map_mods ?? 6,
    boss: args.boss ?? "The Arbiter of Ash",
    bossResistances: args.boss_resistances,
    targetMapMinutes: args.target_map_minutes ?? 8,
    targetClearMinutes: args.target_clear_minutes,
    maxMapMinutes: args.max_map_minutes ?? 16,
    targetBossSeconds: args.target_boss_seconds ?? 30,
    targetMapBossSeconds: args.target_map_boss_seconds ?? 10,
    ehpBuffer: args.ehp_buffer ?? 0.2,
    rSat: args.r_sat ?? 2,
    policy,
  };
}

function num(value: number, digits = 2): string {
  return Number.isFinite(value) ? value.toFixed(digits) : "∞";
}

function numOrNa(value: number | null, digits = 2): string {
  return value == null ? "n/a" : num(value, digits);
}

function formatResult(result: EvaluateMapResult): string {
  const lines: string[] = [];
  lines.push("=== evaluate_map ===");
  lines.push(`verdict: ${result.verdict}`);
  lines.push(`score: ${numOrNa(result.score, 3)}`);
  lines.push("");
  lines.push("Three axes:");
  lines.push(`  DPS_boss: ${num(result.metrics.dpsBoss, 0)} (ref ${num(result.metrics.dpsRef, 0)})`);
  lines.push(`  DPS_map_boss: ${num(result.metrics.mapBossDps, 0)}`);
  lines.push(
    `  EHP_margin: ${numOrNa(result.metrics.ehpMargin)} (R_score: ${numOrNa(result.metrics.rScore)})`,
  );
  lines.push(
    `  T_clear: ${num(result.metrics.tClearMinutes)} min (ref ${num(result.metrics.tClearRefMinutes)} min); ` +
      `T_map: ${num(result.metrics.tMapMinutes)} min`,
  );
  if (result.metrics.axisShares != null) {
    const shares = result.metrics.axisShares;
    lines.push(
      `  axis_shares: dps=${(shares.dps * 100).toFixed(1)}% ehp=${(shares.ehp * 100).toFixed(1)}% ` +
        `t_clear=${(shares.tClear * 100).toFixed(1)}%`,
    );
  }
  lines.push("");
  lines.push("Phase times (s):");
  lines.push(
    `  move ${num(result.metrics.tMoveSeconds, 1)}, packs ${num(result.metrics.tPacksSeconds, 1)}, ` +
      `rares ${num(result.metrics.tRaresSeconds, 1)}, boss ${num(result.metrics.tBossSeconds, 1)}, ` +
      `swaps ${num(result.metrics.tSwapsSeconds, 1)}, utility ${num(result.metrics.tUtilitySeconds, 1)}`,
  );
  lines.push(`  weapon swap: ${num(result.metrics.weaponSwapSpeedMs, 1)} ms per swap`);
  lines.push("");
  lines.push(
    `stress_test: k*=${numOrNa(result.stressTest.breakingMultiplier, 3)} ` +
      `threshold=${num(result.stressTest.threshold, 3)} status=${result.stressTest.status}`,
  );
  lines.push("");
  lines.push(`applied_effects: ${result.appliedEffects.length > 0 ? result.appliedEffects.join(", ") : "(none)"}`);
  lines.push(`risk_flags: ${result.riskFlags.length > 0 ? result.riskFlags.join(", ") : "(none)"}`);
  lines.push("");
  lines.push("sets:");
  for (const set of result.sets) {
    lines.push(
      `  set ${set.set}: items=[${set.items.join(", ")}] ` +
        `dps=${num(set.dpsBoss, 0)} ehp_margin=${set.ehpMargin == null ? "n/a" : num(set.ehpMargin)}`,
    );
    for (const group of set.groups) {
      lines.push(
        `    [${group.role}] group ${group.groupIndex} "${group.label}" ` +
          `set=${group.set ?? "-"} slot=${group.slot ?? "-"} reason=${group.reason}`,
      );
    }
  }
  lines.push("");
  lines.push("gates:");
  for (const gate of result.gates) {
    lines.push(`  [${gate.status}] ${gate.id}: ${gate.detail}`);
  }
  lines.push("");
  lines.push("risk_matrix:");
  for (const cell of result.riskMatrix) {
    const flags = cell.flags.length > 0 ? ` [${cell.flags.join(",")}]` : "";
    lines.push(
      `  ${cell.state} | ${cell.scenario} | ${cell.margin == null ? "n/a" : num(cell.margin)} | ${cell.status}${flags}`,
    );
  }
  lines.push("");
  lines.push(`limiting_factor: ${result.limitingFactor}`);
  lines.push("");
  lines.push("assumptions:");
  for (const assumption of result.assumptions) lines.push(`  - ${assumption}`);
  lines.push("");
  lines.push("not_modeled:");
  for (const item of result.notModeled) lines.push(`  - ${item}`);
  lines.push("");
  lines.push("sanity_warnings:");
  if (result.sanityWarnings.length === 0) lines.push("  (none)");
  else for (const item of result.sanityWarnings) lines.push(`  - ${item}`);
  return lines.join("\n");
}

export async function handleEvaluateMap(
  context: MapEvaluationContext,
  args: EvaluateMapArgs,
) {
  return wrapHandler("evaluate map", async () => {
    await context.ensureLuaClient();
    const client = context.getLuaClient();
    if (!client) throw new Error("Lua client not initialized");

    const capabilities = await client.getCapabilities();
    if (capabilities.game !== "poe2") {
      throw new Error(`evaluate_map is PoE2-only; active game is ${capabilities.game}`);
    }

    if (args.build_name) {
      const xml = await readNamedBuild(args.build_name, context.pobDirectory);
      await client.loadBuildXml(xml, args.build_name);
    }

    const result = await evaluateMap(client, toOptions(args));
    return {
      content: [{ type: "text" as const, text: formatResult(result) }],
    };
  });
}
