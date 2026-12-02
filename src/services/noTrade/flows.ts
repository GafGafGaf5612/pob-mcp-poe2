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
import { GEAR_SLOTS, optimizeGear, STAT_FIELDS, type GearLua, type SlotOutcome } from "./gearOptimizer.js";
import type { CraftEffort, NoTradePolicy } from "./policy.js";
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
): string | undefined {
  const type = SLOT_TYPE[slot];
  if (!type) return undefined;
  const candidates = Object.entries(data.bases)
    .filter(([, base]) => base.type === type && !base.hidden)
    .filter(([, base]) => (base.req?.level ?? 1) <= ilvl)
    .sort(([, a], [, b]) => {
      const level = (b.req?.level ?? 1) - (a.req?.level ?? 1);
      if (level !== 0) return level;
      const defence = (base: typeof a) =>
        (base.armour?.Armour ?? 0) + (base.armour?.Evasion ?? 0) + (base.armour?.EnergyShield ?? 0);
      return defence(b) - defence(a);
    });
  void policy;
  return candidates[0]?.[0];
}

function shieldBase(data: Poe2Data, ilvl: number): string | undefined {
  return Object.entries(data.bases)
    .filter(([, base]) => base.type === "Shield" && !base.hidden)
    .filter(([, base]) => (base.req?.level ?? 1) <= ilvl)
    .sort(([, a], [, b]) => (b.req?.level ?? 1) - (a.req?.level ?? 1))[0]?.[0];
}

function skillTagsFor(skill: string): string[] {
  const gem = Object.values(GEMS05).find(
    (entry) => (entry as { name?: string }).name?.toLowerCase() === skill.toLowerCase(),
  ) as { tags?: string[] } | undefined;
  return gem?.tags ?? [];
}

export async function runNoTrade(args: RunArgs): Promise<RunResult> {
  const { lua, data, policy, level, effort, seed } = args;
  const ilvl = level;
  let slotBases: Record<string, string> = {};
  let grow: GrowResult | undefined;
  let startStats: StatPair = { dps: 0, ehp: 0 };
  const notes: string[] = [
    "Flasks, charms, jewels, Weapon 1/2 Swap and Ring 3 are outside v1",
  ];

  if (args.mode === "regear") {
    if (!args.buildName) throw new Error("regear requires build_name");
    if (!args.readBuildXml) throw new Error("regear requires a build reader");
    const xml = await args.readBuildXml(args.buildName);
    await lua.loadBuildXml(xml, args.buildName);
    startStats = pair(await lua.getStats(STAT_FIELDS));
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
    startStats = pair(await lua.getStats(STAT_FIELDS));
    grow = await growTree({
      lua,
      tree: args.tree,
      className: args.className,
      ascendancy: args.ascendancy,
      skillTags: skillTagsFor(args.primarySkill),
      log: args.log,
    });
    notes.push(
      `tree growth stopped: ${grow.stoppedBecause}; ascendancy: ${args.ascendancy ?? "none (not allocated)"}`,
    );

    slotBases["Weapon 1"] = args.weaponBase;
    const weapon = data.bases[args.weaponBase];
    if (weapon && !weapon.tags.includes("two_hand_weapon")) {
      const shield = shieldBase(data, ilvl);
      if (shield) slotBases["Weapon 2"] = shield;
    } else if (!weapon) {
      notes.push(`weapon_base ${args.weaponBase} is not in the base dump; Weapon 1 left empty`);
    }
  }

  for (const slot of GEAR_SLOTS) {
    if (slotBases[slot]) continue;
    if (slot.startsWith("Weapon")) continue;
    const base = pickBaseForSlot(data, slot, ilvl, policy);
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
    log: args.log,
  });

  const savedPath = path.join(args.buildDir, args.saveName);
  await lua.saveBuild(savedPath, true);
  const finalStats = await lua.getStats(STAT_FIELDS);
  const afterStats = pair(finalStats);

  return {
    mode: args.mode,
    savedPath,
    slots,
    grow,
    stats: { original: startStats, after: afterStats },
    finalStats,
    notes,
  };
}
