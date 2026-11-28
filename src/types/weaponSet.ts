export type WeaponSet = 1 | 2;

export type DamageType = "Physical" | "Fire" | "Cold" | "Lightning" | "Chaos";

export type GroupRole = "clear" | "boss" | "move" | "utility" | "unknown";

export interface SetDefense {
  maximumHitTaken: Partial<Record<DamageType, number>>;
  dotEhp: Partial<Record<DamageType, number>>;
  totalNumberOfHits?: number;
  effectiveMovementSpeedMod?: number;
  manaRegenRecovery?: number;
  manaLeechGainRate?: number;
  lifeRegenRecovery?: number;
  lifeLeechGainRate?: number;
  shockAvoidChance?: number;
  freezeAvoidChance?: number;
}

export interface MeasuredSetStats {
  available: boolean;
  reason?: string;
  combinedDps?: number;
  totalDps?: number;
  averageDamage?: number;
  speed?: number;
  areaOfEffectRadiusMetres?: number;
  projectileCount?: number;
  chainMax?: number;
  pierceCount?: number;
  totalDotDps?: number;
  igniteDps?: number;
  igniteDuration?: number;
  manaCost?: number;
  manaPerSecondCost?: number;
  manaUnreserved?: number;
  manaRegenRecovery?: number;
  manaLeechGainRate?: number;
  lifeCost?: number;
  lifePerSecondCost?: number;
  lifeUnreserved?: number;
  defense?: SetDefense;
}

export interface MeasuredWeaponGroup {
  groupIndex: number;
  label: string;
  slot: string | null;
  /** false when the socket group is disabled in PoB. */
  enabled?: boolean;
  weaponTypes: string[][];
  skillTypes: string[];
  supportGems: string[];
  perSet: Record<"1" | "2", MeasuredSetStats>;
}

export interface WeaponSetMeasurement {
  groups: MeasuredWeaponGroup[];
  weaponTypes: Record<"1" | "2", string[]>;
  weaponSwapSpeedMs: number;
  weaponSwapSpeedMod: number;
  activeItemSetId: number;
  restored: boolean;
}

export interface AssignedGroup extends MeasuredWeaponGroup {
  set: WeaponSet | null;
  role: GroupRole;
  reason: string;
}
