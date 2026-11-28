import type {
  AssignedGroup,
  DamageType,
  MeasuredSetStats,
} from "../types/weaponSet.js";

export interface UtilityAction {
  groupIndex: number;
  label: string;
  effect: "curse" | "exposure" | "ground" | "proliferation";
  castTime: number;
  swap: boolean;
}

export interface CrossSetInput {
  groups: AssignedGroup[];
  primaryGroupIndex: number;
  primaryDps?: number;
  /** When set, only these groups may contribute utility effects. */
  utilityGroupIndexes?: number[];
}

export interface CrossSetResult {
  dps: number;
  dotDps: number;
  appliedEffects: string[];
  notModeled: string[];
  resistanceDelta: number;
  resistanceElement?: DamageType;
  clearCoverageMultiplier: number;
  utilityActions: UtilityAction[];
}

function selectedStats(group: AssignedGroup): MeasuredSetStats | undefined {
  if (group.set === null) return undefined;
  return group.perSet[String(group.set) as "1" | "2"];
}

function exposureElement(name: string): DamageType | undefined {
  if (/fire/i.test(name)) return "Fire";
  if (/cold/i.test(name)) return "Cold";
  if (/lightning/i.test(name)) return "Lightning";
  if (/chaos/i.test(name)) return "Chaos";
  return undefined;
}

function castTimeOf(group: AssignedGroup): number {
  const speed = selectedStats(group)?.speed ?? 0;
  return speed > 0 ? 1 / speed : 0;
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
  let resistanceDelta = 0;
  let resistanceElement: DamageType | undefined;
  let clearCoverageMultiplier = 1;

  for (const group of input.groups) {
    if (group === primary) continue;
    const stats = selectedStats(group);
    const utilityAllowed =
      input.utilityGroupIndexes == null ||
      input.utilityGroupIndexes.includes(group.groupIndex);
    const isUtilityRole = group.role === "utility" || group.role === "unknown";
    const isUtility = utilityAllowed && isUtilityRole;
    const ground = group.skillTypes.includes("CreatesGroundEffect");

    // Only DoT from a group the boss rotation actually uses may carry over:
    // an additional boss group, or a persistent ground effect selected for
    // the rotation. A clear-only group that is never cast at the boss must not
    // inflate DPS_boss.
    const carriesDot =
      group.role === "boss" || (isUtilityRole && ground && utilityAllowed);
    if (carriesDot && stats?.available && (stats.totalDotDps ?? 0) > 0) {
      const duration = stats.igniteDuration ?? 0;
      const uptime = Math.min(1, Math.max(0, duration) / 4);
      dotDps += (stats.totalDotDps ?? 0) * uptime;
    }

    if (!isUtility) continue;

    const curse = group.skillTypes.some(
      (type) => type === "AppliesCurse" || type === "Hex" || type === "IsBlasphemy",
    );
    const exposureSupport = group.supportGems.find((name) => /exposure/i.test(name));
    const proliferationSupport = group.supportGems.find((name) =>
      /proliferation|fan the flames/i.test(name),
    );

    let recognized = false;
    const swap = primary?.set !== group.set;

    if (curse) {
      recognized = true;
      if (!appliedEffects.includes("curse")) appliedEffects.push("curse");
      resistanceDelta = Math.min(resistanceDelta, -20);
      utilityActions.push({
        groupIndex: group.groupIndex,
        label: group.label,
        effect: "curse",
        castTime: castTimeOf(group),
        swap,
      });
    }
    if (exposureSupport) {
      recognized = true;
      if (!appliedEffects.includes("exposure")) appliedEffects.push("exposure");
      resistanceDelta = Math.min(resistanceDelta, -20);
      resistanceElement = exposureElement(exposureSupport) ?? resistanceElement;
      utilityActions.push({
        groupIndex: group.groupIndex,
        label: group.label,
        effect: "exposure",
        castTime: castTimeOf(group),
        swap,
      });
    }
    if (ground) {
      recognized = true;
      if (!appliedEffects.includes("ground")) appliedEffects.push("ground");
      utilityActions.push({
        groupIndex: group.groupIndex,
        label: group.label,
        effect: "ground",
        castTime: castTimeOf(group),
        swap,
      });
    }
    if (proliferationSupport) {
      recognized = true;
      if (!appliedEffects.includes("proliferation")) appliedEffects.push("proliferation");
      clearCoverageMultiplier = Math.max(clearCoverageMultiplier, 1.25);
    }

    if (!recognized) {
      notModeled.push(group.label);
    }
  }

  return {
    dps: primaryDps + dotDps,
    dotDps,
    appliedEffects,
    notModeled,
    resistanceDelta,
    resistanceElement,
    clearCoverageMultiplier,
    utilityActions,
  };
}
