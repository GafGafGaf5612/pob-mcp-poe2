/**
 * Orchestration for the no-trade mode.
 *
 * `regear` loads an existing build and replaces every gear slot with a
 * self-crafted item; `assemble` starts a new build, adds the skill and gems,
 * grows the tree, then gears it. Neither path can call trade: no trade client
 * is accepted here.
 */
import path from "node:path";
import { GEMS05 } from "../../data/gems05.generated.js";
import type { Tree05Snapshot } from "../../data/tree05.generated.js";
import type { Poe2Data } from "./data.js";
import { GEAR_SLOTS, optimizeGear, STAT_FIELDS, unmetRequirements, type GearLua, type SlotOutcome } from "./gearOptimizer.js";
import { isBaseAvailable, type CraftEffort, type NoTradePolicy } from "./policy.js";
import { growTree, type GrowResult, type TreeLua } from "./treeGrower.js";
import type { UniqueCandidate, UniquePolicy } from "./uniquePolicy.js";

export interface FlowLua extends GearLua, TreeLua {
  loadBuildXml(xml: string, name?: string): Promise<unknown>;
  newBuild(params?: { className?: string; ascendancy?: string }): Promise<unknown>;
  setLevel(level: number): Promise<void>;
  createSocketGroup(params?: { label?: string }): Promise<{ index: number }>;
  addGem(params: {
    groupIndex: number;
    gemName: string;
    level?: number;
    quality?: number;
  }): Promise<unknown>;
  getItems(): Promise<Array<{ slot: string; baseName?: string }>>;
  saveBuild(filePath: string, overwrite?: boolean): Promise<unknown>;
}

export interface RunArgs {
  mode: "regear" | "assemble";
  buildName?: string;
  className?: string;
  ascendancy?: string;
  primarySkill?: string;
  weaponBase?: string;
  level: number;
  effort: CraftEffort;
  uniquePolicy: UniquePolicy;
  detail: boolean;
  seed: number;
  saveName: string;
  buildDir: string;
  data: Poe2Data;
  policy: NoTradePolicy;
  lua: FlowLua;
  readBuildXml?: (name: string) => Promise<string>;
  tree?: Tree05Snapshot;
  uniqueCandidates?: Record<string, UniqueCandidate[]>;
  supportsFor?: (skill: string) => string[];
  growBudget?: number;
  maxCandidatesPerSlot?: number;
  log?: (line: string) => void;
}

export interface StatPair {
  dps: number;
  ehp: number;
}

export interface RunResult {
  mode: RunArgs["mode"];
  savedPath: string;
  slots: SlotOutcome[];
  grow?: GrowResult;
  stats: { original: StatPair; after: StatPair };
  finalStats: Record<string, number | string>;
  points?: { used: number; budget: number };
  notes: string[];
}

const num = (value: number | string | undefined): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const pair = (stats: Record<string, number | string>): StatPair => ({
  dps: num(stats.TotalDPS) || num(stats.CombinedDPS),
  ehp: num(stats.TotalEHP),
});

const SLOT_TYPE: Record<string, string> = {
  Helmet: "Helmet",
  "Body Armour": "Body Armour",
  Gloves: "Gloves",
  Boots: "Boots",
  Belt: "Belt",
  Amulet: "Amulet",
  "Ring 1": "Ring",
  "Ring 2": "Ring",
};

/** Best self-obtainable base for a slot: highest requirement level <= ilvl. */
export function pickBaseForSlot(
  data: Poe2Data,
  slot: string,
  ilvl: number,
  policy: NoTradePolicy,
  stats: Record<string, number | string> = {},
): string | undefined {
  const type = SLOT_TYPE[slot];
  if (!type) return undefined;
  const num = (value: unknown): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : Number.POSITIVE_INFINITY;
  };
  const maxStr = num(stats.Str);
  const maxDex = num(stats.Dex);
  const maxInt = num(stats.Int);
  const candidates = Object.entries(data.bases)
    .filter(([name, base]) => base.type === type && isBaseAvailable(name, base, policy))
    .filter(([, base]) => (base.req?.level ?? 1) <= ilvl)
    .filter(
      ([, base]) =>
        (base.req?.str ?? 0) <= maxStr &&
        (base.req?.dex ?? 0) <= maxDex &&
        (base.req?.int ?? 0) <= maxInt,
    )
    .sort(([, a], [, b]) => {
      const level = (b.req?.level ?? 1) - (a.req?.level ?? 1);
      if (level !== 0) return level;
      const defence = (base: typeof a) =>
        (base.armour?.Armour ?? 0) + (base.armour?.Evasion ?? 0) + (base.armour?.EnergyShield ?? 0);
      return defence(b) - defence(a);
    });
  return candidates[0]?.[0];
}

function shieldBase(
  data: Poe2Data,
  ilvl: number,
  stats: Record<string, number | string> = {},
): string | undefined {
  const max = (value: unknown) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : Number.POSITIVE_INFINITY;
  };
  return Object.entries(data.bases)
    .filter(([, base]) => base.type === "Shield" && !base.hidden)
    .filter(([, base]) => (base.req?.level ?? 1) <= ilvl)
    .filter(
      ([, base]) =>
        (base.req?.str ?? 0) <= max(stats.Str) &&
        (base.req?.dex ?? 0) <= max(stats.Dex) &&
        (base.req?.int ?? 0) <= max(stats.Int),
    )
    .sort(([, a], [, b]) => (b.req?.level ?? 1) - (a.req?.level ?? 1))[0]?.[0];
}

function skillTagsFor(skill: string): string[] {
  const gem = Object.values(GEMS05).find(
    (entry) => (entry as { name?: string }).name?.toLowerCase() === skill.toLowerCase(),
  ) as { tags?: string[] } | undefined;
  return gem?.tags ?? [];
}

function gemRequirements(skill: string): { str: number; dex: number; int: number } {
  const gem = Object.values(GEMS05).find(
    (entry) => (entry as { name?: string }).name?.toLowerCase() === skill.toLowerCase(),
  ) as { reqStr?: number; reqDex?: number; reqInt?: number } | undefined;
  return { str: gem?.reqStr ?? 0, dex: gem?.reqDex ?? 0, int: gem?.reqInt ?? 0 };
}

export async function runNoTrade(args: RunArgs): Promise<RunResult> {
  const { lua, data, policy, level, effort, seed } = args;
  let ilvl = level;
  let slotBases: Record<string, string> = {};
  let grow: GrowResult | undefined;
  let startStats: StatPair = { dps: 0, ehp: 0 };
  let baseline: Record<string, number | string> = {};
  const notes: string[] = [
    "Flasks, charms, jewels, Weapon 1/2 Swap and Ring 3 are outside v1",
  ];

  if (args.mode === "regear") {
    if (!args.buildName) throw new Error("regear requires build_name");
    if (!args.readBuildXml) throw new Error("regear requires a build reader");
    const xml = await args.readBuildXml(args.buildName);
    await lua.loadBuildXml(xml, args.buildName);
    const levelMatch = xml.match(/<Build\b[^>]*\blevel="(\d+)"/i);
    if (levelMatch) ilvl = Number(levelMatch[1]);
    baseline = await lua.getStats(STAT_FIELDS);
    baseline.Level = ilvl;
    startStats = pair(baseline);
    const equipped = await lua.getItems();
    for (const slot of GEAR_SLOTS) {
      const baseName = equipped.find((item) => item.slot === slot)?.baseName;
      if (baseName && data.bases[baseName]) slotBases[slot] = baseName;
    }
  } else {
    if (!args.className) throw new Error("assemble requires class_name");
    if (!args.primarySkill) throw new Error("assemble requires primary_skill");
    if (!args.weaponBase) throw new Error("assemble requires weapon_base");
    await lua.newBuild({ className: args.className, ascendancy: args.ascendancy });
    await lua.setLevel(level);
    const group = await lua.createSocketGroup({ label: "Main" });
    await lua.addGem({ groupIndex: group.index, gemName: args.primarySkill, level: 20 });
    for (const support of (args.supportsFor?.(args.primarySkill) ?? []).slice(0, 4)) {
      await lua.addGem({ groupIndex: group.index, gemName: support, level: 20 });
    }
    const gemReq = gemRequirements(args.primarySkill);
    const weaponReq = data.bases[args.weaponBase]?.req ?? {};
    baseline = await lua.getStats(STAT_FIELDS);
    baseline.Level = level;
    startStats = pair(baseline);
    grow = await growTree({
      lua,
      tree: args.tree,
      className: args.className,
      ascendancy: args.ascendancy,
      skillTags: skillTagsFor(args.primarySkill),
      budget: args.growBudget,
      requiredAttributes: {
        str: Math.max(gemReq.str, weaponReq.str ?? 0),
        dex: Math.max(gemReq.dex, weaponReq.dex ?? 0),
        int: Math.max(gemReq.int, weaponReq.int ?? 0),
      },
      log: args.log,
    });
    notes.push(
      `tree growth stopped: ${grow.stoppedBecause}; ascendancy: ${args.ascendancy ?? "none (not allocated)"}`,
    );
    baseline = await lua.getStats(STAT_FIELDS);
    baseline.Level = level;

    const weapon = data.bases[args.weaponBase];
    if (!weapon) {
      const suggestion = Object.entries(data.bases)
        .filter(([, base]) => base.tags?.includes("weapon") && (base.req?.level ?? 1) <= ilvl)
        .slice(0, 3)
        .map(([name]) => name)
        .join(", ");
      throw new Error(
        `weapon_base ${args.weaponBase} is not a base name in the dump; use a base name, e.g. ${suggestion || "Composite Bow"}`,
      );
    }
    slotBases["Weapon 1"] = args.weaponBase;
    {
      const req = weapon.req ?? {};
      const reqText =
        req.level || req.str || req.dex || req.int
          ? `Requires: ${[
              req.level ? `Level ${req.level}` : "",
              req.str ? `${req.str} Str` : "",
              req.dex ? `${req.dex} Dex` : "",
              req.int ? `${req.int} Int` : "",
            ]
              .filter(Boolean)
              .join(", ")}`
          : "";
      const unmet = unmetRequirements(reqText, baseline);
      if (unmet) throw new Error(`weapon_base ${args.weaponBase} is not wearable: ${unmet}`);
    }
    if (weapon && !weapon.tags.includes("two_hand_weapon")) {
      const shield = shieldBase(data, ilvl, baseline);
      if (shield) slotBases["Weapon 2"] = shield;
    }
  }

  for (const slot of GEAR_SLOTS) {
    if (slotBases[slot]) continue;
    if (slot.startsWith("Weapon")) continue;
    const base = pickBaseForSlot(data, slot, ilvl, policy, baseline);
    if (base) slotBases[slot] = base;
  }

  const slots = await optimizeGear({
    lua,
    data,
    policy,
    slotBases,
    ilvl,
    effort,
    seed,
    uniqueCandidates: args.uniqueCandidates,
    maxCandidatesPerSlot: args.maxCandidatesPerSlot,
    log: args.log,
  });

  const attempted = new Set(slots.map((slot) => slot.slot));
  for (const slot of GEAR_SLOTS) {
    if (attempted.has(slot)) continue;
    slots.push({
      slot,
      item: null,
      before: startStats.dps,
      after: startStats.dps,
      ehpBefore: startStats.ehp,
      ehpAfter: startStats.ehp,
      rejected: ["no base resolved for this slot"],
      considered: 0,
    });
  }

  const savedPath = path.join(args.buildDir, args.saveName);
  await lua.saveBuild(savedPath, true);
  const finalStats = await lua.getStats(STAT_FIELDS);
  const afterStats = pair(finalStats);
  const treeState = await lua.getTree();
  const points = {
    used: treeState.commonPointsUsed ?? 0,
    budget: treeState.pointsBudget ?? 0,
  };
  if (startStats.dps === 0 && afterStats.dps === 0) {
    notes.push(
      "DPS is not measurable in this build (main skill disabled or unselected); gear was chosen on EHP and resist caps only",
    );
  }

  return {
    mode: args.mode,
    savedPath,
    slots,
    grow,
    stats: { original: startStats, after: afterStats },
    finalStats,
    points,
    notes,
  };
}
