import type { DamageType, WeaponSet } from "../types/weaponSet.js";

const DAMAGE_TYPES: DamageType[] = ["Physical", "Fire", "Cold", "Lightning", "Chaos"];

export type ScenarioStatus = "pass" | "fail" | "risk" | "n/a";

export interface EhpPhaseInput {
  set: WeaponSet;
  maxHit: Partial<Record<DamageType, number>>;
  dotEhp: Partial<Record<DamageType, number>>;
  totalNumberOfHits: number | null;
  incomingHits: Partial<Record<DamageType, number>>;
  incomingDotDps: Partial<Record<DamageType, number>>;
  volleyHits: number;
  buffer: number;
  hasShockImmunity: boolean;
  hasFreezeImmunity: boolean;
  /** false when the volley measurement is missing; the cell becomes risk. */
  volleyKnown: boolean;
}

export interface EhpCell {
  scenario: string;
  margin: number | null;
  status: ScenarioStatus;
}

export interface EhpPhaseResult {
  margin: number | null;
  matrix: EhpCell[];
  flags: string[];
  failed: boolean;
  risk: boolean;
  breakingMultiplier: number | null;
  stressStatus: ScenarioStatus;
}

export function evaluateEhpPhase(input: EhpPhaseInput): EhpPhaseResult {
  const threshold = 1 + input.buffer;
  const matrix: EhpCell[] = [];
  const flags: string[] = [];
  const margins: number[] = [];
  let failed = false;

  if (!input.hasShockImmunity) flags.push("shock_risk");
  if (!input.hasFreezeImmunity) flags.push("freeze_risk");

  for (const type of DAMAGE_TYPES) {
    const lower = type.toLowerCase();
    const hit = input.incomingHits[type] ?? 0;
    if (hit > 0) {
      const maxHit = input.maxHit[type];
      if (maxHit == null) {
        // Missing data is unknown, not a survival pass.
        flags.push(`missing_max_hit_${lower}`);
        matrix.push({ scenario: `hit_${lower}`, margin: null, status: "risk" });
      } else if (maxHit <= 0) {
        margins.push(0);
        failed = true;
        matrix.push({ scenario: `hit_${lower}`, margin: 0, status: "fail" });
      } else {
        const margin = maxHit / hit;
        margins.push(margin);
        matrix.push({
          scenario: `hit_${lower}`,
          margin,
          status: margin >= threshold ? "pass" : "fail",
        });
      }
    } else {
      matrix.push({ scenario: `hit_${lower}`, margin: null, status: "n/a" });
    }

    const dot = input.incomingDotDps[type] ?? 0;
    if (dot > 0) {
      const dotEhp = input.dotEhp[type];
      if (dotEhp == null) {
        flags.push(`missing_dot_ehp_${lower}`);
        matrix.push({ scenario: `dot_${lower}`, margin: null, status: "risk" });
      } else if (dotEhp <= 0) {
        margins.push(0);
        failed = true;
        matrix.push({ scenario: `dot_${lower}`, margin: 0, status: "fail" });
      } else {
        const margin = dotEhp / (dot * 2);
        margins.push(margin);
        matrix.push({
          scenario: `dot_${lower}`,
          margin,
          status: margin >= threshold ? "pass" : "fail",
        });
      }
    } else {
      matrix.push({ scenario: `dot_${lower}`, margin: null, status: "n/a" });
    }
  }

  let volleyStatus: ScenarioStatus;
  if (!input.volleyKnown || input.totalNumberOfHits == null) {
    flags.push("volley_unknown");
    matrix.push({ scenario: "volley", margin: null, status: "risk" });
    volleyStatus = "risk";
  } else if (input.volleyHits <= 0) {
    matrix.push({ scenario: "volley", margin: null, status: "n/a" });
    volleyStatus = "n/a";
  } else {
    const volleyMargin = input.totalNumberOfHits / input.volleyHits;
    volleyStatus = volleyMargin >= 1 ? "pass" : "fail";
    if (volleyStatus === "fail") failed = true;
    matrix.push({ scenario: "volley", margin: volleyMargin, status: volleyStatus });
  }

  const margin = margins.length > 0 ? Math.min(...margins) : null;
  if (margin != null && margin < threshold) failed = true;
  const breakingMultiplier = margin == null ? null : margin / threshold;
  const stressStatus: ScenarioStatus =
    breakingMultiplier == null
      ? "n/a"
      : breakingMultiplier < 1
        ? "fail"
        : breakingMultiplier < 1.3
          ? "risk"
          : "pass";
  const risk = flags.length > 0 || volleyStatus === "risk";

  return {
    margin,
    matrix,
    flags,
    failed,
    risk,
    breakingMultiplier,
    stressStatus,
  };
}
