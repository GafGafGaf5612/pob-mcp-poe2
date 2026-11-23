import type { StatsExport } from "./pobLuaBridge.js";

/**
 * Defensive Analyzer for Path of Building builds
 *
 * Evaluates builds against the three-layer defensive framework:
 *   1. Avoidance  — not getting hit or not taking full hits
 *      (evasion, spell suppression, dodge, block)
 *   2. Mitigation — reducing damage when you do get hit
 *      (armour/PDR, endurance charges, elemental resists)
 *   3. Recovery   — healing back up after damage
 *      (life/ES regen, leech, gain on hit, ES recharge)
 *
 * A good build has at least 2 of these layers.
 * An exceptional build has all 3, with strong values in each.
 */

/**
 * Stats analyzeDefenses needs. getStats() with no field list serves a general
 * default set that carries no *MaximumHitTaken at all, so the binding damage
 * type is invisible unless the caller asks for these by name.
 */
export const DEFENSIVE_STAT_FIELDS: readonly string[] = [
  'Life', 'EnergyShield', 'Mana', 'Ward', 'Armour', 'Evasion',
  'LifeRegen', 'LifeLeechGainRate', 'ManaRegen', 'ManaLeechGainRate', 'ESRecharge',
  'BlockChance', 'EffectiveBlockChance', 'BlockChanceMax', 'SpellBlockChance',
  'DeflectChance', 'DeflectionRating', 'EvadeChance', 'AverageEvadeChance',
  'Spirit', 'SpiritReserved', 'SpiritUnreserved',
  'PhysicalDamageReduction', 'EnduranceChargesMax', 'TotalEHP',
  'FireResist', 'ColdResist', 'LightningResist', 'ChaosResist',
  'FireResistMax', 'ColdResistMax', 'LightningResistMax', 'ChaosResistMax',
  'MissingFireResist', 'MissingColdResist', 'MissingLightningResist', 'MissingChaosResist',
  'FireResistOverCap', 'ColdResistOverCap', 'LightningResistOverCap', 'ChaosResistOverCap',
  'PhysicalMaximumHitTaken', 'FireMaximumHitTaken', 'ColdMaximumHitTaken',
  'LightningMaximumHitTaken', 'ChaosMaximumHitTaken',
];

export type DamageType = 'Physical' | 'Fire' | 'Cold' | 'Lightning' | 'Chaos';

/** The elemental and chaos types, i.e. the ones a resistance purchase can move. */
const RESISTED_TYPES: readonly DamageType[] = ['Fire', 'Cold', 'Lightning', 'Chaos'];

interface MaxHitEntry {
  type: DamageType;
  maxHit: number;
  /** Effective (already capped) resistance. Absent for physical. */
  resist?: number;
  /** Effective maximum resistance for this type (from *ResistMax, base 75). */
  cap?: number;
  /** Resistance bought past the cap, which moves the max hit by nothing. */
  overcap?: number;
  atCap: boolean;
}

interface MaxHitAnalysis {
  available: boolean;
  /** Ascending by max hit, so entries[0] is what kills the character first. */
  entries: MaxHitEntry[];
  binding?: MaxHitEntry;
  runnerUp?: MaxHitEntry;
  /**
   * Lowest max hit among the types a resistance can move. Equal to `binding`
   * unless physical is the overall floor, in which case this is the weakest
   * link a resistance purchase is actually able to raise.
   */
  resistedBinding?: MaxHitEntry;
  /** Runner-up divided by the binding max hit: how much headroom the rest have. */
  headroomRatio?: number;
}

interface DefensiveAnalysis {
  maxHits: MaxHitAnalysis;
  resistances: ResistanceAnalysis;
  lifePool: LifePoolAnalysis;
  avoidance: AvoidanceAnalysis;
  mitigation: MitigationAnalysis;
  sustain: SustainAnalysis;
  spirit: SpiritAnalysis;
  recommendations: Recommendation[];
  overallScore: 'excellent' | 'good' | 'fair' | 'poor' | 'critical';
  defensiveLayerCount: number;
  defensiveLayerSummary: string[];
}

interface SpiritAnalysis {
  total: number;
  reserved: number;
  unreserved: number;
  status: 'healthy' | 'tight' | 'over-reserved';
}

interface ResistanceAnalysis {
  fire: { value: number; status: 'capped' | 'overcapped' | 'uncapped'; missing: number };
  cold: { value: number; status: 'capped' | 'overcapped' | 'uncapped'; missing: number };
  lightning: { value: number; status: 'capped' | 'overcapped' | 'uncapped'; missing: number };
  chaos: { value: number; status: 'good' | 'low' | 'dangerous'; missing: number };
  allCapped: boolean;
}

interface LifePoolAnalysis {
  life: number;
  energyShield: number;
  total: number;
  ehp: number;
  status: 'excellent' | 'good' | 'adequate' | 'low' | 'critical';
  recommendation?: string;
}

interface AvoidanceAnalysis {
  evadeChance: number;
  deflectChance: number;
  blockChance: number;
  effectiveBlockChance: number;
  blockChanceMax: number;
  evasionRating: number;
  armour: number;
  hasSignificantAvoidance: boolean;
  summary: string;
}

interface MitigationAnalysis {
  armour: { value: number; effectiveness: string };
  evasion: { value: number; effectiveness: string };
  block: { value: number; effectiveness: string };
  spellBlock: { value: number; effectiveness: string };
  physicalDamageReduction: number;
  enduranceCharges: number;
  overall: 'excellent' | 'good' | 'fair' | 'poor' | 'none';
}

interface SustainAnalysis {
  lifeRegen: { value: number; percentOfMax: number; status: string };
  manaRegen: { value: number; status: string };
  esRecharge: { value: number; status: string };
  hasLeech: boolean;
  overall: 'excellent' | 'good' | 'adequate' | 'poor';
}

interface Recommendation {
  priority: 'critical' | 'high' | 'medium' | 'low';
  category: 'resistance' | 'life' | 'mitigation' | 'sustain' | 'avoidance' | 'layers' | 'binding';
  issue: string;
  solutions: string[];
  impact?: string;
}

/**
 * Analyze defensive stats from a build
 */
export function analyzeDefenses(stats: StatsExport): DefensiveAnalysis {
  const maxHits = analyzeMaxHits(stats);
  const resistances = analyzeResistances(stats);
  const lifePool = analyzeLifePool(stats);
  const avoidance = analyzeAvoidance(stats);
  const mitigation = analyzeMitigation(stats);
  const sustain = analyzeSustain(stats);
  const spirit = analyzeSpirit(stats);

  const recommendations: Recommendation[] = [];
  recommendations.push(...generateBindingConstraintRecommendations(maxHits));
  recommendations.push(...generateResistanceRecommendations(resistances));
  recommendations.push(...generateLifePoolRecommendations(lifePool));
  recommendations.push(...generateAvoidanceRecommendations(avoidance));
  recommendations.push(...generateMitigationRecommendations(mitigation));
  recommendations.push(...generateSustainRecommendations(sustain));
  if (spirit.status === 'over-reserved') {
    recommendations.push({
      priority: 'critical',
      category: 'sustain',
      issue: `Spirit is over-reserved: ${spirit.unreserved} unreserved of ${spirit.total}`,
      solutions: [
        'Disable or replace the most expensive Spirit reservation',
        'Add Spirit on gear or the passive tree',
      ],
      impact: 'A negative Spirit pool means at least one reservation is not actually paid',
    });
  } else if (spirit.status === 'tight') {
    recommendations.push({
      priority: 'low',
      category: 'sustain',
      issue: 'Spirit is fully reserved (0 unreserved)',
      solutions: ['Leave a small Spirit buffer before adding another reservation'],
    });
  }

  // Evaluate defensive layers
  const avoidanceLayer = avoidance.hasSignificantAvoidance;
  const mitigationLayer = mitigation.overall !== 'none' && mitigation.overall !== 'poor';
  const recoveryLayer = sustain.overall !== 'poor';

  const defensiveLayerCount = [avoidanceLayer, mitigationLayer, recoveryLayer].filter(Boolean).length;
  const defensiveLayerSummary: string[] = [];

  defensiveLayerSummary.push(
    `${avoidanceLayer ? '✓' : '✗'} Avoidance: ${avoidance.summary}`
  );
  defensiveLayerSummary.push(
    `${mitigationLayer ? '✓' : '✗'} Mitigation: ${mitigation.overall} (armour ${mitigation.armour.value.toLocaleString()}, block ${mitigation.block.value}%)`
  );
  defensiveLayerSummary.push(
    `${recoveryLayer ? '✓' : '✗'} Recovery: ${sustain.overall} (regen ${sustain.lifeRegen.percentOfMax.toFixed(1)}%/s${sustain.hasLeech ? ', has leech' : ''})`
  );

  if (defensiveLayerCount < 2) {
    recommendations.push({
      priority: 'high',
      category: 'layers',
      issue: `Only ${defensiveLayerCount} of 3 defensive layers active (avoidance / mitigation / recovery)`,
      solutions: [
        'Avoidance: add evasion, deflection, or block',
        'Mitigation: add armour, block, or physical damage reduction',
        'Recovery: add life regeneration, life leech, or gain-on-hit',
      ],
      impact: 'Builds with only one defensive layer are fragile — a single mechanic bypass kills you',
    });
  }

  recommendations.sort((a, b) => {
    const order = { critical: 0, high: 1, medium: 2, low: 3 };
    return order[a.priority] - order[b.priority];
  });

  const overallScore = calculateOverallScore(resistances, lifePool, mitigation, sustain, defensiveLayerCount);

  return {
    maxHits,
    resistances,
    lifePool,
    avoidance,
    mitigation,
    sustain,
    spirit,
    recommendations,
    overallScore,
    defensiveLayerCount,
    defensiveLayerSummary,
  };
}


/** Numeric stat read with PoB's `Player`-prefixed fallback; NaN/absent → 0. */
function statNum(stats: StatsExport, key: string): number {
  const raw = stats[key] ?? stats[`Player${key}`];
  const n = typeof raw === 'number' ? raw : parseFloat(String(raw ?? ''));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Rank the damage types by the hit that kills the character, lowest first.
 *
 * TotalEHP averages across damage types, so it scores a point spent on the
 * strongest type about the same as a point spent on the weakest. The max hit
 * per type is the number that decides which hit actually ends the run.
 */
export function analyzeMaxHits(stats: StatsExport): MaxHitAnalysis {
  const damageTypes: DamageType[] = ['Physical', ...RESISTED_TYPES];

  const entries = damageTypes
    .map((type) => {
      const maxHit = statNum(stats, `${type}MaximumHitTaken`);
      const resist = type === 'Physical' ? undefined : statNum(stats, `${type}Resist`);
      const overcap = type === 'Physical' ? undefined : statNum(stats, `${type}ResistOverCap`);
      const cap = type === 'Physical' ? undefined : (statNum(stats, `${type}ResistMax`) || 75);
      return {
        type,
        maxHit,
        resist,
        cap,
        overcap,
        atCap: resist !== undefined && cap !== undefined && (Number(overcap) > 0 || resist >= cap),
      };
    })
    .filter((entry) => entry.maxHit > 0)
    .sort((a, b) => a.maxHit - b.maxHit);

  if (entries.length === 0) {
    return { available: false, entries: [] };
  }

  const binding = entries[0];
  const runnerUp = entries.length > 1 ? entries[1] : undefined;

  return {
    available: true,
    entries,
    binding,
    runnerUp,
    resistedBinding: entries.find((entry) => entry.type !== 'Physical'),
    headroomRatio: runnerUp ? runnerUp.maxHit / binding.maxHit : undefined,
  };
}

function generateBindingConstraintRecommendations(maxHits: MaxHitAnalysis): Recommendation[] {
  const binding = maxHits.binding;
  if (!binding) return [];

  const floor = `${binding.type} at ${Math.round(binding.maxHit).toLocaleString()} max hit`;
  const gap = maxHits.headroomRatio
    ? ` — the next type up survives ${maxHits.headroomRatio.toFixed(2)}x more`
    : '';

  if (binding.type === 'Physical') {
    const resisted = maxHits.resistedBinding;
    return [{
      priority: 'high',
      category: 'binding',
      issue: `Binding constraint: ${floor}${gap}`,
      solutions: [
        'Resistance is not the lever here: no amount of it moves the physical max hit',
        'Armour, endurance charges and flat physical reduction raise this floor',
        'So does raw life/ES, which raises every type at once',
        resisted
          ? `If a resistance is being bought anyway, ${resisted.type} is the weakest of them at ${Math.round(resisted.maxHit).toLocaleString()}${resisted.atCap ? ' and already capped' : ` (${resisted.resist}%)`}`
          : 'No resisted damage type reported a max hit',
      ],
      impact: 'Every other damage type has headroom, so physical is what kills this character first',
    }];
  }

  if (binding.atCap) {
    return [{
      priority: 'medium',
      category: 'binding',
      issue: `Binding constraint: ${floor}, and the resistance is already at its cap${gap}`,
      solutions: [
        `More ${binding.type} resistance is credited as nothing at the cap${Number(binding.overcap) > 0 ? ` (${binding.overcap}% is already overcap)` : ''}`,
        'Raise maximum resistance, life/ES, or a damage-taken reduction instead',
      ],
      impact: 'Buying more of a capped resistance reads as progress and measures as zero',
    }];
  }

  return [{
    priority: 'high',
    category: 'binding',
    issue: `Binding constraint: ${floor}, resistance ${binding.resist}%${gap}`,
    solutions: [
      `+${Math.max(0, Number(binding.cap ?? 75) - Number(binding.resist))}% ${binding.type} resistance reaches the ${binding.cap ?? 75}% cap`,
      maxHits.runnerUp
        ? `It stops paying once it passes ${maxHits.runnerUp.type} at ${Math.round(maxHits.runnerUp.maxHit).toLocaleString()}`
        : 'It stops paying once it is no longer the lowest number',
      'Run analyze_defenses with sweep_resistances to measure the exact stopping point',
    ],
    impact: 'This is the cheapest floor to raise, and the only one a resistance purchase moves',
  }];
}

function analyzeSpirit(stats: StatsExport): SpiritAnalysis {
  const total = statNum(stats, 'Spirit');
  const reserved = statNum(stats, 'SpiritReserved');
  const unreserved = statNum(stats, 'SpiritUnreserved');
  const status = unreserved < 0 ? 'over-reserved' : unreserved === 0 ? 'tight' : 'healthy';
  return { total, reserved, unreserved, status };
}

function analyzeResistances(stats: StatsExport): ResistanceAnalysis {
  const getStat = (key: string): number => statNum(stats, key);

  const fire = getStat('FireResist');
  const cold = getStat('ColdResist');
  const lightning = getStat('LightningResist');
  const chaos = getStat('ChaosResist');

  // PoB2 exports the exact deficit to the raised cap; the base cap is 75 for
  // every resistance (data.characterConstants base_maximum_all_resistances_%).
  const missingFor = (type: string, value: number, cap: number): number => {
    const exported = getStat(`Missing${type}Resist`);
    if (exported > 0) return exported;
    const total = getStat(`${type}ResistTotal`);
    const base = total > 0 ? total : value;
    return Math.max(0, cap - base);
  };

  const capFor = (type: string): number => getStat(`${type}ResistMax`) || 75;

  const statusFor = (value: number, missing: number, cap: number) => {
    if (missing > 0) return 'uncapped' as const;
    return value > cap ? 'overcapped' as const : 'capped' as const;
  };

  const fireMissing = missingFor('Fire', fire, capFor('Fire'));
  const coldMissing = missingFor('Cold', cold, capFor('Cold'));
  const lightningMissing = missingFor('Lightning', lightning, capFor('Lightning'));
  const chaosMissing = missingFor('Chaos', chaos, capFor('Chaos'));

  const chaosStatus = chaosMissing === 0 && chaos >= 60
    ? 'good' as const
    : chaos >= 0
      ? 'low' as const
      : 'dangerous' as const;

  return {
    fire: { value: fire, status: statusFor(fire, fireMissing, capFor('Fire')), missing: fireMissing },
    cold: { value: cold, status: statusFor(cold, coldMissing, capFor('Cold')), missing: coldMissing },
    lightning: { value: lightning, status: statusFor(lightning, lightningMissing, capFor('Lightning')), missing: lightningMissing },
    chaos: { value: chaos, status: chaosStatus, missing: chaosMissing },
    allCapped: fireMissing === 0 && coldMissing === 0 && lightningMissing === 0,
  };
}

function analyzeLifePool(stats: StatsExport): LifePoolAnalysis {
  const getStat = (key: string): number => statNum(stats, key);

  const life = getStat('Life');
  const es = getStat('EnergyShield');
  const total = life + es;

  // Use TotalEHP from PoB if available, otherwise estimate from PDR
  let ehp = getStat('TotalEHP');
  if (!ehp || ehp <= total) {
    const pdr = getStat('PhysicalDamageReduction');
    // Approximate EHP: raw HP / (1 - mitigation%), capped at 5× total
    if (pdr > 0 && pdr < 100) {
      ehp = Math.min(total * 5, Math.round(total / (1 - pdr / 100)));
    } else {
      ehp = total;
    }
  }

  let status: LifePoolAnalysis['status'];
  let recommendation: string | undefined;

  if (total >= 6000) {
    status = 'excellent';
  } else if (total >= 4500) {
    status = 'good';
  } else if (total >= 3500) {
    status = 'adequate';
    recommendation = 'Consider adding more life/ES nodes or gear';
  } else if (total >= 2500) {
    status = 'low';
    recommendation = 'Life/ES is quite low — prioritize defensive nodes';
  } else {
    status = 'critical';
    recommendation = 'CRITICAL: Life/ES is dangerously low!';
  }

  return { life, energyShield: es, total, ehp, status, recommendation };
}

/**
 * Analyze avoidance layer:
 *   - Spell suppression (chance caps at 100%)
 *   - Evasion (gives % chance to evade attacks)
 *   - Dodge (attack/spell dodge)
 *   - Block
 */
function analyzeAvoidance(stats: StatsExport): AvoidanceAnalysis {
  const getStat = (key: string): number => statNum(stats, key);

  const evadeChance = getStat('EvadeChance') || getStat('AverageEvadeChance');
  const deflectChance = getStat('DeflectChance');
  const blockChance = getStat('BlockChance');
  const effectiveBlockChance = getStat('EffectiveBlockChance');
  const blockChanceMax = getStat('BlockChanceMax');
  const evasionRating = getStat('Evasion');
  const armour = getStat('Armour');

  const parts: string[] = [];
  if (evadeChance > 0) parts.push(`${evadeChance}% evade`);
  if (deflectChance > 0) parts.push(`${deflectChance}% deflect`);
  if (effectiveBlockChance > 0) parts.push(`${effectiveBlockChance}% block (max ${blockChanceMax}%)`);

  const hasSignificantAvoidance =
    evadeChance >= 30 ||
    deflectChance >= 15 ||
    effectiveBlockChance >= 30;

  return {
    evadeChance,
    deflectChance,
    blockChance,
    effectiveBlockChance,
    blockChanceMax,
    evasionRating,
    armour,
    hasSignificantAvoidance,
    summary: parts.length > 0 ? parts.join(', ') : 'none',
  };
}

function analyzeMitigation(stats: StatsExport): MitigationAnalysis {
  const getStat = (key: string): number => statNum(stats, key);

  const armour = getStat('Armour');
  const evasion = getStat('Evasion');
  const block = getStat('BlockChance');
  const spellBlock = getStat('SpellBlockChance');
  const physicalDamageReduction = Math.round(getStat('PhysicalDamageReduction'));
  const enduranceCharges = Math.round(getStat('EnduranceChargesMax') || 0);

  const getArmourEffectiveness = (value: number): string => {
    if (value >= 30000) return 'excellent';
    if (value >= 15000) return 'good';
    if (value >= 5000) return 'moderate';
    if (value >= 1000) return 'minimal';
    return 'negligible';
  };

  const getEvasionEffectiveness = (value: number): string => {
    if (value >= 30000) return 'excellent';
    if (value >= 15000) return 'good';
    if (value >= 5000) return 'moderate';
    if (value >= 1000) return 'minimal';
    return 'negligible';
  };

  const getBlockEffectiveness = (value: number): string => {
    if (value >= 60) return 'excellent (near cap)';
    if (value >= 40) return 'good';
    if (value >= 20) return 'moderate';
    if (value >= 10) return 'minimal';
    return 'none';
  };

  // Mitigation layer: meaningful armour/evasion, block, or endurance charges.
  let overall: MitigationAnalysis['overall'];
  const hasStrongMitigation = enduranceCharges >= 3 || block >= 40;
  const hasModerateMitigation = armour >= 10000 || evasion >= 10000 || block >= 20;

  if (hasStrongMitigation && (armour >= 15000 || block >= 40)) {
    overall = 'excellent';
  } else if (hasStrongMitigation || (armour >= 15000 && block >= 20)) {
    overall = 'good';
  } else if (hasModerateMitigation) {
    overall = 'fair';
  } else if (armour >= 1000 || evasion >= 1000 || block >= 10) {
    overall = 'poor';
  } else {
    overall = 'none';
  }

  return {
    armour: { value: armour, effectiveness: getArmourEffectiveness(armour) },
    evasion: { value: evasion, effectiveness: getEvasionEffectiveness(evasion) },
    block: { value: block, effectiveness: getBlockEffectiveness(block) },
    spellBlock: { value: spellBlock, effectiveness: getBlockEffectiveness(spellBlock) },
    physicalDamageReduction,
    enduranceCharges,
    overall,
  };
}

function analyzeSustain(stats: StatsExport): SustainAnalysis {
  const getStat = (key: string): number => statNum(stats, key);

  const lifeRegen = getStat('LifeRegen');
  const life = getStat('Life') || 1;
  const manaRegen = getStat('ManaRegen');
  const esRecharge = getStat('ESRecharge');
  const lifeLeechRate = getStat('LifeLeechGainRate');
  const hasLeech = lifeLeechRate > 0;

  const lifeRegenPercent = (lifeRegen / life) * 100;

  const getLifeRegenStatus = (percent: number): string => {
    if (percent >= 5) return 'excellent';
    if (percent >= 2) return 'good';
    if (percent >= 1) return 'adequate';
    if (percent > 0) return 'minimal';
    return 'none';
  };

  const getManaRegenStatus = (value: number): string => {
    if (value >= 200) return 'excellent';
    if (value >= 100) return 'good';
    if (value >= 50) return 'adequate';
    return 'low';
  };

  const getESRechargeStatus = (value: number): string => {
    if (value >= 1000) return 'excellent';
    if (value >= 500) return 'good';
    if (value >= 200) return 'adequate';
    return 'low or none';
  };

  // Recovery layer: meaningful if regen ≥1% or has leech or ES recharge
  let overall: SustainAnalysis['overall'];
  if (lifeRegenPercent >= 3 || esRecharge >= 800 || (hasLeech && lifeRegenPercent >= 1)) {
    overall = 'excellent';
  } else if (lifeRegenPercent >= 1.5 || esRecharge >= 400 || hasLeech) {
    overall = 'good';
  } else if (lifeRegenPercent >= 0.5 || esRecharge >= 100) {
    overall = 'adequate';
  } else {
    overall = 'poor';
  }

  return {
    lifeRegen: {
      value: lifeRegen,
      percentOfMax: lifeRegenPercent,
      status: getLifeRegenStatus(lifeRegenPercent),
    },
    manaRegen: { value: manaRegen, status: getManaRegenStatus(manaRegen) },
    esRecharge: { value: esRecharge, status: getESRechargeStatus(esRecharge) },
    hasLeech,
    overall,
  };
}

function generateResistanceRecommendations(analysis: ResistanceAnalysis): Recommendation[] {
  const recs: Recommendation[] = [];
  const uncappedVals: Array<{ label: string; value: number; missing: number }> = [];
  if (analysis.fire.status === 'uncapped') uncappedVals.push({ label: 'Fire', value: analysis.fire.value, missing: analysis.fire.missing });
  if (analysis.cold.status === 'uncapped') uncappedVals.push({ label: 'Cold', value: analysis.cold.value, missing: analysis.cold.missing });
  if (analysis.lightning.status === 'uncapped') uncappedVals.push({ label: 'Lightning', value: analysis.lightning.value, missing: analysis.lightning.missing });

  if (uncappedVals.length > 0) {
    const uncapped = uncappedVals.map((v) => `${v.label} (${v.value}%, +${v.missing} needed)`);
    const gap = Math.max(...uncappedVals.map((v) => v.missing));
    const gapText = Number.isInteger(gap) ? String(gap) : gap.toFixed(1);
    recs.push({
      priority: 'critical',
      category: 'resistance',
      issue: `Uncapped resistances: ${uncapped.join(', ')}`,
      solutions: [
        `Need up to +${gapText}% to cap them`,
        'Check gear and rune sockets for resistance upgrades',
        'Take resistance nodes on the passive tree',
      ],
      impact: 'Uncapped resists = taking significantly more elemental damage',
    });
  }

  if (analysis.chaos.status === 'dangerous') {
    recs.push({
      priority: 'high',
      category: 'resistance',
      issue: `Chaos Resistance: ${analysis.chaos.value}% (negative)`,
      solutions: [
        'Allocate chaos resistance nodes if convenient',
        'Upgrade gear with chaos resistance when possible',
      ],
      impact: 'Negative chaos resistance amplifies chaos damage taken',
    });
  } else if (analysis.chaos.status === 'low') {
    recs.push({
      priority: 'low',
      category: 'resistance',
      issue: `Chaos Resistance: ${analysis.chaos.value}% (${analysis.chaos.missing} short of cap)`,
      solutions: ['Consider upgrading when convenient', '30–60% chaos resist is comfortable'],
    });
  }

  return recs;
}

function generateLifePoolRecommendations(analysis: LifePoolAnalysis): Recommendation[] {
  const recs: Recommendation[] = [];
  if (analysis.status === 'critical' || analysis.status === 'low') {
    recs.push({
      priority: analysis.status === 'critical' ? 'critical' : 'high',
      category: 'life',
      issue: `Total Life/ES: ${analysis.total.toLocaleString()} (${analysis.status})`,
      solutions: [
        'Prioritize life/ES nodes on passive tree',
        'Look for +maximum life on all gear pieces',
        'Take life and life-mastery nodes near your class start',
        `Target: ${analysis.total < 3500 ? '4,000+' : '5,000+'} total life/ES`,
      ],
      impact: 'Low life pool = frequent deaths, especially to one-shots',
    });
  } else if (analysis.status === 'adequate') {
    recs.push({
      priority: 'medium',
      category: 'life',
      issue: `Life/ES is adequate (${analysis.total.toLocaleString()}) but could be better`,
      solutions: [
        'Look for opportunities to add life nodes without sacrificing too much damage',
        'Upgrade gear with higher life rolls when possible',
      ],
    });
  }
  return recs;
}

function generateAvoidanceRecommendations(analysis: AvoidanceAnalysis): Recommendation[] {
  const recs: Recommendation[] = [];
  if (!analysis.hasSignificantAvoidance) {
    recs.push({
      priority: 'medium',
      category: 'avoidance',
      issue: 'No significant avoidance layer (low evade, deflect, or block)',
      solutions: [
        'Evasion: equip evasion bases and take evasion nodes',
        'Deflection: add deflection rating from gear and nodes',
        'Block: use a shield or focus and invest in block nodes',
      ],
      impact: 'Without avoidance, every hit lands at full effect — requires pure mitigation + recovery to survive',
    });
  } else if (analysis.deflectChance > 0 && analysis.deflectChance < 30) {
    recs.push({
      priority: 'low',
      category: 'avoidance',
      issue: `Deflect chance is ${analysis.deflectChance}%`,
      solutions: ['Add deflection rating if the gear slots are available'],
    });
  }
  return recs;
}

function generateMitigationRecommendations(
  analysis: MitigationAnalysis
): Recommendation[] {
  const recs: Recommendation[] = [];
  if (analysis.overall === 'none' || analysis.overall === 'poor') {
    recs.push({
      priority: 'high',
      category: 'mitigation',
      issue: 'No meaningful physical damage mitigation',
      solutions: [
        'Look for armour, evasion or deflection on gear',
        'Take defensive nodes near your class start',
        'Consider block if using a shield or focus',
      ],
      impact: 'No mitigation = taking full physical damage from hits',
    });
  } else if (analysis.overall === 'fair') {
    recs.push({
      priority: 'medium',
      category: 'mitigation',
      issue: 'Physical mitigation could be improved',
      solutions: [
        'Stack more of your chosen defense (armour, evasion, or block)',
        'Consider hybrid defenses (e.g., armour + block)',
        'Quality on armour pieces adds significant defense',
      ],
    });
  }
  return recs;
}

function generateSustainRecommendations(analysis: SustainAnalysis): Recommendation[] {
  const recs: Recommendation[] = [];
  if (analysis.overall === 'poor') {
    recs.push({
      priority: 'medium',
      category: 'sustain',
      issue: 'No sustain mechanism (no regen, leech, or recharge)',
      solutions: [
        'Take life regeneration nodes on the passive tree',
        'Add life leech through support gems or gear',
        'ES builds: add ES recharge nodes and avoid constant chip damage',
        'Gain on hit provides reliable recovery for fast-hitting builds',
        'Flasks help but are not a complete sustain solution for endgame bossing',
      ],
      impact: 'Without sustain, chip damage and DoTs are lethal; flask reliance fails on "no regen" maps',
    });
  }
  return recs;
}

function calculateOverallScore(
  resistances: ResistanceAnalysis,
  lifePool: LifePoolAnalysis,
  mitigation: MitigationAnalysis,
  sustain: SustainAnalysis,
  defensiveLayerCount: number
): DefensiveAnalysis['overallScore'] {
  if (!resistances.allCapped || lifePool.status === 'critical') {
    return 'critical';
  }

  let issues = 0;
  if (lifePool.status === 'low') issues += 2;
  if (lifePool.status === 'adequate') issues += 1;
  if (mitigation.overall === 'none' || mitigation.overall === 'poor') issues += 2;
  if (mitigation.overall === 'fair') issues += 1;
  if (sustain.overall === 'poor') issues += 2;
  if (sustain.overall === 'adequate') issues += 1;
  if (resistances.chaos.status === 'dangerous') issues += 1;
  if (defensiveLayerCount < 2) issues += 2;
  if (defensiveLayerCount < 3) issues += 1;

  if (issues === 0) return 'excellent';
  if (issues <= 2) return 'good';
  if (issues <= 4) return 'fair';
  return 'poor';
}

export interface SweepStep {
  /** Resistance added on top of the build's own, in percent. */
  delta: number;
  /** Effective resistance PoB reported at that step. */
  resist: number;
  /** Lowest max hit across all five damage types at that step. */
  floor: number;
  /** Which damage type owned the floor at that step. */
  bindingType: DamageType;
}

interface SweepBaseline {
  resist: number;
  floor: number;
  bindingType: DamageType;
}

export interface ResistanceSweepSummary {
  element: DamageType;
  baseline: SweepBaseline;
  steps: SweepStep[];
  /** The last purchase worth making, or undefined if every step still paid. */
  stopAt?: SweepStep;
  /** The type that owns the floor once this resistance stops being the lowest. */
  handsOverTo?: DamageType;
  /** Set when the resistance stopped rising, i.e. it hit its cap mid-sweep. */
  cappedAt?: number;
  /** The last step that moved the floor at all: everything past it is waste. */
  lastImprovingDelta?: number;
  /** Best floor the sweep reached, minus the baseline floor. */
  floorGain: number;
}

/**
 * Read a measured sweep and say where the resistance stops paying.
 *
 * A resistance buys nothing the moment it is no longer the lowest number, so
 * the useful answer is the step at which the floor changes hands, not the
 * step at which the resistance caps.
 */
export function summariseResistanceSweep(
  element: DamageType,
  baseline: SweepBaseline,
  steps: SweepStep[]
): ResistanceSweepSummary {
  const handoff = steps.find((step) => step.bindingType !== element);
  const capped = steps.find((step, index) => {
    const previous = index === 0 ? baseline.resist : steps[index - 1].resist;
    return step.resist === previous;
  });

  const improving = steps.filter((step, index) => {
    const previousFloor = index === 0 ? baseline.floor : steps[index - 1].floor;
    return step.floor > previousFloor;
  });
  const bestFloor = steps.reduce((best, step) => Math.max(best, step.floor), baseline.floor);

  return {
    element,
    baseline,
    steps,
    stopAt: handoff ?? capped ?? undefined,
    handsOverTo: handoff?.bindingType,
    cappedAt: handoff ? undefined : capped?.resist,
    lastImprovingDelta: improving.length > 0 ? improving[improving.length - 1].delta : undefined,
    floorGain: bestFloor - baseline.floor,
  };
}

export function formatResistanceSweep(summary: ResistanceSweepSummary): string {
  const lines: string[] = [
    `**${summary.element} Resistance Sweep (measured, one PoB calculation per step):**`,
    `Baseline: ${summary.baseline.resist}% ${summary.element} resist, floor ${Math.round(summary.baseline.floor).toLocaleString()} (${summary.baseline.bindingType})`,
  ];

  for (const step of summary.steps) {
    const marker = step.bindingType === summary.element ? ' ' : '←';
    lines.push(
      `  +${step.delta}% → ${step.resist}% resist, floor ${Math.round(step.floor).toLocaleString()} (${step.bindingType}) ${marker}`
    );
  }

  if (summary.handsOverTo && summary.stopAt) {
    lines.push(
      '',
      `Stop at +${summary.stopAt.delta}%. Past that the floor belongs to ${summary.handsOverTo} ` +
        `at ${Math.round(summary.stopAt.floor).toLocaleString()}, and more ${summary.element} resistance moves it by nothing.`,
      `Worth buying: +${Math.round(summary.floorGain).toLocaleString()} to the lowest resisted max hit.`
    );
  } else if (summary.cappedAt !== undefined) {
    lines.push(
      '',
      `Stop at +${summary.lastImprovingDelta ?? 0}%: ${summary.element} resistance caps at ${summary.cappedAt}% ` +
        'and every point past the cap is credited as zero.',
      `Worth buying: +${Math.round(summary.floorGain).toLocaleString()} to the lowest resisted max hit.`
    );
  } else {
    lines.push(
      '',
      `${summary.element} is still the binding constraint across the whole sweep, so every point measured so far pays.`,
      `Measured gain: +${Math.round(summary.floorGain).toLocaleString()} to the lowest resisted max hit.`
    );
  }

  return lines.join('\n');
}

/**
 * Print the max hit per damage type, lowest first.
 *
 * Types sitting at the resistance cap print identical numbers on purpose: the
 * max hit uses the capped resistance, so overcap is worth exactly nothing here.
 */
function formatMaxHits(maxHits: MaxHitAnalysis): string {
  if (!maxHits.available || !maxHits.binding) {
    return '**Binding Constraint:** unavailable — PoB returned no *MaximumHitTaken stats for this build.\n\n';
  }

  const lines = ['**Binding Constraint — max hit taken, by damage type:**'];

  for (const entry of maxHits.entries) {
    const isBinding = entry === maxHits.binding;
    const ratio = isBinding
      ? '← BINDING, this is what kills you first'
      : `${(entry.maxHit / maxHits.binding.maxHit).toFixed(2)}x the floor`;
    const resistNote = entry.resist === undefined
      ? ''
      : ` [${entry.resist}% resist${Number(entry.overcap) > 0 ? `, +${entry.overcap}% overcap credited as nothing` : ''}]`;
    lines.push(
      `${isBinding ? '🚨' : '  '} ${entry.type.padEnd(9)} ${Math.round(entry.maxHit).toLocaleString().padStart(8)}${resistNote}  ${ratio}`
    );
  }

  const cappedElements = maxHits.entries.filter((entry) => entry.atCap).map((entry) => entry.type);
  if (cappedElements.length > 1) {
    lines.push(
      `Note: ${cappedElements.join(', ')} sit at the resistance cap, so their max hits tie. Buying more of a capped resistance moves this table by zero.`
    );
  }

  return `${lines.join('\n')}\n\n`;
}

/**
 * Format defensive analysis as readable text
 */
export function formatDefensiveAnalysis(analysis: DefensiveAnalysis): string {
  let output = '=== Defensive Analysis ===\n\n';

  const scoreEmoji: Record<string, string> = {
    excellent: '✅',
    good: '✓',
    fair: '⚠️',
    poor: '⚠️',
    critical: '🚨',
  };
  output += `Overall: ${scoreEmoji[analysis.overallScore]} ${analysis.overallScore.toUpperCase()}\n`;
  output += `EHP: ${analysis.lifePool.ehp.toLocaleString()} (averaged across damage types — see the binding constraint below before ranking anything)\n\n`;

  output += formatMaxHits(analysis.maxHits);

  // Defensive Layers summary
  output += `**Defensive Layers: ${analysis.defensiveLayerCount}/3**\n`;
  for (const line of analysis.defensiveLayerSummary) {
    output += `  ${line}\n`;
  }
  output += '\n';

  // Resistances
  output += '**Resistances:**\n';
  const resistIcon = (status: string) => (status === 'capped' || status === 'overcapped' ? '✓' : '✗');
  output += `${resistIcon(analysis.resistances.fire.status)} Fire: ${analysis.resistances.fire.value}%\n`;
  output += `${resistIcon(analysis.resistances.cold.status)} Cold: ${analysis.resistances.cold.value}%\n`;
  output += `${resistIcon(analysis.resistances.lightning.status)} Lightning: ${analysis.resistances.lightning.value}%\n`;
  output += `  Chaos: ${analysis.resistances.chaos.value}% (${analysis.resistances.chaos.status})\n\n`;

  // Life Pool
  output += '**Life Pool:**\n';
  output += `Life: ${analysis.lifePool.life.toLocaleString()}\n`;
  if (analysis.lifePool.energyShield > 0) {
    output += `Energy Shield: ${analysis.lifePool.energyShield.toLocaleString()}\n`;
  }
  output += `Total: ${analysis.lifePool.total.toLocaleString()} (${analysis.lifePool.status})\n`;
  output += `Spirit: ${analysis.spirit.total} (reserved ${analysis.spirit.reserved}, unreserved ${analysis.spirit.unreserved}) — ${analysis.spirit.status}\n\n`;

  // Avoidance
  output += '**Avoidance Layer:**\n';
  if (analysis.avoidance.evadeChance > 0) {
    output += `  Evasion: ${analysis.avoidance.evasionRating.toLocaleString()} (${analysis.avoidance.evadeChance}% evade)\n`;
  }
  if (analysis.avoidance.deflectChance > 0) {
    output += `  Deflect: ${analysis.avoidance.deflectChance}%\n`;
  }
  if (analysis.avoidance.effectiveBlockChance > 0) {
    output += `  Block: ${analysis.avoidance.effectiveBlockChance}% (cap ${analysis.avoidance.blockChanceMax}%)\n`;
  }
  if (!analysis.avoidance.hasSignificantAvoidance) {
    output += `  ⚠ No significant avoidance — all hits land at full effect\n`;
  }
  output += '\n';

  // Mitigation
  output += '**Mitigation Layer:**\n';
  output += `Armour: ${analysis.mitigation.armour.value.toLocaleString()} — ${analysis.mitigation.armour.effectiveness}\n`;
  if (analysis.mitigation.enduranceCharges > 0) {
    output += `Endurance Charges: ${analysis.mitigation.enduranceCharges}\n`;
  }
  output += `Block: ${analysis.mitigation.block.value}% — ${analysis.mitigation.block.effectiveness}\n`;
  if (analysis.mitigation.spellBlock.value > 0) {
    output += `Spell Block: ${analysis.mitigation.spellBlock.value}% — ${analysis.mitigation.spellBlock.effectiveness}\n`;
  }
  output += `Overall: ${analysis.mitigation.overall}\n\n`;

  // Recovery (Sustain)
  output += '**Recovery Layer:**\n';
  output += `Life Regen: ${analysis.sustain.lifeRegen.value.toFixed(1)}/s (${analysis.sustain.lifeRegen.percentOfMax.toFixed(1)}% of max) — ${analysis.sustain.lifeRegen.status}\n`;
  if (analysis.sustain.hasLeech) {
    output += `Life Leech: active\n`;
  }
  if (analysis.sustain.esRecharge.value > 0) {
    output += `ES Recharge: ${analysis.sustain.esRecharge.value}/s — ${analysis.sustain.esRecharge.status}\n`;
  }
  output += `Overall: ${analysis.sustain.overall}\n\n`;

  // Recommendations
  if (analysis.recommendations.length > 0) {
    output += '**Recommendations:**\n\n';
    for (let i = 0; i < analysis.recommendations.length; i++) {
      const rec = analysis.recommendations[i];
      const priorityIcon: Record<string, string> = {
        critical: '🚨',
        high: '⚠️',
        medium: '○',
        low: '·',
      };
      output += `${i + 1}. ${priorityIcon[rec.priority]} [${rec.priority.toUpperCase()}] ${rec.issue}\n`;
      for (const solution of rec.solutions) {
        output += `   → ${solution}\n`;
      }
      if (rec.impact) {
        output += `   Impact: ${rec.impact}\n`;
      }
      output += '\n';
    }
  } else {
    output += '**No critical issues found!** Defenses look solid.\n';
  }

  return output;
}
