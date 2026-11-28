import type { MapProfile } from "./poe2MapData.js";

export interface ClearSkillModel {
  dps: number;
  castTime: number;
  radius: number;
  projectiles: number;
  chains: number;
  pierce: number;
  /** Proliferation or another effect that spreads the clear hit. */
  coverageMultiplier?: number;
}

export interface MapTimeInput {
  profile: MapProfile;
  movementSpeedMod: number;
  hasMovementSkill: boolean;
  movementSkillBonusMps: number;
  clear: ClearSkillModel;
  bossDps: number;
  swapsClear: number;
  swapsBoss: number;
  swapMs: number;
  utilityCastSeconds: number;
}

export interface MapTimeBreakdown {
  moveSeconds: number;
  packsSeconds: number;
  raresSeconds: number;
  bossSeconds: number;
  swapsClearSeconds: number;
  swapsBossSeconds: number;
  swapsSeconds: number;
  utilitySeconds: number;
  clearSeconds: number;
  totalSeconds: number;
  totalMinutes: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function packCoverage(clear: ClearSkillModel, packSize: number): number {
  if (packSize <= 0) return 0;
  const area = Math.min(1, (Math.max(0, clear.radius) / 4) ** 2);
  const projectiles = Math.min(1, Math.max(0, clear.projectiles) / packSize);
  const chains = Math.min(1, (Math.max(0, clear.chains) + Math.max(0, clear.pierce)) / packSize);
  const covered = packSize * (1 - (1 - area) * (1 - projectiles) * (1 - chains));
  return clamp(covered * Math.max(1, clear.coverageMultiplier ?? 1), 1, packSize);
}

function timeToKill(hp: number, dps: number): number {
  if (dps <= 0) return Number.POSITIVE_INFINITY;
  return hp / dps;
}

export function simulateMapTime(input: MapTimeInput): MapTimeBreakdown {
  const { profile, clear } = input;
  const coverage = packCoverage(clear, profile.packSize);
  const packHp = profile.monsterLife * profile.monsterLifeMultiplier * profile.packSize;
  const packSeconds =
    Math.max(clear.castTime, timeToKill(packHp, clear.dps * coverage)) + 0.3;

  const rareHp = profile.monsterLife * profile.bossLifeMultiplier * 2.5;
  const rareSeconds = Math.max(clear.castTime, timeToKill(rareHp, clear.dps)) + 0.5;

  const moveSeconds =
    profile.pathLengthUnits /
    ((profile.baseMoveSpeedMps + (input.hasMovementSkill ? input.movementSkillBonusMps : 0)) *
      input.movementSpeedMod);

  const swapsClearSeconds = (input.swapsClear * input.swapMs) / 1000;
  const swapsBossSeconds = (input.swapsBoss * input.swapMs) / 1000;
  const swapsSeconds = swapsClearSeconds + swapsBossSeconds;

  const bossSeconds =
    timeToKill(profile.bossLife * profile.bossLifeMultiplier, input.bossDps) + 3;
  const clearSeconds =
    moveSeconds +
    packSeconds * profile.packCount +
    rareSeconds * profile.rareCount +
    swapsClearSeconds;
  const totalSeconds =
    clearSeconds + bossSeconds + swapsBossSeconds + input.utilityCastSeconds;

  return {
    moveSeconds,
    packsSeconds: packSeconds * profile.packCount,
    raresSeconds: rareSeconds * profile.rareCount,
    bossSeconds,
    swapsClearSeconds,
    swapsBossSeconds,
    swapsSeconds,
    utilitySeconds: input.utilityCastSeconds,
    clearSeconds,
    totalSeconds,
    totalMinutes: totalSeconds / 60,
  };
}
