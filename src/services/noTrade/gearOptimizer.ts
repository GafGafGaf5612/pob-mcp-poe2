/**
 * Gear optimizer for the no-trade mode.
 *
 * Equips generated items into real PoB2 slots and measures each candidate.
 * The metric is `ln(dps) + 0.5*ln(ehp)`; hard constraints (legality, attribute
 * requirements) reject a candidate before it can win. A slot with nothing
 * usable receives a white base, never the item that was there before.
 */
import { craftVariants, whiteItem, withoutRunes, type CraftedItem } from "./craftModel.js";
import { checkLegality } from "./legality.js";
import { essencesForSlot, isBaseAvailable, type CraftEffort, type NoTradePolicy } from "./policy.js";
import type { Poe2Data } from "./data.js";
import type { UniqueCandidate } from "./uniquePolicy.js";

export interface GearLua {
  addItem(text: string, slot: string): Promise<{ id: number }>;
  getStats(fields?: string[]): Promise<Record<string, number | string>>;
  /** Optional PoB2 parse oracle: a candidate with unparsed lines is rejected. */
  parseItem?(text: string): Promise<{ unparsed?: string[] }>;
}

export const GEAR_SLOTS = [
  "Belt",
  "Amulet",
  "Ring 1",
  "Ring 2",
  "Helmet",
  "Body Armour",
  "Gloves",
  "Boots",
  "Weapon 1",
  "Weapon 2",
] as const;

export type GearSlot = (typeof GEAR_SLOTS)[number];

export const STAT_FIELDS = [
  "TotalDPS",
  "CombinedDPS",
  "TotalEHP",
  "Life",
  "EnergyShield",
  "FireResist",
  "ColdResist",
  "LightningResist",
  "ChaosResist",
  "Str",
  "Dex",
  "Int",
];

export interface SlotOutcome {
  slot: string;
  item: CraftedItem | null;
  unique?: UniqueCandidate;
  text?: string;
  before: number;
  after: number;
  ehpBefore: number;
  ehpAfter: number;
  rejected: string[];
  considered: number;
}

export interface OptimizeGearArgs {
  lua: GearLua;
  data: Poe2Data;
  policy: NoTradePolicy;
  slotBases: Record<string, string>;
  ilvl: number;
  effort: CraftEffort;
  seed: number;
  uniqueCandidates?: Record<string, UniqueCandidate[]>;
  maxCandidatesPerSlot?: number;
  log?: (line: string) => void;
}

interface Candidate {
  label: string;
  text: string;
  item?: CraftedItem;
  unique?: UniqueCandidate;
}

const num = (value: number | string | undefined): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export function metric(dps: number, ehp: number): number {
  if (dps <= 0 && ehp <= 0) return 0;
  return Math.log(Math.max(1, dps)) + 0.5 * Math.log(Math.max(1, ehp));
}

const ELEMENTAL_RESISTS = ["FireResist", "ColdResist", "LightningResist"] as const;

/**
 * Metric with a hard-ish cap penalty: each point of missing elemental
 * resistance costs 0.05, so a capped item wins at comparable DPS/EHP.
 */
export function scoreStats(stats: Record<string, number | string>): number {
  const dps = num(stats.TotalDPS) || num(stats.CombinedDPS);
  const ehp = num(stats.TotalEHP);
  const missing = ELEMENTAL_RESISTS.reduce(
    (sum, key) => sum + Math.max(0, 75 - num(stats[key])),
    0,
  );
  return metric(dps, ehp) - 0.05 * missing;
}

function requirementsOf(text: string): { level: number; str: number; dex: number; int: number } {
  const match = text.match(/^Requires:\s*(.+)$/m);
  const result = { level: 0, str: 0, dex: 0, int: 0 };
  if (!match) return result;
  const level = match[1].match(/Level\s+(\d+)/);
  if (level) result.level = Number(level[1]);
  for (const [key, stat] of [
    ["Str", "str"],
    ["Dex", "dex"],
    ["Int", "int"],
  ] as const) {
    const found = match[1].match(new RegExp(`(\\d+)\\s+${key}`));
    if (found) result[stat] = Number(found[1]);
  }
  return result;
}

export function unmetRequirements(
  text: string,
  stats: Record<string, number | string>,
): string | null {
  const required = requirementsOf(text);
  const have = { str: num(stats.Str), dex: num(stats.Dex), int: num(stats.Int), level: stats.Level };
  const missing: string[] = [];
  if (required.str > have.str) missing.push(`Str ${required.str}>${have.str}`);
  if (required.dex > have.dex) missing.push(`Dex ${required.dex}>${have.dex}`);
  if (required.int > have.int) missing.push(`Int ${required.int}>${have.int}`);
  if (required.level > 0 && typeof have.level === "number" && required.level > have.level) {
    missing.push(`Level ${required.level}>${have.level}`);
  }
  return missing.length > 0 ? missing.join(", ") : null;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export async function optimizeGear(args: OptimizeGearArgs): Promise<SlotOutcome[]> {
  const { lua, data, policy, slotBases, ilvl, effort, seed, uniqueCandidates, log } = args;
  const rng = mulberry32(seed);
  const slots = GEAR_SLOTS.filter((slot) => slotBases[slot]);
  const outcomes: SlotOutcome[] = [];

  for (const slot of slots) {
    const baseName = slotBases[slot];
    const base = data.bases[baseName];
    const beforeStats = await lua.getStats(STAT_FIELDS);
    const before = num(beforeStats.TotalDPS) || num(beforeStats.CombinedDPS);
    const ehpBefore = num(beforeStats.TotalEHP);
    const rejected: string[] = [];

    if (!base) {
      rejected.push(`unknown base ${baseName}`);
      outcomes.push({ slot, item: null, before, after: before, ehpBefore, ehpAfter: ehpBefore, rejected, considered: 0 });
      continue;
    }

    if (!isBaseAvailable(baseName, base, policy)) {
      rejected.push(`base ${baseName} is excluded by the availability policy`);
      outcomes.push({ slot, item: null, before, after: before, ehpBefore, ehpAfter: ehpBefore, rejected, considered: 0 });
      continue;
    }

    const baseReq = base.req ?? {};
    const reqText =
      baseReq.level || baseReq.str || baseReq.dex || baseReq.int
        ? `Requires: ${[
            baseReq.level ? `Level ${baseReq.level}` : "",
            baseReq.str ? `${baseReq.str} Str` : "",
            baseReq.dex ? `${baseReq.dex} Dex` : "",
            baseReq.int ? `${baseReq.int} Int` : "",
          ]
            .filter(Boolean)
            .join(", ")}`
        : "";
    const baseMissing = unmetRequirements(reqText, beforeStats);
    if (baseMissing) {
      rejected.push(`base ${baseName}: ${baseMissing}`);
      outcomes.push({ slot, item: null, before, after: before, ehpBefore, ehpAfter: ehpBefore, rejected, considered: 0 });
      continue;
    }

    const candidates: Candidate[] = [];
    const essences = essencesForSlot(data, base, ilvl, effort, policy)
      .sort((a, b) => b.record.tierLevel - a.record.tierLevel)
      .slice(0, 3);
    for (const offer of essences) {
      const variants = craftVariants(
        { data, policy, slot, baseName, ilvl, effort, rng, essenceId: offer.id },
        2,
      );
      for (const item of variants) {
        candidates.push({ label: offer.record.name, text: item.text, item });
      }
    }
    for (const item of craftVariants({ data, policy, slot, baseName, ilvl, effort, rng }, 2)) {
      candidates.push({ label: "no essence", text: item.text, item });
    }
    for (const unique of (uniqueCandidates?.[slot] ?? []).slice(0, args.maxCandidatesPerSlot ?? 5)) {
      candidates.push({ label: `unique ${unique.name}`, text: unique.text, unique });
    }

    let best: {
      candidate: Candidate;
      text: string;
      item?: CraftedItem;
      score: number;
    } | null = null;
    for (const candidate of candidates) {
      let text = candidate.text;
      let item = candidate.item;
      if (item) {
        const issues = checkLegality(item, data);
        if (issues.length > 0) {
          rejected.push(`${candidate.label}: ${issues.join("; ")}`);
          continue;
        }
      }
      if (lua.parseItem) {
        try {
          const parsed = await lua.parseItem(text);
          if (parsed.unparsed && parsed.unparsed.length > 0) {
            // A rune PoB2 cannot parse must not cost the whole item: retry the
            // same rare without runes.
            if (item && item.runes.length > 0) {
              const stripped = withoutRunes(item);
              const retry = await lua.parseItem(stripped.text);
              if (retry.unparsed && retry.unparsed.length > 0) {
                rejected.push(`${candidate.label}: unparsed ${retry.unparsed.join(" | ")}`);
                continue;
              }
              item = stripped;
              text = stripped.text;
            } else {
              rejected.push(`${candidate.label}: unparsed ${parsed.unparsed.join(" | ")}`);
              continue;
            }
          }
        } catch (error) {
          rejected.push(`${candidate.label}: parse failed ${error instanceof Error ? error.message : String(error)}`);
          continue;
        }
      }
      try {
        await lua.addItem(text, slot);
        const stats = await lua.getStats(STAT_FIELDS);
        const unmet = unmetRequirements(text, stats);
        if (unmet) {
          rejected.push(`${candidate.label}: requirements ${unmet}`);
          continue;
        }
        const score = scoreStats(stats);
        if (!best || score > best.score) best = { candidate, text, item, score };
      } catch (error) {
        rejected.push(`${candidate.label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    let item: CraftedItem | null = null;
    let unique: UniqueCandidate | undefined;
    let equippedText: string | undefined;
    if (best) {
      await lua.addItem(best.text, slot);
      item = best.item ?? null;
      unique = best.candidate.unique;
      equippedText = best.text;
    } else {
      const white = whiteItem(slot, baseName, base, ilvl);
      try {
        await lua.addItem(white.text, slot);
        item = white;
        equippedText = white.text;
      } catch (error) {
        rejected.push(`white fallback: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    const afterStats = await lua.getStats(STAT_FIELDS);
    const after = num(afterStats.TotalDPS) || num(afterStats.CombinedDPS);
    const ehpAfter = num(afterStats.TotalEHP);
    log?.(`${slot}: ${unique ? unique.name : item ? item.baseName : "empty"} ${before} -> ${after} dps, ${ehpBefore} -> ${ehpAfter} ehp`);
    outcomes.push({
      slot,
      item,
      unique,
      text: equippedText,
      before,
      after,
      ehpBefore,
      ehpAfter,
      rejected,
      considered: candidates.length,
    });
  }

  return outcomes;
}
