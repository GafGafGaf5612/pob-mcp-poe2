import type { DamageType, WeaponSet } from "../types/weaponSet.js";

const DAMAGE_TYPES: DamageType[] = ["Physical", "Fire", "Cold", "Lightning", "Chaos"];

export interface EhpPhaseInput {
  set: WeaponSet;
  maxHit: Record<DamageType, number>;
  dotEhp: Record<DamageType, number>;
  totalNumberOfHits: number;
  incomingHits: Record<DamageType, number>;
  incomingDotDps: Record<DamageType, number>;
  volleyHits: number;
  buffer: number;
  hasShockImmunity: boolean;
  hasFreezeImmunity: boolean;
  /** false when the volley measurement is missing; the cell becomes risk. */
  volleyKnown?: boolean;
}

export interface EhpCell {
  scenario: string;
  margin: number | null;
  status: "pass" | "fail" | "risk";
}

export interface EhpPhaseResult {
  margin: number;
  matrix: EhpCell[];
  flags: string[];
  failed: boolean;
  risk: boolean;
  breakingMultiplier: number;
  stressStatus: "pass" | "risk" | "fail";
}

export function evaluateEhpPhase(input: EhpPhaseInput): EhpPhaseResult {
  const threshold = 1 + input.buffer;
  const matrix: EhpCell[] = [];
  const flags: string[] = [];
  const margins: number[] = [];

  if (!input.hasShockImmunity) flags.push("shock_risk");
  if (!input.hasFreezeImmunity) flags.push("freeze_risk");

  for (const type of DAMAGE_TYPES) {
    const lower = type.toLowerCase();
    const hit = input.incomingHits[type] ?? 0;
    if (hit > 0) {
      if (input.maxHit[type] > 0) {
        const margin = input.maxHit[type] / hit;
        margins.push(margin);
        matrix.push({
          scenario: `hit_${lower}`,
          margin,
          status: margin >= threshold ? "pass" : "fail",
        });
      } else {
        // Positive incoming damage with no measured max hit is unknown data,
        // not a survival pass.
        flags.push(`missing_max_hit_${lower}`);
        matrix.push({ scenario: `hit_${lower}`, margin: null, status: "risk" });
      }
    } else {
      matrix.push({ scenario: `hit_${lower}`, margin: null, status: "pass" });
    }

    const dot = input.incomingDotDps[type] ?? 0;
    if (dot > 0) {
      if (input.dotEhp[type] > 0) {
        const margin = input.dotEhp[type] / (dot * 2);
        margins.push(margin);
        matrix.push({
          scenario: `dot_${lower}`,
          margin,
          status: margin >= threshold ? "pass" : "fail",
        });
      } else {
        flags.push(`missing_dot_ehp_${lower}`);
        matrix.push({ scenario: `dot_${lower}`, margin: null, status: "risk" });
      }
    } else {
      matrix.push({ scenario: `dot_${lower}`, margin: null, status: "pass" });
    }
  }

  let volleyStatus: "pass" | "fail" | "risk";
  if (input.volleyKnown === false) {
    flags.push("volley_unknown");
    matrix.push({ scenario: "volley", margin: null, status: "risk" });
    volleyStatus = "risk";
  } else {
    const volleyMargin =
      input.volleyHits > 0
        ? input.totalNumberOfHits / input.volleyHits
        : Number.POSITIVE_INFINITY;
    volleyStatus = volleyMargin >= 1 ? "pass" : "fail";
    matrix.push({ scenario: "volley", margin: volleyMargin, status: volleyStatus });
  }

  const margin = margins.length > 0 ? Math.min(...margins) : Number.POSITIVE_INFINITY;
  const failed = margin < threshold || volleyStatus === "fail";
  const breakingMultiplier = Number.isFinite(margin) ? margin / threshold : Number.POSITIVE_INFINITY;
  const stressStatus =
    margins.length === 0
      ? "risk"
      : breakingMultiplier < 1
        ? "fail"
        : breakingMultiplier < 1.3
          ? "risk"
          : "pass";
  const risk =
    margins.length === 0 ||
    flags.length > 0 ||
    volleyStatus === "risk" ||
    !Number.isFinite(input.totalNumberOfHits) ||
    input.totalNumberOfHits <= 0;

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
