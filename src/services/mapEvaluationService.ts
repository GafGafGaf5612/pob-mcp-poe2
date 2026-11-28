import type { PoBLuaApiClient } from "../pobLuaBridge.js";
import type {
  AssignedGroup,
  DamageType,
  MeasuredSetStats,
  SetDefense,
  WeaponSet,
  WeaponSetMeasurement,
} from "../types/weaponSet.js";
import { assignGroups, measureBuildWeaponSets } from "./weaponSetService.js";
import {
  getMapProfile,
  getTargetBoss,
  MAP_MOD_PROFILE,
  type MapProfile,
  type TargetBoss,
} from "./poe2MapData.js";
import { simulateMapTime, type ClearSkillModel } from "./mapModel.js";
import { evaluateEhpPhase, type EhpCell, type EhpPhaseResult, type ScenarioStatus } from "./ehpScenarios.js";
import { combineBossDps } from "./crossSetEffects.js";

export interface EvaluateMapOptions {
  buildName?: string;
  mapTier: number;
  mapMods: number;
  boss: string;
  bossResistances?: { fire: number; cold: number; lightning: number; chaos: number };
  targetMapMinutes: number;
  targetClearMinutes?: number;
  maxMapMinutes: number;
  targetBossSeconds: number;
  targetMapBossSeconds: number;
  ehpBuffer: number;
  rSat: number;
  policy:
    | "auto"
    | {
        clearGroup?: number;
        bossGroup?: number;
        moveGroup?: number;
        utilityGroups?: number[];
      };
}

export interface GateResult {
  id: string;
  status: ScenarioStatus;
  detail: string;
}

export interface RiskCell {
  state: "A" | "B" | "A→B" | "B→A";
  scenario: string;
  margin: number | null;
  status: ScenarioStatus;
  flags: string[];
}

export interface AxisShares {
  dps: number;
  ehp: number;
  tClear: number;
}

export interface EvaluateMapResult {
  verdict: "pass" | "fail" | "risk";
  score: number | null;
  metrics: {
    tMapMinutes: number;
    tClearMinutes: number;
    tMoveSeconds: number;
    tPacksSeconds: number;
    tRaresSeconds: number;
    tBossSeconds: number;
    tSwapsSeconds: number;
    tUtilitySeconds: number;
    dpsBoss: number;
    mapBossDps: number;
    dpsRef: number;
    tClearRefMinutes: number;
    ehpMargin: number | null;
    rScore: number | null;
    axisShares: AxisShares | null;
    weaponSwapSpeedMs: number;
  };
  stressTest: {
    breakingMultiplier: number | null;
    threshold: number;
    status: ScenarioStatus;
  };
  sets: Array<{
    set: 1 | 2;
    items: string[];
    groups: AssignedGroup[];
    dpsBoss: number;
    ehpMargin: number | null;
  }>;
  gates: GateResult[];
  riskMatrix: RiskCell[];
  riskFlags: string[];
  appliedEffects: string[];
  assumptions: string[];
  notModeled: string[];
  sanityWarnings: string[];
  limitingFactor: string;
}

export function scoreFor(metrics: {
  dpsBoss: number;
  rScore: number;
  tClearMinutes: number;
  dpsRef: number;
  tClearRefMinutes: number;
}): number {
  const safe = (value: number): number =>
    Number.isFinite(value) && value > 0 ? value : Number.MIN_VALUE;
  const raw =
    (1 / 3) * Math.log(safe(metrics.dpsBoss) / safe(metrics.dpsRef)) +
    (1 / 3) * Math.log(safe(metrics.rScore)) +
    (1 / 3) * Math.log(safe(metrics.tClearRefMinutes) / safe(metrics.tClearMinutes));
  return Math.max(-100, Math.min(100, raw));
}

const round = (value: number): number => Math.round(value * 100) / 100;

// Every measurement starts from the same enemy/scenario baseline. Without
// this, a build's saved enemy-damage/condition config leaks into all four
// measurements and two builds are not comparable.
const CONFIG_BASELINE: Record<string, unknown> = {
  enemyIsBoss: "None",
  enemyLevel: 79,
  enemyDamageType: "Average",
  enemyPhysicalDamage: 0,
  enemyFireDamage: 0,
  enemyColdDamage: 0,
  enemyLightningDamage: 0,
  enemyChaosDamage: 0,
  enemyFireResist: 0,
  enemyColdResist: 0,
  enemyLightningResist: 0,
  enemyChaosResist: 0,
};

function mapTargetBoss(profile: MapProfile): TargetBoss {
  return {
    name: "map",
    level: profile.level,
    hp: profile.bossLife * profile.bossLifeMultiplier,
    damage: profile.bossHit * profile.monsterDamageMultiplier,
    fireResist: 30 + profile.monsterElementalResist,
    coldResist: 30 + profile.monsterElementalResist,
    lightningResist: 30 + profile.monsterElementalResist,
    chaosResist: 0 + profile.monsterChaosResist,
    resistanceSource: "pob2-default",
  };
}

function riskStatusForMargin(margin: number, threshold: number): "pass" | "fail" {
  return margin >= threshold ? "pass" : "fail";
}

function worstStress(
  statuses: ScenarioStatus[],
): ScenarioStatus {
  if (statuses.includes("fail")) return "fail";
  if (statuses.includes("risk")) return "risk";
  if (statuses.includes("pass")) return "pass";
  return "n/a";
}

function phaseCells(
  state: "A" | "B",
  phase: string,
  result: EhpPhaseResult,
): RiskCell[] {
  return result.matrix.map((cell: EhpCell) => ({
    state,
    scenario: `${phase}:${cell.scenario}`,
    margin: cell.margin,
    status: cell.status,
    flags: result.flags,
  }));
}

export async function evaluateMap(
  client: PoBLuaApiClient,
  options: EvaluateMapOptions,
): Promise<EvaluateMapResult> {
  const profile = getMapProfile({ tier: options.mapTier, mods: MAP_MOD_PROFILE });
  const bossName = options.boss || "The Arbiter of Ash";
  const targetBoss =
    bossName === "map"
      ? mapTargetBoss(profile)
      : getTargetBoss(bossName, options.bossResistances);

  const clearConfig: Record<string, unknown> = {
    enemyIsBoss: "None",
    enemyLevel: profile.level,
    enemyFireResist: profile.monsterElementalResist,
    enemyColdResist: profile.monsterElementalResist,
    enemyLightningResist: profile.monsterElementalResist,
    enemyChaosResist: profile.monsterChaosResist,
  };
  const mapBossConfig: Record<string, unknown> = {
    ...clearConfig,
    enemyIsBoss: "Boss",
    enemyFireResist: 30 + profile.monsterElementalResist,
    enemyColdResist: 30 + profile.monsterElementalResist,
    enemyLightningResist: 30 + profile.monsterElementalResist,
    enemyChaosResist: 0 + profile.monsterChaosResist,
  };
  const bossConfig: Record<string, unknown> =
    bossName === "map"
      ? mapBossConfig
      : {
          enemyIsBoss: "Pinnacle",
          enemyLevel: Math.max(82, targetBoss.level),
          enemyFireResist: targetBoss.fireResist,
          enemyColdResist: targetBoss.coldResist,
          enemyLightningResist: targetBoss.lightningResist,
          enemyChaosResist: targetBoss.chaosResist,
        };
  const volleyConfig: Record<string, unknown> = {
    ...clearConfig,
    enemyPhysicalDamage: round(profile.monsterHit * profile.monsterDamageMultiplier),
    enemyFireDamage: 0,
    enemyColdDamage: 0,
    enemyLightningDamage: 0,
    enemyChaosDamage: 0,
  };

  const clearMeasurement = await measureBuildWeaponSets(client, {
    baseline: CONFIG_BASELINE,
    config: clearConfig,
  });
  const bossMeasurement = await measureBuildWeaponSets(client, {
    baseline: CONFIG_BASELINE,
    config: bossConfig,
  });
  const mapBossMeasurement =
    bossName === "map"
      ? bossMeasurement
      : await measureBuildWeaponSets(client, {
          baseline: CONFIG_BASELINE,
          config: mapBossConfig,
        });
  const volleyMeasurement = await measureBuildWeaponSets(client, {
    baseline: CONFIG_BASELINE,
    config: volleyConfig,
  });

  const assigned = assignGroups({
    groups: clearMeasurement.groups,
    weaponTypes: clearMeasurement.weaponTypes,
  });
  const notModeled: string[] = [
    "base monster resistances are not decoded; PoB2 defaults and the Resistant mod are used",
    "bleed on the player is not modelled",
    "Buffered energy shield is treated as part of the effective life pool",
    "the sustain gate counts only regen and leech; flasks, remnants, on-kill and on-hit recovery are not counted",
    "resistance caps, attribute requirements, socket/link counts and a death simulation are not checked by evaluate_map v1",
    "DoT carry-over uses IgniteDuration only; poison and bleed durations are not measured",
  ];
  if (options.mapMods > 6) {
    notModeled.push(`mods 7+ are not modelled (map_mods=${options.mapMods})`);
  }
  if (targetBoss.resistanceSource === "pob2-default") {
    notModeled.push("boss-specific resistances are not decoded; PoB2 preset defaults are used");
  }
  for (const group of assigned) {
    if (group.role === "unknown") notModeled.push(group.label);
  }

  const policy = options.policy;
  const dpsIn = (group: AssignedGroup, measurement: WeaponSetMeasurement): number => {
    const measured = measurement.groups.find((entry) => entry.groupIndex === group.groupIndex);
    const set = group.set ?? 1;
    return measured?.perSet[String(set) as "1" | "2"]?.combinedDps ?? 0;
  };
  const bestByDps = (
    groups: AssignedGroup[],
    measurement: WeaponSetMeasurement,
  ): AssignedGroup | undefined =>
    groups.reduce<AssignedGroup | undefined>(
      (best, group) =>
        !best || dpsIn(group, measurement) > dpsIn(best, measurement) ? group : best,
      undefined,
    );

  const clearCandidate =
    bestByDps(assigned.filter((group) => group.role === "clear"), clearMeasurement) ??
    bestByDps(assigned.filter((group) => group.role === "boss"), clearMeasurement);
  const bossCandidate = bestByDps(
    assigned.filter((group) => group.role === "boss"),
    bossMeasurement,
  );
  let clearGroup = clearCandidate;
  let bossGroup = bossCandidate;
  let moveGroup = assigned.find((group) => group.role === "move");
  let utilityGroupIndexes: number[] | undefined;
  const policyGates: GateResult[] = [];

  if (policy !== "auto") {
    const pick = (index: number | undefined, label: string) => {
      if (index == null) return undefined;
      const group = assigned.find((entry) => entry.groupIndex === index);
      if (!group) {
        policyGates.push({
          id: "policy",
          status: "fail",
          detail: `${label} group ${index} is not present`,
        });
      }
      return group;
    };
    clearGroup = pick(policy.clearGroup, "clear") ?? clearGroup;
    bossGroup = pick(policy.bossGroup, "boss") ?? bossGroup;
    moveGroup = pick(policy.moveGroup, "move") ?? moveGroup;
    if (policy.utilityGroups) {
      utilityGroupIndexes = [];
      for (const index of policy.utilityGroups) {
        const group = assigned.find((entry) => entry.groupIndex === index);
        if (!group) {
          policyGates.push({
            id: "policy",
            status: "fail",
            detail: `utility group ${index} is not present`,
          });
          continue;
        }
        utilityGroupIndexes.push(index);
      }
    }
  }

  const assumptions: string[] = [
    "T_map is a model estimate, not a measured map time; compare variants, not absolute minutes",
    "each measurement starts from a fixed enemy/scenario baseline; build-owned buffs and charges stay as saved",
    "base movement speed is 3.7 m/s; a movement skill adds 0.5 m/s",
    "12 packs x 8 monsters, 3 rares, 1600 path units",
    "rare HP uses 2.5x the map monster life; pack, rare and boss phases carry 0.3 s, 0.5 s and 3 s overheads",
    "six T3 map mods at their mid-roll: Fecund 45% life, Savage 24% damage, Resistant 40/25, Titan's 35% boss life, Burning 100% phys as fire, Buffered 45% life as ES",
    "map boss life is the median 250% LifeMultiplier; its hit is PoB2's Boss preset (1.5 x 4 / 4.4 of the base damage)",
    "boss slam is bossHit x 2.0; DoT is monsterHit x 0.1 per second for 2 s",
    "DoT carry-over uses a four-second boss window",
    "the map starts in the clear set, so no initial clear-phase swap is charged",
    "Titan's 70% increased area of effect is not modelled",
    "there is no death simulation; the EHP gates are the survival proxy",
    "auto clear group = highest clear-config DPS; use policy.clear_group to evaluate another clear skill",
    "pinnacle DPS is measured at enemy level 82 while DPS_ref uses the encounter HP (conservative)",
    "the target-boss hit is a normal-monster hit from the encounter table, treated as physical, not a boss skill",
    "the volley gate uses the clear-config enemy damage for both sets",
  ];
  if (options.mapMods < 6) {
    assumptions.push(
      `map_mods=${options.mapMods}, but the fixed six-mod profile is used (conservative)`,
    );
  }

  if (!bossGroup && clearGroup) {
    bossGroup = clearGroup;
    assumptions.push("boss = clear fallback (no boss-role group)");
  }
  if (!clearGroup && bossGroup) {
    clearGroup = bossGroup;
    assumptions.push("clear = boss fallback (no clear-role group)");
  }

  if (!clearGroup || !bossGroup) {
    const reason = "no valid clear or boss group";
    return failureResult(reason, policyGates, assumptions, notModeled);
  }
  if (clearGroup.role === "unknown" || bossGroup.role === "unknown") {
    return failureResult("the chosen clear or boss group is an unsupported entity/trigger skill", policyGates, assumptions, notModeled);
  }

  const clearSet = clearGroup.set;
  const bossSet = bossGroup.set;
  if (clearSet == null || bossSet == null) {
    return failureResult(
      "the chosen clear or boss group has no resolved weapon set",
      policyGates,
      assumptions,
      notModeled,
    );
  }
  const clearStats = clearGroup.perSet[String(clearSet) as "1" | "2"];
  if (!clearStats?.available || (clearStats.combinedDps ?? 0) <= 0) {
    return failureResult("the chosen clear group has zero DPS in its set", policyGates, assumptions, notModeled);
  }

  const clearDps = clearStats.combinedDps ?? 0;
  const bossAssigned: AssignedGroup[] = assigned.map((group) => {
    const measured = bossMeasurement.groups.find((entry) => entry.groupIndex === group.groupIndex);
    return measured ? { ...group, perSet: measured.perSet } : group;
  });
  const bossStats = bossMeasurement.groups
    .find((entry) => entry.groupIndex === bossGroup.groupIndex)
    ?.perSet[String(bossSet) as "1" | "2"];
  if (!bossStats?.available || (bossStats.combinedDps ?? 0) <= 0) {
    return failureResult(
      "the chosen boss group is unavailable or has zero DPS in its set",
      policyGates,
      assumptions,
      notModeled,
    );
  }

  const crossSet = combineBossDps({
    groups: bossAssigned,
    primaryGroupIndex: bossGroup.groupIndex,
    utilityGroupIndexes,
    clearGroupIndex: clearGroup.groupIndex,
  });
  const dpsBoss = crossSet.dps;
  if (crossSet.appliedEffects.includes("curse")) {
    assumptions.push(
      "an enabled persistent curse is already included in PoB's measured DPS; no extra resistance delta is added",
    );
  }
  const unmodelledEffects = [
    ...new Set(
      crossSet.notModeled
        .map((label) => (label && label.trim() ? label.trim() : "unlabelled utility group"))
        .filter((label) => !notModeled.includes(label)),
    ),
  ];
  if (unmodelledEffects.length > 0) {
    notModeled.push(`cross-set/rotation effects not modelled: ${unmodelledEffects.join(", ")}`);
  }
  if (!Number.isFinite(dpsBoss) || dpsBoss <= 0) {
    return failureResult("the boss rotation has zero DPS", policyGates, assumptions, notModeled);
  }

  const mapBossAssigned: AssignedGroup[] = assigned.map((group) => {
    const measured = mapBossMeasurement.groups.find(
      (entry) => entry.groupIndex === group.groupIndex,
    );
    return measured ? { ...group, perSet: measured.perSet } : group;
  });
  const mapBossCross = combineBossDps({
    groups: mapBossAssigned,
    primaryGroupIndex: bossGroup.groupIndex,
    utilityGroupIndexes,
    clearGroupIndex: clearGroup.groupIndex,
  });
  const mapBossDps = mapBossCross.dps;
  if (!Number.isFinite(mapBossDps) || mapBossDps <= 0) {
    return failureResult("the chosen boss group has zero DPS against the map boss", policyGates, assumptions, notModeled);
  }
  const mapBossUnmodelled = [
    ...new Set(
      mapBossCross.notModeled
        .map((label) => (label && label.trim() ? label.trim() : "unlabelled utility group"))
        .filter((label) => !notModeled.includes(label) && !unmodelledEffects.includes(label)),
    ),
  ];
  if (mapBossUnmodelled.length > 0) {
    notModeled.push(`map-boss rotation effects not modelled: ${mapBossUnmodelled.join(", ")}`);
  }
  if (
    mapBossCross.appliedEffects.includes("curse") &&
    !crossSet.appliedEffects.includes("curse")
  ) {
    assumptions.push(
      "the map-boss rotation includes an enabled persistent curse; no extra resistance delta is added",
    );
  }
  for (const effect of mapBossCross.appliedEffects) {
    if (effect === "curse") continue;
    if (!crossSet.appliedEffects.includes(effect)) {
      assumptions.push(`map-boss rotation adds ${effect} from another group`);
    }
  }
  if (
    crossSet.clearCoverageMultiplier > 1 ||
    mapBossCross.clearCoverageMultiplier > 1
  ) {
    assumptions.push("proliferation coverage multiplier = 1.25 (model assumption)");
  }
  if (
    crossSet.utilityActions.length > 0 ||
    mapBossCross.utilityActions.length > 0
  ) {
    notModeled.push(
      "pre-pack utility casts are not modelled; utility time is charged only before the boss",
    );
  }

  const clearSkill: ClearSkillModel = {
    dps: clearDps,
    castTime: clearStats.speed && clearStats.speed > 0 ? 1 / clearStats.speed : 0,
    radius: clearStats.areaOfEffectRadiusMetres ?? 0,
    projectiles: clearStats.projectileCount ?? 0,
    chains: clearStats.chainMax ?? 0,
    pierce: clearStats.pierceCount ?? 0,
    coverageMultiplier: crossSet.clearCoverageMultiplier,
  };
  const swapMs =
    clearMeasurement.weaponSwapSpeedMs > 0
      ? clearMeasurement.weaponSwapSpeedMs
      : 250 / (clearMeasurement.weaponSwapSpeedMod > 0 ? clearMeasurement.weaponSwapSpeedMod : 1);
  assumptions.push(
    clearMeasurement.weaponSwapSpeedMs > 0
      ? `Weapon swap cost = ${format(swapMs)} ms from PoB2 WeaponSwapSpeed`
      : `Weapon swap cost = 250 ms fallback / WeaponSwapSpeedMod ${clearMeasurement.weaponSwapSpeedMod || 1} = ${format(swapMs)} ms (PoB2 base_weapon_swap_duration_ms is 0)`,
  );
  const rawMovementSpeedMod = clearStats.defense?.effectiveMovementSpeedMod ?? 0;
  const movementSpeedMod = rawMovementSpeedMod > 0 ? rawMovementSpeedMod : 1;
  if (!(rawMovementSpeedMod > 0)) {
    notModeled.push("EffectiveMovementSpeedMod is missing or zero; movement uses 1.0");
  }
  const utilityCastSeconds = mapBossCross.utilityActions.reduce(
    (sum, action) => sum + action.castTime,
    0,
  );

  let currentSet = clearSet;
  let swapsBoss = 0;
  for (const action of mapBossCross.utilityActions) {
    const group = mapBossAssigned.find((entry) => entry.groupIndex === action.groupIndex);
    if (group?.set && group.set !== currentSet) {
      swapsBoss += 1;
      currentSet = group.set;
    }
  }
  if (bossSet !== currentSet) swapsBoss += 1;

  const mapTimeInput = {
    profile,
    movementSpeedMod,
    hasMovementSkill: moveGroup !== undefined,
    movementSkillBonusMps: 0.5,
    clear: clearSkill,
    bossDps: mapBossDps,
    swapsClear: 0,
    swapsBoss,
    swapMs,
    utilityCastSeconds,
  };
  const time = simulateMapTime(mapTimeInput);

  const burning = MAP_MOD_PROFILE.burningPhysAsFirePct > 0;
  const damageMult = profile.monsterDamageMultiplier;
  const clearHits = incoming(profile.monsterHit * damageMult, burning ? profile.monsterHit * damageMult : 0);
  const bossHits = incoming(profile.bossHit * damageMult, burning ? profile.bossHit * damageMult : 0);
  const slamHits = incoming(
    profile.bossHit * damageMult * 2,
    burning ? profile.bossHit * damageMult * 2 : 0,
  );
  const targetHits = incoming(targetBoss.damage, 0);
  const targetSlamHits = incoming(targetBoss.damage * 2, 0);
  const dots = dotProfile(profile.monsterHit * damageMult);

  const defenseOf = (group: AssignedGroup, set: WeaponSet): SetDefense | undefined =>
    group.perSet[String(set) as "1" | "2"]?.defense;
  const volleyDefenseOf = (groupIndex: number, set: WeaponSet): SetDefense | undefined =>
    volleyMeasurement.groups
      .find((entry) => entry.groupIndex === groupIndex)
      ?.perSet[String(set) as "1" | "2"]?.defense;

  const clearAvailable1 = clearGroup.perSet["1"].available;
  const clearAvailable2 = clearGroup.perSet["2"].available;
  const bossMeasured = bossMeasurement.groups.find(
    (entry) => entry.groupIndex === bossGroup.groupIndex,
  );
  const bossAvailable1 = bossMeasured?.perSet["1"].available ?? false;
  const bossAvailable2 = bossMeasured?.perSet["2"].available ?? false;
  const clearDefense1 = clearAvailable1 ? defenseOf(clearGroup, 1) : undefined;
  const clearDefense2 = clearAvailable2 ? defenseOf(clearGroup, 2) : undefined;
  const bossDefense1 = bossAvailable1 ? bossMeasured?.perSet["1"].defense : undefined;
  const bossDefense2 = bossAvailable2 ? bossMeasured?.perSet["2"].defense : undefined;
  if (!(clearSet === 1 ? clearDefense1 : clearDefense2) || !(bossSet === 1 ? bossDefense1 : bossDefense2)) {
    assumptions.push("defense was not measured for the active clear/boss set");
  }

  const clearVolley1 = volleyDefenseOf(clearGroup.groupIndex, 1);
  const clearVolley2 = volleyDefenseOf(clearGroup.groupIndex, 2);
  const bossVolley1 = volleyDefenseOf(bossGroup.groupIndex, 1);
  const bossVolley2 = volleyDefenseOf(bossGroup.groupIndex, 2);

  const clearPhase1 = clearAvailable1
    ? evaluatePhase(clearDefense1, clearVolley1, 1, clearHits, dots, options.ehpBuffer)
    : null;
  const clearPhase2 = clearAvailable2
    ? evaluatePhase(clearDefense2, clearVolley2, 2, clearHits, dots, options.ehpBuffer)
    : null;
  const bossPhase1 = bossAvailable1
    ? evaluatePhase(bossDefense1, bossVolley1, 1, bossHits, dots, options.ehpBuffer)
    : null;
  const bossPhase2 = bossAvailable2
    ? evaluatePhase(bossDefense2, bossVolley2, 2, bossHits, dots, options.ehpBuffer)
    : null;
  const slamPhase1 = bossAvailable1
    ? evaluatePhase(bossDefense1, bossVolley1, 1, slamHits, dots, options.ehpBuffer)
    : null;
  const slamPhase2 = bossAvailable2
    ? evaluatePhase(bossDefense2, bossVolley2, 2, slamHits, dots, options.ehpBuffer)
    : null;

  const clearPhase =
    (clearSet === 1 ? clearPhase1 : clearPhase2) ?? clearPhase1 ?? clearPhase2;
  const bossPhase = (bossSet === 1 ? bossPhase1 : bossPhase2) ?? bossPhase1 ?? bossPhase2;
  const slamPhase = (bossSet === 1 ? slamPhase1 : slamPhase2) ?? slamPhase1 ?? slamPhase2;
  if (!clearPhase || !bossPhase || !slamPhase) {
    return failureResult(
      "the chosen clear or boss phase has no measured defense",
      policyGates,
      assumptions,
      notModeled,
    );
  }

  const targetPhase1 =
    bossName === "map" || !bossAvailable1
      ? null
      : evaluatePhase(bossDefense1, bossVolley1, 1, targetHits, dots, options.ehpBuffer);
  const targetPhase2 =
    bossName === "map" || !bossAvailable2
      ? null
      : evaluatePhase(bossDefense2, bossVolley2, 2, targetHits, dots, options.ehpBuffer);
  const targetSlamPhase1 =
    bossName === "map" || !bossAvailable1
      ? null
      : evaluatePhase(bossDefense1, bossVolley1, 1, targetSlamHits, dots, options.ehpBuffer);
  const targetSlamPhase2 =
    bossName === "map" || !bossAvailable2
      ? null
      : evaluatePhase(bossDefense2, bossVolley2, 2, targetSlamHits, dots, options.ehpBuffer);
  const targetPhase =
    (bossSet === 1 ? targetPhase1 : targetPhase2) ?? targetPhase1 ?? targetPhase2;
  const targetSlamPhase =
    (bossSet === 1 ? targetSlamPhase1 : targetSlamPhase2) ??
    targetSlamPhase1 ??
    targetSlamPhase2;

  const gateResults: EhpPhaseResult[] = [clearPhase, bossPhase, slamPhase];
  if (targetPhase) gateResults.push(targetPhase);
  if (targetSlamPhase) gateResults.push(targetSlamPhase);

  const allResults: EhpPhaseResult[] = [
    clearPhase1,
    clearPhase2,
    bossPhase1,
    bossPhase2,
    slamPhase1,
    slamPhase2,
    targetPhase1,
    targetPhase2,
    targetSlamPhase1,
    targetSlamPhase2,
  ].filter((result): result is EhpPhaseResult => result !== null);

  const margins = gateResults
    .map((result) => result.margin)
    .filter((value): value is number => value != null && Number.isFinite(value));
  const ehpMargin = margins.length > 0 ? Math.min(...margins) : null;
  const threshold = 1 + options.ehpBuffer;
  const swapMargins = [
    clearPhase1?.margin,
    clearPhase2?.margin,
    bossPhase1?.margin,
    bossPhase2?.margin,
  ].filter((value): value is number => value != null && Number.isFinite(value));
  const swapMargin = swapMargins.length > 0 ? Math.min(...swapMargins) : Number.POSITIVE_INFINITY;
  const stress = gateResults.reduce(
    (acc, result) => {
      if (result.breakingMultiplier != null) {
        acc.breakingMultiplier =
          acc.breakingMultiplier == null
            ? result.breakingMultiplier
            : Math.min(acc.breakingMultiplier, result.breakingMultiplier);
      }
      acc.statuses.push(result.stressStatus);
      return acc;
    },
    {
      breakingMultiplier: null as number | null,
      statuses: [] as ScenarioStatus[],
    },
  );
  const stressStatus = worstStress(stress.statuses);
  const stressTest = {
    breakingMultiplier: stress.breakingMultiplier,
    threshold,
    status: stressStatus,
  };

  const riskFlags = [...new Set(allResults.flatMap((result) => result.flags))];
  const riskMatrix: RiskCell[] = [
    ...(clearPhase1 ? phaseCells("A", "clear", clearPhase1) : []),
    ...(clearPhase2 ? phaseCells("B", "clear", clearPhase2) : []),
    ...(bossPhase1 ? phaseCells("A", "boss", bossPhase1) : []),
    ...(bossPhase2 ? phaseCells("B", "boss", bossPhase2) : []),
    ...(slamPhase1 ? phaseCells("A", "boss_slam", slamPhase1) : []),
    ...(slamPhase2 ? phaseCells("B", "boss_slam", slamPhase2) : []),
  ];
  if (targetPhase1) riskMatrix.push(...phaseCells("A", "target", targetPhase1));
  if (targetPhase2) riskMatrix.push(...phaseCells("B", "target", targetPhase2));
  if (targetSlamPhase1) riskMatrix.push(...phaseCells("A", "target_slam", targetSlamPhase1));
  if (targetSlamPhase2) riskMatrix.push(...phaseCells("B", "target_slam", targetSlamPhase2));
  const swapStatus = riskStatusForMargin(swapMargin, threshold);
  riskMatrix.push({
    state: "A→B",
    scenario: "swap",
    margin: Number.isFinite(swapMargin) ? swapMargin : null,
    status: swapStatus,
    flags: riskFlags,
  });
  riskMatrix.push({
    state: "B→A",
    scenario: "swap",
    margin: Number.isFinite(swapMargin) ? swapMargin : null,
    status: swapStatus,
    flags: riskFlags,
  });

  const volleyClear = volleyDefenseOf(clearGroup.groupIndex, clearSet)?.totalNumberOfHits;
  const volleyBoss = volleyDefenseOf(bossGroup.groupIndex, bossSet)?.totalNumberOfHits;
  const clearVolleyKnown = volleyClear != null && volleyClear > 0;
  const bossVolleyKnown = volleyBoss != null && volleyBoss > 0;
  const volleyStatus: "pass" | "fail" | "risk" =
    !clearVolleyKnown || !bossVolleyKnown
      ? "risk"
      : volleyClear >= 7 && volleyBoss >= 7
        ? "pass"
        : "fail";


  const rScore = ehpMargin == null ? null : Math.min(ehpMargin, options.rSat);
  const dpsRef = targetBoss.hp / (bossName === "map" ? options.targetMapBossSeconds : options.targetBossSeconds);
  const tClearRefMinutes =
    options.targetClearMinutes ??
    options.targetMapMinutes -
      (bossName === "map" ? options.targetMapBossSeconds : options.targetBossSeconds) / 60;
  const rawScore =
    rScore == null
      ? null
      : scoreFor({
          dpsBoss,
          rScore,
          tClearMinutes: time.clearSeconds / 60,
          dpsRef,
          tClearRefMinutes,
        });

  const gates: GateResult[] = [...policyGates];
  gates.push({
    id: "ehp",
    status: ehpMargin == null ? "risk" : ehpMargin >= threshold ? "pass" : "fail",
    detail: `minimum phase margin ${ehpMargin == null ? "n/a" : format(ehpMargin)} vs ${threshold}`,
  });
  gates.push({
    id: "boss_kill",
    status: time.bossSeconds <= options.targetMapBossSeconds ? "pass" : "fail",
    detail: `map boss kill ${format(time.bossSeconds)} s vs ${options.targetMapBossSeconds} s`,
  });
  gates.push({
    id: "pinnacle_kill",
    status:
      bossName === "map"
        ? "n/a"
        : targetBoss.hp / dpsBoss <= options.targetBossSeconds
          ? "pass"
          : "fail",
    detail:
      bossName === "map"
        ? "boss=map, no separate pinnacle gate"
        : `pinnacle kill ${format(targetBoss.hp / dpsBoss)} s vs ${options.targetBossSeconds} s`,
  });
  gates.push({
    id: "map_time",
    status: time.totalMinutes <= options.maxMapMinutes ? "pass" : "fail",
    detail: `map time ${format(time.totalMinutes)} min vs ${options.maxMapMinutes} min`,
  });
  const clearSustain = sustainStatus(clearStats);
  const bossSustain = sustainStatus(bossStats);
  gates.push({
    id: "sustain",
    status:
      clearSustain === "fail" || bossSustain === "fail"
        ? "fail"
        : clearSustain === "risk" || bossSustain === "risk"
          ? "risk"
          : "pass",
    detail: `clear ${sustainDetail(clearStats)}; boss ${sustainDetail(bossStats)}`,
  });
  gates.push({
    id: "volley",
    status: volleyStatus,
    detail: `clear ${clearVolleyKnown ? format(volleyClear) : "?"} / boss ${bossVolleyKnown ? format(volleyBoss) : "?"} hits vs 7`,
  });

  const failures =
    gates.some((gate) => gate.status === "fail") ||
    gateResults.some((result) => result.failed) ||
    volleyStatus === "fail";
  const risks =
    gates.some((gate) => gate.status === "risk") ||
    gateResults.some((result) => result.risk) ||
    stressStatus === "risk" ||
    riskFlags.length > 0 ||
    volleyStatus === "risk";
  const verdict: "pass" | "fail" | "risk" = failures ? "fail" : risks ? "risk" : "pass";
  const score = failures || rawScore == null ? null : rawScore;

  const terms =
    rScore == null
      ? []
      : [
          { axis: "dps_boss", value: safeLog(dpsBoss / dpsRef) },
          { axis: "ehp", value: safeLog(rScore) },
          { axis: "t_clear", value: safeLog(tClearRefMinutes / (time.clearSeconds / 60)) },
        ];
  const axisShares =
    terms.length === 0
      ? null
      : (() => {
          const total = terms.reduce((sum, term) => sum + Math.max(0, term.value), 0);
          if (total <= 0) return null;
          return {
            dps: Math.max(0, terms[0].value) / total,
            ehp: Math.max(0, terms[1].value) / total,
            tClear: Math.max(0, terms[2].value) / total,
          };
        })();
  const failedGate = gates.find((gate) => gate.status === "fail");
  const limitingFactor = failedGate
    ? failedGate.id
    : terms.length === 0
      ? "insufficient_data"
      : terms.reduce((worst, term) => (term.value < worst.value ? term : worst)).axis;

  const sanityWarnings: string[] = [];
  const referenceKill = targetBoss.hp / dpsBoss;
  if (referenceKill < 1) {
    sanityWarnings.push(
      `pinnacle reference kill is ${referenceKill.toFixed(2)} s; verify the reference HP`,
    );
  }
  if (time.clearSeconds > 0 && time.moveSeconds / time.clearSeconds > 0.6) {
    sanityWarnings.push("movement is more than 60% of T_clear");
  }
  if (profile.packCount > 0 && clearSkill.castTime > 0) {
    const packSeconds = time.packsSeconds / profile.packCount;
    if (packSeconds <= clearSkill.castTime + 0.3 + 1e-6) {
      sanityWarnings.push("pack clear time is limited by the cast-time floor, not DPS");
    }
  }
  if (time.clearSeconds > 0 && clearSkill.dps > 0) {
    const faster = simulateMapTime({
      ...mapTimeInput,
      clear: { ...clearSkill, dps: clearSkill.dps * 1.5 },
    });
    if (faster.clearSeconds / time.clearSeconds >= 0.98) {
      sanityWarnings.push("T_clear changes by less than 2% when clear DPS is raised by 50%");
    }
  }
  if (axisShares != null) {
    const maxShare = Math.max(axisShares.dps, axisShares.ehp, axisShares.tClear);
    if (maxShare > 0.8) {
      sanityWarnings.push(
        `one score axis carries ${(maxShare * 100).toFixed(1)}% of the result`,
      );
    }
  }

  const items = await loadItems(client);
  const setMargin = (state: "A" | "B"): number | null => {
    const values = riskMatrix
      .filter(
        (cell) =>
          cell.state === state &&
          !cell.scenario.endsWith(":volley") &&
          cell.margin != null,
      )
      .map((cell) => cell.margin as number);
    return values.length > 0 ? Math.min(...values) : null;
  };
  const sets = ([1, 2] as const).map((set) => {
    const setGroups = assigned.filter((entry) => entry.set === set);
    const setDps = setGroups.map(
      (group) =>
        bossMeasurement.groups
          .find((entry) => entry.groupIndex === group.groupIndex)
          ?.perSet[String(set) as "1" | "2"]?.combinedDps ?? 0,
    );
    return {
      set,
      items: items
        .filter((item) => item.slot.startsWith("Weapon"))
        .filter((item) => setOfSlot(item.slot) === set)
        .map((item) => item.name),
      groups: setGroups,
      dpsBoss: setDps.length > 0 ? Math.max(...setDps) : 0,
      ehpMargin: setMargin(set === 1 ? "A" : "B"),
    };
  });

  return {
    verdict,
    score,
    metrics: {
      tMapMinutes: time.totalMinutes,
      tClearMinutes: time.clearSeconds / 60,
      tMoveSeconds: time.moveSeconds,
      tPacksSeconds: time.packsSeconds,
      tRaresSeconds: time.raresSeconds,
      tBossSeconds: time.bossSeconds + time.swapsBossSeconds + time.utilitySeconds,
      tSwapsSeconds: time.swapsSeconds,
      tUtilitySeconds: time.utilitySeconds,
      dpsBoss,
      mapBossDps,
      dpsRef,
      tClearRefMinutes,
      ehpMargin,
      rScore,
      axisShares,
      weaponSwapSpeedMs: swapMs,
    },
    stressTest,
    sets,
    gates,
    riskMatrix,
    riskFlags,
    appliedEffects: [...new Set([...crossSet.appliedEffects, ...mapBossCross.appliedEffects])],
    assumptions,
    notModeled,
    sanityWarnings,
    limitingFactor,
  };
}

function incoming(physical: number, fire: number): Record<DamageType, number> {
  return { Physical: physical, Fire: fire, Cold: 0, Lightning: 0, Chaos: 0 };
}

function dotProfile(fire: number): Record<DamageType, number> {
  return { Physical: 0, Fire: fire * 0.1, Cold: 0, Lightning: 0, Chaos: fire * 0.1 };
}

function safeLog(ratio: number): number {
  return Math.log(Number.isFinite(ratio) && ratio > 0 ? ratio : Number.MIN_VALUE);
}

function evaluatePhase(
  defense: SetDefense | undefined,
  volleyDefense: SetDefense | undefined,
  set: WeaponSet,
  hits: Record<DamageType, number>,
  dots: Record<DamageType, number>,
  buffer: number,
): EhpPhaseResult {
  const totalHits = volleyDefense?.totalNumberOfHits;
  return evaluateEhpPhase({
    set,
    maxHit: defense?.maximumHitTaken ?? {},
    dotEhp: defense?.dotEhp ?? {},
    totalNumberOfHits: totalHits ?? null,
    incomingHits: hits,
    incomingDotDps: dots,
    volleyHits: 7,
    buffer,
    hasShockImmunity: (defense?.shockAvoidChance ?? 0) >= 100,
    hasFreezeImmunity: (defense?.freezeAvoidChance ?? 0) >= 100,
    volleyKnown: totalHits != null,
  });
}

function sustainStatus(stats: MeasuredSetStats): ScenarioStatus {
  const mana = [
    stats.manaCost,
    stats.manaUnreserved,
    stats.manaPerSecondCost,
    stats.manaRegenRecovery,
    stats.manaLeechGainRate,
  ];
  if (mana.some((value) => value == null)) return "risk";
  if (
    (stats.manaCost as number) > (stats.manaUnreserved as number) ||
    (stats.manaPerSecondCost as number) >
      (stats.manaRegenRecovery as number) + (stats.manaLeechGainRate as number)
  ) {
    return "fail";
  }

  if ((stats.lifeCost ?? 0) > 0) {
    const life = [
      stats.lifeCost,
      stats.lifeUnreserved,
      stats.lifePerSecondCost,
      stats.defense?.lifeRegenRecovery,
      stats.defense?.lifeLeechGainRate,
    ];
    if (life.some((value) => value == null)) return "risk";
    if (
      (stats.lifeCost as number) > (stats.lifeUnreserved as number) ||
      (stats.lifePerSecondCost as number) >
        (stats.defense?.lifeRegenRecovery as number) +
          (stats.defense?.lifeLeechGainRate as number)
    ) {
      return "fail";
    }
  }
  return "pass";
}

function sustainDetail(stats: MeasuredSetStats): string {
  const regen =
    stats.manaRegenRecovery == null || stats.manaLeechGainRate == null
      ? "?"
      : `${stats.manaRegenRecovery + stats.manaLeechGainRate}`;
  return `mana ${stats.manaCost ?? "?"}/${stats.manaUnreserved ?? "?"}, mana/s ${stats.manaPerSecondCost ?? "?"}/${regen}`;
}

function format(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : "∞";
}

function setOfSlot(slot: string): 1 | 2 {
  return slot.endsWith("Swap") ? 2 : 1;
}

async function loadItems(
  client: PoBLuaApiClient,
): Promise<Array<{ slot: string; name: string }>> {
  if (typeof client.getItems !== "function") return [];
  const items = await client.getItems();
  return (items as Array<{ slot?: string; name?: string }>)
    .filter((item): item is { slot: string; name: string } => Boolean(item.slot && item.name))
    .map((item) => ({ slot: item.slot, name: item.name }));
}

function failureResult(
  reason: string,
  policyGates: GateResult[],
  assumptions: string[],
  notModeled: string[],
): EvaluateMapResult {
  return {
    verdict: "fail",
    score: null,
    metrics: {
      tMapMinutes: 0,
      tClearMinutes: 0,
      tMoveSeconds: 0,
      tPacksSeconds: 0,
      tRaresSeconds: 0,
      tBossSeconds: 0,
      tSwapsSeconds: 0,
      tUtilitySeconds: 0,
      dpsBoss: 0,
      mapBossDps: 0,
      dpsRef: 0,
      tClearRefMinutes: 0,
      ehpMargin: null,
      rScore: null,
      axisShares: null,
      weaponSwapSpeedMs: 0,
    },
    stressTest: { breakingMultiplier: null, threshold: 1, status: "fail" },
    sets: [],
    gates: [
      ...policyGates,
      { id: "no_combat_group", status: "fail", detail: reason },
    ],
    riskMatrix: [],
    riskFlags: [],
    appliedEffects: [],
    assumptions,
    notModeled,
    sanityWarnings: [],
    limitingFactor: "no_combat_group",
  };
}
