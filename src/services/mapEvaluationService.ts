import type { PoBLuaApiClient } from "../pobLuaBridge.js";
import type {
  AssignedGroup,
  DamageType,
  MeasuredSetStats,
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
import { evaluateEhpPhase, type EhpCell, type EhpPhaseResult } from "./ehpScenarios.js";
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
  status: "pass" | "fail" | "risk";
  detail: string;
}

export interface RiskCell {
  state: "A" | "B" | "A→B" | "B→A";
  scenario: string;
  margin: number | null;
  status: "pass" | "fail" | "risk";
}

export interface EvaluateMapResult {
  verdict: "pass" | "fail" | "risk";
  score: number;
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
    ehpMargin: number;
    rScore: number;
    weaponSwapSpeedMs: number;
  };
  stressTest: {
    breakingMultiplier: number;
    threshold: number;
    status: "pass" | "risk" | "fail";
  };
  sets: Array<{
    set: 1 | 2;
    items: string[];
    groups: AssignedGroup[];
    dpsBoss: number;
    ehpMargin: number;
  }>;
  gates: GateResult[];
  riskMatrix: RiskCell[];
  assumptions: string[];
  notModeled: string[];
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
  statuses: Array<"pass" | "risk" | "fail">,
): "pass" | "risk" | "fail" {
  if (statuses.includes("fail")) return "fail";
  if (statuses.includes("risk")) return "risk";
  return "pass";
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

  const clearMeasurement = await measureBuildWeaponSets(client, { config: clearConfig });
  const bossMeasurement = await measureBuildWeaponSets(client, { config: bossConfig });
  const mapBossMeasurement =
    bossName === "map"
      ? bossMeasurement
      : await measureBuildWeaponSets(client, { config: mapBossConfig });
  const volleyMeasurement = await measureBuildWeaponSets(client, { config: volleyConfig });

  const assigned = assignGroups({
    groups: clearMeasurement.groups,
    weaponTypes: clearMeasurement.weaponTypes,
  });
  const notModeled: string[] = [
    "base monster resistances are not decoded; PoB2 defaults and the Resistant mod are used",
    "boss-specific resistances are not decoded; PoB2 preset defaults are used",
    "bleed on the player is not modelled",
    "Buffered energy shield is treated as part of the effective life pool",
    "the sustain gate counts only regen and leech; flasks, remnants, on-kill and on-hit recovery are not counted",
  ];
  if (options.mapMods > 6) {
    notModeled.push(`mods 7+ are not modelled (map_mods=${options.mapMods})`);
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
    "base movement speed is 3.7 m/s; a movement skill adds 0.5 m/s",
    "12 packs x 8 monsters, 3 rares, 1600 path units",
    "six T3 map mods at their mid-roll: Fecund 45% life, Savage 24% damage, Resistant 40/25, Titan's 35% boss life, Burning 100% phys as fire, Buffered 45% life as ES",
    "map boss life is the median 250% LifeMultiplier; its hit is PoB2's Boss preset (1.5 x 4 / 4.4 of the base damage)",
    "boss slam is bossHit x 2.0; DoT is monsterHit x 0.1 per second for 2 s",
    "DoT carry-over uses a four-second boss window",
    "exposure/curse applies a fixed 20% resistance delta",
  ];
  if (options.mapMods < 6) {
    assumptions.push(
      `map_mods=${options.mapMods}, but the fixed six-mod profile is used (conservative)`,
    );
  }

  if (!bossGroup && clearGroup) {
    bossGroup = clearGroup;
    assumptions.push("boss = clear fallback (only one damage group)");
  }
  if (!clearGroup && bossGroup) {
    clearGroup = bossGroup;
    assumptions.push("clear = boss fallback (only one damage group)");
  }

  if (!clearGroup || !bossGroup) {
    const reason = "no valid clear or boss group";
    return failureResult(reason, policyGates, assumptions, notModeled);
  }
  if (clearGroup.role === "unknown" || bossGroup.role === "unknown") {
    return failureResult("the chosen clear or boss group is an unsupported entity/trigger skill", policyGates, assumptions, notModeled);
  }

  const clearSet = clearGroup.set ?? 1;
  const bossSet = bossGroup.set ?? 1;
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
  if (!bossStats?.available) {
    return failureResult("the chosen boss group is unavailable in its set", policyGates, assumptions, notModeled);
  }

  let crossSet = combineBossDps({
    groups: bossAssigned,
    primaryGroupIndex: bossGroup.groupIndex,
    utilityGroupIndexes,
  });
  let dpsBoss = crossSet.dps;

  if (crossSet.resistanceDelta < 0) {
    const adjusted: Record<string, unknown> = { ...bossConfig };
    if (crossSet.resistanceElement) {
      const key = `enemy${crossSet.resistanceElement}Resist`;
      adjusted[key] = Number(adjusted[key] ?? 0) + crossSet.resistanceDelta;
    } else {
      // A generic curse (no exposure gem) lowers all three elemental
      // resistances. PoB2 has no enemyPhysicalResist config var, so physical
      // and chaos are left alone in v1.
      for (const type of ["Fire", "Cold", "Lightning"] as const) {
        const key = `enemy${type}Resist`;
        adjusted[key] = Number(adjusted[key] ?? 0) + crossSet.resistanceDelta;
      }
      assumptions.push("generic curse resistance delta is applied to fire/cold/lightning only");
    }
    const adjustedMeasurement = await measureBuildWeaponSets(client, { config: adjusted });
    const adjustedGroups: AssignedGroup[] = assigned.map((group) => {
      const measured = adjustedMeasurement.groups.find((entry) => entry.groupIndex === group.groupIndex);
      return measured ? { ...group, perSet: measured.perSet } : group;
    });
    const adjustedPrimary = adjustedMeasurement.groups
      .find((entry) => entry.groupIndex === bossGroup.groupIndex)
      ?.perSet[String(bossSet) as "1" | "2"]?.combinedDps;
    crossSet = combineBossDps({
      groups: adjustedGroups,
      primaryGroupIndex: bossGroup.groupIndex,
      primaryDps: adjustedPrimary,
      utilityGroupIndexes,
    });
    dpsBoss = crossSet.dps;
    assumptions.push("only the primary boss skill is re-measured under exposure/curse; secondary DoTs are not");
  }
  const unmodelledEffects = [
    ...new Set(
      crossSet.notModeled
        .map((label) => (label && label.trim() ? label.trim() : "unlabelled utility group"))
        .filter((label) => !notModeled.includes(label)),
    ),
  ];
  if (unmodelledEffects.length > 0) {
    notModeled.push(`boss buffs/effects not modelled: ${unmodelledEffects.join(", ")}`);
  }
  if (!Number.isFinite(dpsBoss) || dpsBoss <= 0) {
    return failureResult("the boss rotation has zero DPS", policyGates, assumptions, notModeled);
  }

  const mapBossDps =
    mapBossMeasurement.groups
      .find((entry) => entry.groupIndex === bossGroup.groupIndex)
      ?.perSet[String(bossSet) as "1" | "2"]?.combinedDps ?? 0;
  if (!Number.isFinite(mapBossDps) || mapBossDps <= 0) {
    return failureResult("the chosen boss group has zero DPS against the map boss", policyGates, assumptions, notModeled);
  }

  const clearSkill: ClearSkillModel = {
    dps: clearDps,
    castTime: clearStats.speed && clearStats.speed > 0 ? 1 / clearStats.speed : 0,
    radius: clearStats.areaOfEffectRadiusMetres ?? 0,
    projectiles: clearStats.projectileCount ?? 0,
    chains: clearStats.chainMax ?? 0,
    pierce: clearStats.pierceCount ?? 0,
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
  const movementSpeedMod = clearStats.defense?.effectiveMovementSpeedMod ?? 1;
  const utilityCastSeconds = crossSet.utilityActions.reduce((sum, action) => sum + action.castTime, 0);

  let currentSet = clearSet;
  let swapsBoss = 0;
  for (const action of crossSet.utilityActions) {
    const group = assigned.find((entry) => entry.groupIndex === action.groupIndex);
    if (group?.set && group.set !== currentSet) {
      swapsBoss += 1;
      currentSet = group.set;
    }
  }
  if (bossSet !== currentSet) swapsBoss += 1;

  const time = simulateMapTime({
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
  });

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

  const ehpResults: EhpPhaseResult[] = [];
  const clearDefense = clearStats.defense;
  const bossDefense = bossStats.defense;
  if (!clearDefense || !bossDefense) {
    assumptions.push("defense was not measured for at least one phase");
  }
  const clearPhase = evaluatePhase(clearDefense, clearSet, clearHits, dots, options.ehpBuffer);
  const bossPhase = evaluatePhase(bossDefense, bossSet, bossHits, dots, options.ehpBuffer);
  const slamPhase = evaluatePhase(bossDefense, bossSet, slamHits, dots, options.ehpBuffer);
  ehpResults.push(clearPhase, bossPhase, slamPhase);

  let targetPhase: EhpPhaseResult | null = null;
  let targetSlamPhase: EhpPhaseResult | null = null;
  if (bossName !== "map") {
    targetPhase = evaluatePhase(bossDefense, bossSet, targetHits, dots, options.ehpBuffer);
    targetSlamPhase = evaluatePhase(bossDefense, bossSet, targetSlamHits, dots, options.ehpBuffer);
    ehpResults.push(targetPhase, targetSlamPhase);
  }

  const margins = ehpResults.map((result) => result.margin).filter((value) => Number.isFinite(value));
  const ehpMargin = margins.length > 0 ? Math.min(...margins) : Number.POSITIVE_INFINITY;
  const threshold = 1 + options.ehpBuffer;
  const swapMargin = Math.min(clearPhase.margin, bossPhase.margin);
  const stress = ehpResults.reduce(
    (acc, result) => {
      acc.breakingMultiplier = Math.min(acc.breakingMultiplier, result.breakingMultiplier);
      acc.statuses.push(result.stressStatus);
      return acc;
    },
    { breakingMultiplier: Number.POSITIVE_INFINITY, statuses: [] as Array<"pass" | "risk" | "fail"> },
  );
  const stressStatus = worstStress(stress.statuses);
  const stressTest = {
    breakingMultiplier: Number.isFinite(stress.breakingMultiplier) ? stress.breakingMultiplier : Number.POSITIVE_INFINITY,
    threshold,
    status: stressStatus,
  };

  const clearState: "A" | "B" = clearSet === 1 ? "A" : "B";
  const bossState: "A" | "B" = bossSet === 1 ? "A" : "B";
  const riskMatrix: RiskCell[] = [
    ...phaseCells(clearState, "clear", clearPhase),
    ...phaseCells(bossState, "boss", bossPhase),
    ...phaseCells(bossState, "boss_slam", slamPhase),
  ];
  if (targetPhase) riskMatrix.push(...phaseCells(bossState, "target", targetPhase));
  if (targetSlamPhase) {
    riskMatrix.push(...phaseCells(bossState, "target_slam", targetSlamPhase));
  }
  const swapStatus = riskStatusForMargin(swapMargin, threshold);
  riskMatrix.push({ state: "A→B", scenario: "swap", margin: swapMargin, status: swapStatus });
  riskMatrix.push({ state: "B→A", scenario: "swap", margin: swapMargin, status: swapStatus });

  const volleyStats = volleyMeasurement.groups
    .find((entry) => entry.groupIndex === bossGroup.groupIndex)
    ?.perSet[String(bossSet) as "1" | "2"];
  const volleyDefense = volleyStats?.defense;
  const volleyHits = volleyDefense?.totalNumberOfHits;
  const volleyPass = volleyHits != null && volleyHits >= 7;

  const rScore = Number.isFinite(ehpMargin) ? Math.min(ehpMargin, options.rSat) : 0;
  const dpsRef = targetBoss.hp / (bossName === "map" ? options.targetMapBossSeconds : options.targetBossSeconds);
  const tClearRefMinutes =
    options.targetClearMinutes ??
    options.targetMapMinutes -
      (bossName === "map" ? options.targetMapBossSeconds : options.targetBossSeconds) / 60;
  const score = scoreFor({
    dpsBoss,
    rScore,
    tClearMinutes: time.clearSeconds / 60,
    dpsRef,
    tClearRefMinutes,
  });

  const gates: GateResult[] = [...policyGates];
  gates.push({
    id: "ehp",
    status: Number.isFinite(ehpMargin) ? (ehpMargin >= threshold ? "pass" : "fail") : "risk",
    detail: `minimum phase margin ${format(ehpMargin)} vs ${threshold}`,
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
        ? "pass"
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
  gates.push({
    id: "sustain",
    status: sustainOk(clearStats) && sustainOk(bossStats) ? "pass" : "fail",
    detail: `clear ${sustainDetail(clearStats)}; boss ${sustainDetail(bossStats)}`,
  });
  gates.push({
    id: "volley",
    status: volleyHits == null ? "risk" : volleyPass ? "pass" : "fail",
    detail: volleyHits == null ? "no volley defense measurement" : `${format(volleyHits)} hits vs 7`,
  });

  const failures = gates.some((gate) => gate.status === "fail") ||
    ehpResults.some((result) => result.failed) ||
    !volleyPass;
  const risks = gates.some((gate) => gate.status === "risk") ||
    ehpResults.some((result) => result.risk) ||
    stressStatus === "risk";
  const verdict: "pass" | "fail" | "risk" = failures ? "fail" : risks ? "risk" : "pass";

  const terms = [
    { axis: "dps_boss", value: Math.log(rScore > 0 ? Math.max(Number.MIN_VALUE, dpsBoss / dpsRef) : Number.MIN_VALUE) },
    { axis: "ehp", value: Math.log(rScore > 0 ? Math.max(Number.MIN_VALUE, rScore) : Number.MIN_VALUE) },
    {
      axis: "t_clear",
      value: Math.log(
        Math.max(Number.MIN_VALUE, tClearRefMinutes) /
          Math.max(Number.MIN_VALUE, time.clearSeconds / 60),
      ),
    },
  ];
  const failedGate = gates.find((gate) => gate.status === "fail");
  const limitingFactor = failedGate
    ? failedGate.id
    : terms.reduce((worst, term) => (term.value < worst.value ? term : worst)).axis;

  const items = await loadItems(client);
  const sets = ([1, 2] as const).map((set) => ({
    set,
    items: items
      .filter((item) => item.slot.startsWith("Weapon"))
      .filter((item) => setOfSlot(item.slot) === set)
      .map((item) => item.name),
    groups: assigned.filter((entry) => entry.set === set),
    dpsBoss:
      bossMeasurement.groups
        .find((entry) => entry.groupIndex === bossGroup.groupIndex)
        ?.perSet[String(set) as "1" | "2"]?.combinedDps ?? 0,
    ehpMargin: set === clearSet ? clearPhase.margin : set === bossSet ? bossPhase.margin : swapMargin,
  }));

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
      ehpMargin,
      rScore,
      weaponSwapSpeedMs: swapMs,
    },
    stressTest,
    sets,
    gates,
    riskMatrix,
    assumptions,
    notModeled,
    limitingFactor,
  };
}

function incoming(physical: number, fire: number): Record<DamageType, number> {
  return { Physical: physical, Fire: fire, Cold: 0, Lightning: 0, Chaos: 0 };
}

function dotProfile(fire: number): Record<DamageType, number> {
  return { Physical: 0, Fire: fire * 0.1, Cold: 0, Lightning: 0, Chaos: fire * 0.1 };
}

function evaluatePhase(
  defense: MeasuredSetStats["defense"] | undefined,
  set: WeaponSet,
  hits: Record<DamageType, number>,
  dots: Record<DamageType, number>,
  buffer: number,
): EhpPhaseResult {
  if (!defense) {
    return evaluateEhpPhase({
      set,
      maxHit: { Physical: 0, Fire: 0, Cold: 0, Lightning: 0, Chaos: 0 },
      dotEhp: { Physical: 0, Fire: 0, Cold: 0, Lightning: 0, Chaos: 0 },
      totalNumberOfHits: 0,
      incomingHits: hits,
      incomingDotDps: dots,
      volleyHits: 7,
      buffer,
      hasShockImmunity: false,
      hasFreezeImmunity: false,
    });
  }
  return evaluateEhpPhase({
    set,
    maxHit: defense.maximumHitTaken,
    dotEhp: defense.dotEhp,
    totalNumberOfHits: defense.totalNumberOfHits,
    incomingHits: hits,
    incomingDotDps: dots,
    volleyHits: 7,
    buffer,
    hasShockImmunity: defense.shockAvoidChance >= 100,
    hasFreezeImmunity: defense.freezeAvoidChance >= 100,
  });
}

function sustainOk(stats: MeasuredSetStats): boolean {
  const manaCost = stats.manaCost ?? 0;
  const manaPool = stats.manaUnreserved ?? 0;
  const perSecond = stats.manaPerSecondCost ?? 0;
  const regen = (stats.manaRegenRecovery ?? 0) + (stats.manaLeechGainRate ?? 0);
  const lifeCost = stats.lifeCost ?? 0;
  const lifePool = stats.lifeUnreserved ?? 0;
  const lifePerSecond = stats.lifePerSecondCost ?? 0;
  const lifeRegen = (stats.defense?.lifeRegenRecovery ?? 0) + (stats.defense?.lifeLeechGainRate ?? 0);
  return (
    manaCost <= manaPool &&
    perSecond <= regen &&
    (lifeCost <= 0 || (lifeCost <= lifePool && lifePerSecond <= lifeRegen))
  );
}

function sustainDetail(stats: MeasuredSetStats): string {
  return `mana ${stats.manaCost ?? 0}/${stats.manaUnreserved ?? 0}, mana/s ${stats.manaPerSecondCost ?? 0}/${(stats.manaRegenRecovery ?? 0) + (stats.manaLeechGainRate ?? 0)}`;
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
    score: -100,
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
      ehpMargin: 0,
      rScore: 0,
      weaponSwapSpeedMs: 0,
    },
    stressTest: { breakingMultiplier: 0, threshold: 1, status: "fail" },
    sets: [],
    gates: [
      ...policyGates,
      { id: "no_combat_group", status: "fail", detail: reason },
    ],
    riskMatrix: [],
    assumptions,
    notModeled,
    limitingFactor: "no_combat_group",
  };
}
