/**
 * Report and JSON artifact for the no-trade mode.
 *
 * Everything the user sees is derived from the measured run: the model, the
 * seed, per-slot items, and explicit "не проверено" markers where the repo
 * has no data. `detail` never claims game-accurate probabilities.
 */
import type { CraftEffort } from "./policy.js";
import type { UniquePolicy } from "./uniquePolicy.js";
import type { RunResult } from "./flows.js";

export interface ReportOptions {
  seed: number;
  effort: CraftEffort;
  uniquePolicy: UniquePolicy;
  detail: boolean;
  level?: number;
}

const nf = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

const pct = (before: number, after: number): string => {
  if (before <= 0) return after > 0 ? "+inf%" : "n/a";
  const delta = ((after - before) / before) * 100;
  return `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}%`;
};

const resistanceLine = (stats: Record<string, number | string>): string => {
  const parts = (
    [
      ["Fire", "FireResist"],
      ["Cold", "ColdResist"],
      ["Lightning", "LightningResist"],
      ["Chaos", "ChaosResist"],
    ] as const
  ).map(([label, key]) => {
    const value = Number(stats[key] ?? 0);
    const cap = label === "Chaos" ? 0 : 75;
    const gap = cap > 0 ? Math.max(0, cap - value) : 0;
    return `${label} resistance: ${value}${gap > 0 ? ` (gap ${gap})` : ""}`;
  });
  return parts.join(", ");
};

const resistSummary = (stats: Record<string, number | string>): string => {
  const gaps = (
    [
      ["Fire", "FireResist"],
      ["Cold", "ColdResist"],
      ["Lightning", "LightningResist"],
    ] as const
  )
    .map(([label, key]) => [label, 75 - Number(stats[key] ?? 0)] as const)
    .filter(([, gap]) => gap > 0)
    .map(([label, gap]) => `${label} not capped (${gap} missing)`);
  return gaps.length > 0 ? gaps.join("; ") : "all elemental resistances capped";
};

const assembleVerdict = (stats: Record<string, number | string>): string => {
  const gaps = (
    [
      ["Fire", "FireResist"],
      ["Cold", "ColdResist"],
      ["Lightning", "LightningResist"],
    ] as const
  )
    .map(([label, key]) => [label, 75 - Number(stats[key] ?? 0)] as const)
    .filter(([, gap]) => gap > 0)
    .map(([label, gap]) => `${label} -${gap}`);
  const chaos = Number(stats.ChaosResist ?? 0);
  if (chaos < 0) gaps.push(`Chaos ${chaos}`);
  return gaps.length > 0
    ? `Build не собран: caps missed (${gaps.join(", ")})`
    : "Build assembled: elemental caps met";
};

const assumptions = (opts: ReportOptions): string[] => {
  const list = [
    "Item level = character level: bases_poe2.json has no drop level — не проверено",
    "Mod values are the median of each tier range, not the best roll",
    "Item sources and drop availability have no field in the dump — не проверено",
    "Flasks, charms, jewels, Weapon 1/2 Swap and Ring 3 are outside v1",
  ];
  if (opts.detail) {
    list.push(
      "detail: модель, не шансы игры — weightVal in mods_poe2.json is 0/1 (allowed/not), not a spawn probability",
    );
  }
  return list;
};

export function renderReport(result: RunResult, opts: ReportOptions): string {
  const lines: string[] = [
    `=== No-trade build (PoE2): ${result.mode} ===`,
    `Saved: ${result.savedPath}`,
    `Seed: ${opts.seed}`,
    `Effort: ${opts.effort}`,
    `Unique policy: ${opts.uniquePolicy}`,
    "",
    `DPS: ${nf.format(result.stats.original.dps)} -> ${nf.format(result.stats.after.dps)} (${pct(result.stats.original.dps, result.stats.after.dps)})`,
    `EHP: ${nf.format(result.stats.original.ehp)} -> ${nf.format(result.stats.after.ehp)} (${pct(result.stats.original.ehp, result.stats.after.ehp)})`,
    "",
    "Slots:",
  ];

  for (const slot of result.slots) {
    const item = slot.item;
    if (slot.unique) {
      lines.push(
        `- ${slot.slot}: Unique ${slot.unique.name} (${slot.unique.baseName}, variant ${slot.unique.variant || "default"})` +
          ` | ${nf.format(slot.before)} -> ${nf.format(slot.after)} dps` +
          (opts.detail ? ` | considered: ${slot.considered}` : ""),
      );
      continue;
    }
    if (!item) {
      lines.push(`- ${slot.slot}: empty (${slot.rejected.join("; ") || "no candidate"})`);
      continue;
    }
    const mods = item.modLines.length > 0 ? item.modLines.join("; ") : "no explicit mods";
    const runes = item.runes.length > 0 ? item.runes.map((rune) => rune.name).join(", ") : "none";
    const essence = item.essence ? `essence: ${item.essence.name}` : "no essence";
    lines.push(
      `- ${slot.slot}: ${item.rarity} ${item.baseName} | ${essence} | ${mods} | runes: ${runes}` +
        ` | ${nf.format(slot.before)} -> ${nf.format(slot.after)} dps` +
        (opts.detail ? ` | considered: ${slot.considered}, rejected: ${slot.rejected.length}` : ""),
    );
  }

  lines.push(
    "",
    `Resistances: ${resistanceLine(result.finalStats)}`,
    assembleVerdict(result.finalStats),
    resistSummary(result.finalStats),
    `Attributes: Str ${Number(result.finalStats.Str ?? 0)}, Dex ${Number(result.finalStats.Dex ?? 0)}, Int ${Number(result.finalStats.Int ?? 0)}`,
    `Life: ${nf.format(Number(result.finalStats.Life ?? 0))}`,
  );

  if (result.grow) {
    lines.push(
      `Tree: ${result.grow.nodes.length} nodes, stopped because ${result.grow.stoppedBecause}`,
    );
  }
  if (result.points) {
    lines.push(`Points: ${result.points.used}/${result.points.budget} common`);
  }

  lines.push("", "Assumptions:", ...assumptions(opts).map((line) => `- ${line}`));

  if (result.notes.length > 0) {
    lines.push("", "Notes:", ...result.notes.map((line) => `- ${line}`));
  }

  return lines.join("\n");
}

export function buildArtifact(result: RunResult, opts: ReportOptions): Record<string, unknown> {
  return {
    tool: "create_no_trade_build",
    mode: result.mode,
    savedPath: result.savedPath,
    seed: opts.seed,
    effort: opts.effort,
    uniquePolicy: opts.uniquePolicy,
    level: opts.level,
    detail: opts.detail,
    stats: result.stats,
    finalStats: result.finalStats,
    points: result.points ?? null,
    assumptions: assumptions(opts),
    slots: result.slots.map((slot) => ({
      slot: slot.slot,
      baseName: slot.item?.baseName ?? slot.unique?.baseName ?? null,
      baseType: slot.item?.baseType ?? null,
      rarity: slot.unique ? "Unique" : (slot.item?.rarity ?? null),
      unique: slot.unique ? { name: slot.unique.name, baseName: slot.unique.baseName, variant: slot.unique.variant } : null,
      essence: slot.item?.essence?.name ?? null,
      mods: slot.item?.modLines ?? [],
      runes: slot.item?.runes.map((rune) => rune.name) ?? [],
      text: slot.text ?? null,
      before: slot.before,
      after: slot.after,
      ehpBefore: slot.ehpBefore,
      ehpAfter: slot.ehpAfter,
      considered: slot.considered,
      rejected: slot.rejected,
    })),
    tree: result.grow
      ? { nodes: result.grow.nodes, steps: result.grow.steps, stoppedBecause: result.grow.stoppedBecause }
      : null,
    notes: result.notes,
  };
}
