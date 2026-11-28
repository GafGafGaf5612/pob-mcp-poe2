import type {
  AssignedGroup,
  DamageType,
  MeasuredSetStats,
} from "../types/weaponSet.js";

export interface UtilityAction {
  groupIndex: number;
  label: string;
  effect: "curse" | "exposure" | "ground" | "proliferation" | "dot";
  castTime: number;
  swap: boolean;
}

export interface CrossSetInput {
  groups: AssignedGroup[];
  primaryGroupIndex: number;
  primaryDps?: number;
  /** When set, only these groups may contribute utility effects. */
  utilityGroupIndexes?: number[];
  /** The group used for the clear phase; proliferation is read from it. */
  clearGroupIndex?: number;
}

export interface CrossSetResult {
  dps: number;
  dotDps: number;
  appliedEffects: string[];
  notModeled: string[];
  /**
   * Kept at 0 in v1: PoB2 already applies enabled persistent curses to the
   * measured DPS, so adding a flat resistance delta would double count.
   */
  resistanceDelta: number;
  resistanceElement?: DamageType;
  clearCoverageMultiplier: number;
  utilityActions: UtilityAction[];
}

function selectedStats(group: AssignedGroup): MeasuredSetStats | undefined {
  if (group.set === null) return undefined;
  return group.perSet[String(group.set) as "1" | "2"];
}

function castTimeOf(group: AssignedGroup): number {
  const speed = selectedStats(group)?.speed ?? 0;
  return speed > 0 ? 1 / speed : 0;
}

function labelOf(group: AssignedGroup): string {
  return group.label || `group ${group.groupIndex}`;
}

const PROLIFERATION = /proliferation|fan the flames/i;

function hasProliferation(group: AssignedGroup | undefined): boolean {
  return group?.supportGems.some((name) => PROLIFERATION.test(name)) ?? false;
}

function isPersistentCurse(group: AssignedGroup): boolean {
  const types = new Set(group.skillTypes);
  return types.has("IsBlasphemy") || (types.has("Persistent") && types.has("Aura"));
}

export function combineBossDps(input: CrossSetInput): CrossSetResult {
  const primary =
    input.groups.find((group) => group.groupIndex === input.primaryGroupIndex) ??
    input.groups[0];
  const primaryStats = primary ? selectedStats(primary) : undefined;
  const primaryDps = input.primaryDps ?? primaryStats?.combinedDps ?? 0;

  let dotDps = 0;
  const appliedEffects: string[] = [];
  const notModeled: string[] = [];
  const utilityActions: UtilityAction[] = [];
  let clearCoverageMultiplier = 1;

  const clearGroup =
    input.clearGroupIndex == null
      ? primary
      : input.groups.find((group) => group.groupIndex === input.clearGroupIndex);
  if (hasProliferation(clearGroup)) {
    appliedEffects.push("proliferation");
    clearCoverageMultiplier = 1.25;
  }

  const primarySet = primary?.set;
  const isActiveInPrimarySet = (group: AssignedGroup): boolean =>
    primarySet != null &&
    group.enabled !== false &&
    group.perSet[String(primarySet) as "1" | "2"]?.available === true;

  for (const group of input.groups) {
    if (group === primary) continue;
    const stats = selectedStats(group);
    const utilityAllowed =
      input.utilityGroupIndexes == null ||
      input.utilityGroupIndexes.includes(group.groupIndex);
    const isUtilityRole = group.role === "utility" || group.role === "unknown";
    const isUtility = utilityAllowed && isUtilityRole;
    const isEnabled = group.enabled !== false;
    const active = isActiveInPrimarySet(group);
    const ground = group.skillTypes.includes("CreatesGroundEffect");
    const label = labelOf(group);
    const swap = primary?.set !== group.set;
    if (!isEnabled) {
      notModeled.push(`group is disabled: ${label}`);
      continue;
    }

    const dotVisible = Boolean(stats?.available) && (stats?.totalDotDps ?? 0) > 0;
    const dotUptime = Math.min(1, Math.max(0, stats?.igniteDuration ?? 0) / 4);
    const carriesDot =
      (group.role === "boss" && isEnabled) ||
      (ground && utilityAllowed && active && isEnabled);
    if (carriesDot && dotVisible && dotUptime > 0) {
      dotDps += (stats?.totalDotDps ?? 0) * dotUptime;
      // A DoT from another group is an actual cast before the boss: charge
      // its cast time and a swap if it lives in the other weapon set.
      utilityActions.push({
        groupIndex: group.groupIndex,
        label,
        effect: "dot",
        castTime: castTimeOf(group),
        swap,
      });
      if (ground && !appliedEffects.includes("ground")) appliedEffects.push("ground");
    } else if (carriesDot && dotVisible && dotUptime <= 0) {
      notModeled.push(`DoT without a known duration: ${label}`);
    }

    const curse = group.skillTypes.some(
      (type) => type === "AppliesCurse" || type === "Hex" || type === "IsBlasphemy",
    );
    const exposureSupport = group.supportGems.find((name) => /exposure/i.test(name));
    const proliferationSupport = group.supportGems.some((name) => PROLIFERATION.test(name));

    const noteCurse = (): boolean => {
      if (!curse) return false;
      if (!utilityAllowed) {
        notModeled.push(`curse excluded by policy: ${label}`);
      } else if (!isEnabled) {
        notModeled.push(`curse group is disabled: ${label}`);
      } else if (isPersistentCurse(group) && active) {
        // The enabled Blasphemy/aura is already part of PoB's measured DPS
        // (verified on sticky-oil: 747,377.83 with the group, 434,708.58 with
        // it disabled). Do not add a second resistance delta.
        if (!appliedEffects.includes("curse")) appliedEffects.push("curse");
      } else if (isPersistentCurse(group)) {
        notModeled.push(`curse in an inactive set: ${label}`);
      } else {
        notModeled.push(`manual curse not modelled: ${label}`);
      }
      return true;
    };

    const noteGround = (): boolean => {
      if (!ground) return false;
      if (!isEnabled) {
        notModeled.push(`ground effect group is disabled: ${label}`);
      } else if (!active) {
        notModeled.push(`ground effect in an inactive set: ${label}`);
      } else if (!utilityAllowed) {
        notModeled.push(`ground effect excluded by policy: ${label}`);
      } else if (dotVisible && dotUptime > 0) {
        if (!appliedEffects.includes("ground")) appliedEffects.push("ground");
      } else if (dotVisible) {
        notModeled.push(`DoT without a known duration: ${label}`);
      } else {
        notModeled.push(`ground effect not modelled: ${label}`);
      }
      return true;
    };

    if (!isUtility) {
      const hasCurse = noteCurse();
      const hasGround = noteGround();
      if (exposureSupport) {
        notModeled.push(`exposure not applied separately: ${label}`);
      }
      if (proliferationSupport) {
        notModeled.push(`proliferation on a non-clear group: ${label}`);
      }
      if (!hasCurse && !hasGround && !exposureSupport && !proliferationSupport && dotVisible) {
        notModeled.push(`DoT not in the boss rotation: ${label}`);
      }
      continue;
    }

    let recognized = false;
    if (noteCurse()) recognized = true;
    if (exposureSupport) {
      recognized = true;
      // PoB2 has no parsed exposure magnitude here, and the measured DPS may
      // already include an applied exposure. Do not invent a delta.
      notModeled.push(`exposure not applied separately: ${label}`);
    }
    if (noteGround()) recognized = true;
    if (proliferationSupport) {
      recognized = true;
      if (group.groupIndex === clearGroup?.groupIndex) {
        appliedEffects.push("proliferation");
        clearCoverageMultiplier = 1.25;
      } else {
        notModeled.push(`proliferation on a non-clear group: ${label}`);
      }
    }

    if (!recognized) {
      notModeled.push(label);
    }
  }

  return {
    dps: primaryDps + dotDps,
    dotDps,
    appliedEffects: [...new Set(appliedEffects)],
    notModeled: [...new Set(notModeled)],
    resistanceDelta: 0,
    clearCoverageMultiplier,
    utilityActions,
  };
}
