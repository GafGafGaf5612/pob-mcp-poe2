/**
 * PoE2 combat simulations ported from tools/sim/volley2.mjs and
 * tools/sim/reflect2.mjs plus tools/audit/survive.mjs.
 *
 * The models are explicit and the assumptions are printed with the result:
 * - volley: 7 normal monsters (rare + 6, Splitting 21) shoot one projectile
 *   each; hit random 0.8-1.2, 5% crits x1.5, suppression reduces by its effect.
 *   Enemy damage per type is set explicitly in PoB2 (the config cannot be
 *   reset), so every type is one export.
 * - reflect: 18% of your damage is reflected; shares come from per-type hit
 *   stats, or from an enemy-resistance probe when the engine does not export
 *   them. Prevention is a caller input (PoB2 does not parse
 *   "Prevent +X% of Reflected Damage").
 * - survive: Trauma self-hit timeline using PoB's formula and self-hit stat.
 */
import type { PoBLuaApiClient } from "../pobLuaBridge.js";
import { getMapProfile, MAP_MOD_PROFILE } from "./poe2MapData.js";

export const DAMAGE_TYPES = ["Physical", "Fire", "Cold", "Lightning", "Chaos"] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

export const NORMAL_MIX: Record<DamageType, number> = {
  Physical: 0.5,
  Fire: 0.13,
  Cold: 0.13,
  Lightning: 0.13,
  Chaos: 0.11,
};

const round = (value: number): number => Math.round(value * 100) / 100;
const n = (stats: Record<string, number>, key: string): number => {
  const value = Number(stats[key]);
  return Number.isFinite(value) ? value : 0;
};

function enemyHitForLevel(level: number): { level: number; hit: number } {
  const tier = Math.max(1, Math.min(16, level - 64));
  const profile = getMapProfile({ tier, mods: MAP_MOD_PROFILE });
  return { level: profile.level, hit: round(profile.monsterHit * profile.monsterDamageMultiplier) };
}

async function setEnemyDamage(
  lua: PoBLuaApiClient,
  hit: number,
  only: DamageType | null,
): Promise<void> {
  for (const type of DAMAGE_TYPES) {
    const value = only === null ? (type === "Physical" ? hit : 0) : type === only ? hit : 0;
    await lua.setConfig({ [`enemy${type}Damage`]: value });
  }
}

// Deterministic LCG so two runs of the same build give the same result.
function rng(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function monteCarlo(
  shots: number,
  weights: number[],
  notHit: number,
  block: number,
  suppress: number,
  suppressEffect: number,
  hitsToDie: number,
): number {
  if (hitsToDie <= 0) return 0;
  const random = rng(99);
  const trials = 20000;
  let dead = 0;
  for (let trial = 0; trial < trials; trial += 1) {
    let damage = 0;
    for (let shot = 0; shot < shots; shot += 1) {
      if (random() < notHit || random() < block) continue;
      let hit = (weights[shot % weights.length] * (0.8 + 0.4 * random()) * (random() < 0.05 ? 1.5 : 1)) / 1.025;
      if (random() < suppress) hit *= 1 - suppressEffect;
      damage += hit;
    }
    if (damage >= hitsToDie) dead += 1;
  }
  return dead / trials;
}

export interface VolleyTypeResult {
  hitsToDie: number;
  notHitPct: number;
  blockPct: number;
  suppressionPct: number;
  pack7: number;
  rare: number;
  split21: number;
}

export interface VolleyKindResult {
  types: Record<string, VolleyTypeResult>;
  pack7: number;
  rare: number;
  split21: number;
}

export interface VolleyResult {
  monsterLevel: number;
  monsterHit: number;
  projectile: VolleyKindResult;
  spell: VolleyKindResult;
}

export async function simulateVolley(
  lua: PoBLuaApiClient,
  args: { monster_level?: number },
): Promise<VolleyResult> {
  const level = Math.max(1, Math.min(100, Number(args.monster_level ?? 80)));
  const { level: usedLevel, hit } = enemyHitForLevel(level);
  await lua.setConfig({
    enemyIsBoss: "None",
    enemyLevel: usedLevel,
    multiplierMapModTier: "HIGH",
  });
  const result: VolleyResult = {
    monsterLevel: usedLevel,
    monsterHit: hit,
    projectile: { types: {}, pack7: 0, rare: 0, split21: 0 },
    spell: { types: {}, pack7: 0, rare: 0, split21: 0 },
  };
  for (const kind of ["Projectile", "Spell"] as const) {
    await lua.setConfig({ enemyDamageType: kind });
    const perType: Record<DamageType, VolleyTypeResult> = {} as Record<DamageType, VolleyTypeResult>;
    for (const type of DAMAGE_TYPES) {
      await setEnemyDamage(lua, hit, type);
      const stats = await lua.exportFullStats();
      const hitsToDie = n(stats, "NumberOfDamagingHits");
      const notHit = kind === "Projectile"
        ? n(stats, "ProjectileNotHitChance") / 100
        : n(stats, "EffectiveSpellDodgeChance") / 100;
      const block = (kind === "Projectile"
        ? n(stats, "ProjectileBlockChance")
        : n(stats, "SpellProjectileBlockChance") || n(stats, "SpellBlockChance")) / 100;
      const suppression = kind === "Spell"
        ? Math.min(1, n(stats, "EffectiveSpellSuppressionChance") / 100)
        : 0;
      const suppressEffect = n(stats, "SpellSuppressionEffect") / 100 || 0.4;
      perType[type] = {
        hitsToDie,
        notHitPct: notHit * 100,
        blockPct: block * 100,
        suppressionPct: suppression * 100,
        pack7: monteCarlo(7, [1], notHit, block, suppression, suppressEffect, hitsToDie),
        rare: monteCarlo(7, [1.5, 1, 1, 1, 1, 1, 1], notHit, block, suppression, suppressEffect, hitsToDie),
        split21: monteCarlo(21, [1], notHit, block, suppression, suppressEffect, hitsToDie),
      };
    }
    await setEnemyDamage(lua, hit, null);
    const weighted = (key: "pack7" | "rare" | "split21") => DAMAGE_TYPES.reduce(
      (sum, type) => sum + NORMAL_MIX[type] * perType[type][key],
      0,
    );
    result[kind.toLowerCase() as "projectile" | "spell"] = {
      types: perType,
      pack7: weighted("pack7"),
      rare: weighted("rare"),
      split21: weighted("split21"),
    };
  }
  return result;
}

export interface ReflectGroupResult {
  group: number;
  hit: number;
  dps: number;
  shares: Record<string, number>;
  mirrored: { oneShotFraction: number; perSecond: number; recovery: number; secondsToDie: number | null };
  punishing: { oneShotFraction: number; perSecond: number; recovery: number; secondsToDie: number | null };
}

export interface ReflectResult {
  monsterLevel: number;
  prevention: { physical: number; elemental: number };
  groups: ReflectGroupResult[];
}

export async function simulateReflect(
  lua: PoBLuaApiClient,
  args: { groups?: number[]; reflection_prevention?: { physical?: number; elemental?: number } },
): Promise<ReflectResult> {
  const prevention = {
    physical: Math.max(0, Math.min(1, Number(args.reflection_prevention?.physical ?? 0))),
    elemental: Math.max(0, Math.min(1, Number(args.reflection_prevention?.elemental ?? 0))),
  };
  await lua.setConfig({ enemyIsBoss: "None", enemyLevel: 83 });
  const groups = args.groups && args.groups.length > 0
    ? args.groups
    : await lua.getSkills().then((skills) => (skills.mainSocketGroup ? [skills.mainSocketGroup] : []));
  const groupsOut: ReflectGroupResult[] = [];
  for (const group of groups) {
    await lua.setMainSelection({ mainSocketGroup: group });
    const base = await lua.exportFullStats();
    const dps = n(base, "TotalDPS");
    const hit = n(base, "AverageHit") || n(base, "AverageDamage");
    const recovery = n(base, "LifeRegenRecovery") + n(base, "LifeLeechGainRate");
    const shares: Record<string, number> = {};
    const perType = DAMAGE_TYPES.map((type) => [type, n(base, `${type}HitAverage`)] as const);
    const sum = perType.reduce((total, [, value]) => total + value, 0);
    if (sum > 0) {
      for (const [type, value] of perType) {
        if (type !== "Chaos") shares[type] = value / sum;
      }
    } else {
      // Attack hits do not export per-type hits: read shares from how much an
      // enemy resistance change removes from TotalDPS.
      for (const type of ["Lightning", "Cold", "Fire"] as const) {
        await lua.setConfig({ [`enemy${type}Resist`]: 75 });
        const probe = await lua.exportFullStats();
        shares[type] = Math.max(0, (dps - n(probe, "TotalDPS")) / (dps * 0.75 || 1));
        await lua.setConfig({ [`enemy${type}Resist`]: 0 });
      }
      await lua.setConfig({ MapPrefix1: "Armoured", multiplierMapModTier: "HIGH" });
      const probe = await lua.exportFullStats();
      shares.Physical = Math.max(0, (dps - n(probe, "TotalDPS")) / (dps * 0.4 || 1));
      await lua.setConfig({ MapPrefix1: "NONE" });
    }
    const maxHit = (type: string): number => n(base, `${type}MaximumHitTaken`);
    const hitMult = (type: string): number => n(base, `${type}BaseTakenHitMult`) || 1;
    const row = (types: DamageType[], preventionValue: number) => {
      const keep = 1 - preventionValue;
      const oneShotFraction = Math.max(...types.map((type) => (
        (0.18 * hit * (shares[type] ?? 0) * keep) / Math.max(maxHit(type), 1)
      )), 0);
      const perSecond = types.reduce(
        (total, type) => total + 0.18 * dps * (shares[type] ?? 0) * keep * hitMult(type),
        0,
      );
      const life = Math.max(n(base, "LifeUnreserved"), 1);
      const secondsToDie = perSecond > recovery ? life / (perSecond - recovery) : null;
      return { oneShotFraction, perSecond, recovery, secondsToDie };
    };
    groupsOut.push({
      group,
      hit,
      dps,
      shares,
      mirrored: row(["Lightning", "Cold", "Fire"], prevention.elemental),
      punishing: row(["Physical"], prevention.physical),
    });
  }
  return { monsterLevel: 83, prevention, groups: groupsOut };
}

export interface SurviveResult {
  trauma: boolean;
  reason?: string;
  attacks?: Array<{ attack: number; time: number; stacks: number; selfHit: number; life: number }>;
  diedAtAttack?: number;
  diedAtTime?: number;
  life?: number;
  perTrauma?: number;
}

export async function simulateSurvive(
  lua: PoBLuaApiClient,
  args: { per_trauma?: number; max_attacks?: number },
): Promise<SurviveResult> {
  const stats = await lua.exportFullStats();
  const sustainable = Number(stats.SustainableTrauma);
  if (!Number.isFinite(sustainable)) {
    return { trauma: false, reason: "SustainableTrauma is absent: this is not a Trauma/Boneshatter build" };
  }
  const life = n(stats, "Life");
  const armour = n(stats, "Armour");
  const basePdr = n(stats, "BasePhysicalDamageReduction");
  const pdrMax = n(stats, "DamageReductionMax") || 90;
  const speed = n(stats, "Speed") || 1;
  const leech = n(stats, "LifeLeechGainRate");
  const regen = n(stats, "LifeRegenRecovery");
  const recoup = n(stats, "LifeRecoup") / 100;
  const perTrauma = Number(args.per_trauma ?? (n(stats, "SelfHitDamage") / Math.max(1, sustainable + 1) || 169));
  const maxAttacks = Math.max(1, Math.min(2000, Number(args.max_attacks ?? 200)));
  const taken = (raw: number): number => {
    const armourReduction = Math.round((armour / (armour + 5 * raw)) * 100);
    return raw * (1 - Math.min(pdrMax, armourReduction + basePdr) / 100);
  };
  let currentLife = life;
  let time = 0;
  const dt = 1 / speed;
  const recoupQueue: Array<{ amount: number; until: number }> = [];
  const attacks: SurviveResult["attacks"] = [];
  let diedAtAttack: number | undefined;
  let diedAtTime: number | undefined;
  for (let attack = 1; attack <= maxAttacks; attack += 1) {
    const stacks = Math.min(attack - 1, sustainable);
    const damage = taken(perTrauma * (stacks + 1));
    currentLife -= damage;
    if (currentLife <= 0) {
      diedAtAttack = attack;
      diedAtTime = time;
      attacks.push({ attack, time, stacks, selfHit: damage, life: currentLife });
      break;
    }
    recoupQueue.push({ amount: damage * recoup, until: time + 4 });
    time += dt;
    const recovered = (leech + regen) * dt
      + recoupQueue.filter((entry) => entry.until > time).reduce((sum, entry) => sum + (entry.amount / 4) * dt, 0);
    currentLife = Math.min(life, currentLife + recovered);
    if (attack <= 12 || attack % 10 === 0) {
      attacks.push({ attack, time, stacks, selfHit: damage, life: currentLife });
    }
  }
  return { trauma: true, attacks, diedAtAttack, diedAtTime, life, perTrauma };
}
