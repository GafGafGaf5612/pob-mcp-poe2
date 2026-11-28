import type { PoBLuaApiClient } from "../pobLuaBridge.js";
import type {
  AssignedGroup,
  GroupRole,
  MeasuredSetStats,
  MeasuredWeaponGroup,
  WeaponSet,
  WeaponSetMeasurement,
} from "../types/weaponSet.js";

const MOVE_TYPES = new Set(["Movement", "Travel", "Blink"]);
const UTILITY_TYPES = new Set([
  "Aura",
  "Herald",
  "Banner",
  "Guard",
  "Warcry",
  "AppliesCurse",
  "Hex",
  "Mark",
]);
const ENTITY_TYPES = new Set([
  "Minion",
  "SummonsTotem",
  "Brand",
  "RemoteMined",
  "Trapped",
  "Triggered",
  "InbuiltTrigger",
]);
const AREA_TYPES = ["Area", "Projectile", "Chains", "Nova"];
const TRIGGER_SUPPORT = /^Cast on /i;

function bestStats(group: MeasuredWeaponGroup): MeasuredSetStats | undefined {
  const candidates = [group.perSet["1"], group.perSet["2"]].filter(
    (stats) => stats?.available,
  );
  if (candidates.length === 0) return undefined;
  return candidates.reduce((best, stats) =>
    (stats.combinedDps ?? 0) > (best.combinedDps ?? 0) ? stats : best,
  );
}

function bestDps(group: MeasuredWeaponGroup): number {
  return bestStats(group)?.combinedDps ?? 0;
}

function hasType(group: MeasuredWeaponGroup, types: Set<string> | string[]): boolean {
  return group.skillTypes.some((type) => (types instanceof Set ? types.has(type) : types.includes(type)));
}

export function detectGroupRole(group: MeasuredWeaponGroup): GroupRole {
  if (hasType(group, MOVE_TYPES)) return "move";
  if (group.supportGems.some((name) => TRIGGER_SUPPORT.test(name))) return "unknown";

  const dps = bestDps(group);
  if (dps <= 0 && hasType(group, UTILITY_TYPES)) return "utility";
  if (hasType(group, ENTITY_TYPES)) return "unknown";

  if (dps > 0) {
    return hasType(group, AREA_TYPES) ? "clear" : "boss";
  }
  return "utility";
}

function weaponSlotSet(slot: string | null | undefined): WeaponSet | null {
  if (slot === "Weapon 1" || slot === "Weapon 2") return 1;
  if (slot === "Weapon 1 Swap" || slot === "Weapon 2 Swap") return 2;
  return null;
}

function matchingSet(
  group: MeasuredWeaponGroup,
  weaponTypes: Record<"1" | "2", string[]>,
): WeaponSet | null {
  const required = group.weaponTypes
    .map((types) => types.filter(Boolean))
    .filter((types) => types.length > 0);
  if (required.length === 0) return null;
  const has1 = required.some((types) => types.some((type) => weaponTypes["1"].includes(type)));
  const has2 = required.some((types) => types.some((type) => weaponTypes["2"].includes(type)));
  if (has1 === has2) return null;
  return has1 ? 1 : 2;
}

function statsFor(group: MeasuredWeaponGroup, set: WeaponSet): MeasuredSetStats | undefined {
  return group.perSet[String(set) as "1" | "2"];
}

function chooseByDps(group: MeasuredWeaponGroup): { set: WeaponSet | null; reason: string } {
  const one = statsFor(group, 1);
  const two = statsFor(group, 2);
  if (!one?.available && !two?.available) {
    return { set: null, reason: "no available weapon set" };
  }
  if (!one?.available) return { set: 2, reason: "only available set" };
  if (!two?.available) return { set: 1, reason: "only available set" };

  const dps1 = one.combinedDps ?? 0;
  const dps2 = two.combinedDps ?? 0;
  if (Math.abs(dps1 - dps2) <= 1e-9) return { set: 1, reason: "tie default" };
  return dps1 > dps2
    ? { set: 1, reason: "higher dps" }
    : { set: 2, reason: "higher dps" };
}

export function assignGroups(input: {
  groups: MeasuredWeaponGroup[];
  weaponTypes: Record<"1" | "2", string[]>;
}): AssignedGroup[] {
  return input.groups.map((group) => {
    const role = detectGroupRole(group);
    const trigger = group.supportGems.some((name) => TRIGGER_SUPPORT.test(name));
    const entity = group.skillTypes.some((type) => ENTITY_TYPES.has(type));
    const unsupported = trigger
      ? "v1 unsupported trigger/meta skill"
      : entity
        ? "v1 unsupported entity skill"
        : undefined;
    const withReason = (reason: string): string =>
      unsupported ? `${reason}; ${unsupported}` : reason;

    const explicitSet = weaponSlotSet(group.slot);
    if (explicitSet !== null) {
      return { ...group, set: explicitSet, role, reason: withReason("explicit slot") };
    }

    const weaponSet = matchingSet(group, input.weaponTypes);
    if (weaponSet !== null) {
      return { ...group, set: weaponSet, role, reason: withReason("weapon requirement") };
    }

    const chosen = chooseByDps(group);
    if (chosen.set === null) {
      return { ...group, set: null, role: "unknown", reason: withReason(chosen.reason) };
    }
    return { ...group, set: chosen.set, role, reason: withReason(chosen.reason) };
  });
}

export async function measureBuildWeaponSets(
  client: PoBLuaApiClient,
  params?: { config?: Record<string, unknown>; baseline?: Record<string, unknown> },
): Promise<WeaponSetMeasurement> {
  const measurement = await client.measureWeaponSets({
    config: params?.config,
    baseline: params?.baseline,
  });
  if (!measurement.restored) {
    throw new Error("weapon-set measurement did not restore the build");
  }
  return measurement;
}
