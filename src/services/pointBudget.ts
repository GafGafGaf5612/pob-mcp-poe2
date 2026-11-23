/**
 * PoE2 passive point accounting, mirroring Build.lua:1003-1047.
 *
 * PoB2 counts common and weapon-set nodes together (`PassiveSpec:CountAllocNodes`)
 * and allows `99 + questPoints + ExtraPoints` common points, where questPoints
 * is the sum of `Data/QuestRewards.lua` (24 in 0.23.1). Ascendancy and
 * secondary-ascendancy pools are separate and capped at 8 each.
 */
export interface PointBudgetInput {
  commonPointsUsed: number;
  pointsBudget: number;
  ascendancyPointsUsed: number;
  secondaryAscendancyPointsUsed?: number;
  ascendancyPointsMax?: number;
  secondaryAscendancyPointsMax?: number;
}

export interface PointBudgetResult {
  legal: boolean;
  spare: number;
  overBy: number;
  ascendancyOverBy: number;
  secondaryAscendancyOverBy: number;
  warnings: string[];
}

export function checkPointBudget(input: PointBudgetInput): PointBudgetResult {
  const ascendancyMax = input.ascendancyPointsMax ?? 8;
  const secondaryMax = input.secondaryAscendancyPointsMax ?? 8;
  const commonOver = Math.max(0, input.commonPointsUsed - input.pointsBudget);
  const ascendancyOver = Math.max(0, input.ascendancyPointsUsed - ascendancyMax);
  const secondaryOver = Math.max(0, (input.secondaryAscendancyPointsUsed ?? 0) - secondaryMax);
  const warnings: string[] = [];
  if (commonOver > 0) warnings.push(`common passive points over budget by ${commonOver}`);
  if (ascendancyOver > 0) warnings.push(`ascendancy points over budget by ${ascendancyOver}`);
  if (secondaryOver > 0) {
    warnings.push(`secondary ascendancy points over budget by ${secondaryOver}`);
  }
  return {
    legal: commonOver === 0 && ascendancyOver === 0 && secondaryOver === 0,
    spare: Math.max(0, input.pointsBudget - input.commonPointsUsed),
    overBy: commonOver,
    ascendancyOverBy: ascendancyOver,
    secondaryAscendancyOverBy: secondaryOver,
    warnings,
  };
}

/** How many more common points an optimiser may spend. */
export function remainingPoints(pointsBudget: number, commonPointsUsed: number): number {
  return Math.max(0, pointsBudget - commonPointsUsed);
}
