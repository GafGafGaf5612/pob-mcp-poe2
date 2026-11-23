import type { PoBBuild, BuildValidation, ValidationIssue, FlaskAnalysis } from "../types.js";

/**
 * Stats view consumed by the validators: Lua bridge's flat stat object
 * (values may arrive as numbers or numeric strings) or the Map extracted
 * from XML `<PlayerStat>` entries. `statValue`/`getResist` are the only
 * accessors and they normalise the numeric-string case.
 */
type ValidationStats = Record<string, unknown> | Map<string, number>;

/** Numeric value of a stat, or null when absent or non-numeric. */
function statValue(stats: ValidationStats, key: string): number | null {
  const raw = stats instanceof Map ? stats.get(key) : (stats as Record<string, unknown>)[key];
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export class ValidationService {
  /**
   * Validate a complete build and return all issues found
   *
   * @param build - Build data from XML
   * @param flaskAnalysis - Flask analysis (optional)
   * @param luaStats - Stats from Lua bridge (optional, more accurate)
   */
  validateBuild(
    build: PoBBuild,
    flaskAnalysis: FlaskAnalysis | null = null,
    luaStats?: ValidationStats
  ): BuildValidation {
    const criticalIssues: ValidationIssue[] = [];
    const warnings: ValidationIssue[] = [];
    const recommendations: ValidationIssue[] = [];

    // Prefer Lua stats, fall back to XML stats
    const stats = luaStats || this.extractStats(build);

    // Run validation rules
    this.validateResistances(stats, criticalIssues, warnings);
    this.validateDefenses(stats, build, criticalIssues, warnings);
    this.validateMana(stats, criticalIssues, warnings, recommendations);
    this.validateAccuracy(stats, criticalIssues, warnings);
    this.validateImmunities(flaskAnalysis, warnings, recommendations);
    this.validateDefensiveLayers(stats, warnings, recommendations);

    // Calculate overall score
    const overallScore = this.calculateScore(criticalIssues, warnings, recommendations);
    const isValid = criticalIssues.length === 0;

    // Generate summary
    const summary = this.generateSummary(overallScore);

    return {
      isValid,
      overallScore,
      criticalIssues,
      warnings,
      recommendations,
      summary,
    };
  }

  private extractStats(build: PoBBuild): Map<string, number> {
    const stats = new Map<string, number>();

    if (!build.Build?.PlayerStat) {
      return stats;
    }

    const statArray = Array.isArray(build.Build.PlayerStat)
      ? build.Build.PlayerStat
      : [build.Build.PlayerStat];

    for (const stat of statArray) {
      const value = parseFloat(stat.value);
      if (!isNaN(value)) {
        stats.set(stat.stat, value);
      }
    }

    return stats;
  }

  private validateResistances(
    stats: ValidationStats,
    criticalIssues: ValidationIssue[],
    warnings: ValidationIssue[]
  ): void {
    // Get resist value (works with both Lua stats object and Map from XML).
    // Returns null when the stat is absent so callers can skip checks rather
    // than treating a missing stat as 0% (which would be a false positive).
    const getResist = (key: string): number | null => statValue(stats, key);

    const resistCap = 75;
    const resistances = [
      { key: 'FireResist', name: 'Fire' },
      { key: 'ColdResist', name: 'Cold' },
      { key: 'LightningResist', name: 'Lightning' },
      { key: 'ChaosResist', name: 'Chaos' },
    ];

    for (const { key, name } of resistances) {
      const value = getResist(key);
      if (value == null) continue; // stat unavailable — skip rather than false-positive

      // PoB2 exports the deficit to the raised cap; use it when present.
      const exportedMissing = getResist(`Missing${name}Resist`);
      const missing = exportedMissing != null && exportedMissing > 0
        ? exportedMissing
        : Math.max(0, resistCap - value);

      if (key !== 'ChaosResist' && missing > 0) {
        criticalIssues.push(this.createResistIssue(name, value, value + missing));
      } else if (key === 'ChaosResist') {
        if (value < -30) {
          criticalIssues.push(this.createChaosResistWarning(value, 'critical'));
        } else if (value < 0) {
          warnings.push(this.createChaosResistWarning(value, 'warning'));
        } else if (missing > 0) {
          warnings.push({
            severity: 'warning',
            category: 'resistances',
            title: 'Chaos Resistance Below Cap',
            description: `Chaos resistance is ${value}% (${missing}% below the cap).`,
            currentValue: value,
            recommendedValue: value + missing,
            suggestions: [
              'Add chaos resistance on gear or rune sockets',
              'Consider chaos resistance notables on the tree',
            ],
            location: 'Gear',
          });
        }
      }
    }
  }

  private createResistIssue(name: string, current: number, cap: number): ValidationIssue {
    return {
      severity: 'critical',
      category: 'resistances',
      title: `${name} Resistance Too Low`,
      description: `${name} resistance is ${current}%. You need ${cap}% for endgame content.`,
      currentValue: current,
      recommendedValue: cap,
      suggestions: [
        `Add +${Math.max(0, cap - current).toFixed(1)}% ${name} resistance on gear or rune sockets`,
        `Use ${name.toLowerCase()} resistance charms or flasks if available`,
        `Allocate resistance nodes on the passive tree`,
        `Upgrade jewelry pieces - rings and amulets can have high resistance rolls`,
      ],
      location: 'Gear',
    };
  }

  private createChaosResistWarning(value: number, severity: 'critical' | 'warning'): ValidationIssue {
    const isCritical = severity === 'critical';
    return {
      severity,
      category: 'resistances',
      title: isCritical ? 'Chaos Resistance Critically Low' : 'Negative Chaos Resistance',
      description: isCritical
        ? `Chaos resistance is ${value}%. This is dangerously low — chaos damage bypasses energy shield and will kill you quickly in endgame content.`
        : `Chaos resistance is ${value}%. Negative chaos resist makes you take more chaos damage.`,
      currentValue: value,
      recommendedValue: isCritical ? 20 : 0,
      suggestions: [
        `Add chaos resistance on gear or rune sockets`,
        `Consider chaos resistance notables on the tree`,
        ...(isCritical ? [`Prioritize this — at ${value}% you take ${Math.round((1 + Math.abs(value) / 100) * 100)}% of chaos damage`] : []),
      ],
      location: 'Gear',
    };
  }

  private validateDefenses(
    stats: ValidationStats,
    build: PoBBuild,
    criticalIssues: ValidationIssue[],
    warnings: ValidationIssue[]
  ): void {
    // Get defense stats (works with both Lua stats object and Map from XML)
    const getDefense = (key: string): number => statValue(stats, key) ?? 0;

    const life = getDefense('Life');
    const es = getDefense('EnergyShield');
    const level = parseInt(build.Build?.level || '0', 10);

    // Determine if this is a life or ES build
    const isESBuild = es > life;
    const effectiveHP = isESBuild ? es : life;

    const spirit = statValue(stats, 'Spirit');
    const spiritUnreserved = statValue(stats, 'SpiritUnreserved');
    if (spiritUnreserved != null && spiritUnreserved < 0) {
      criticalIssues.push({
        severity: 'critical',
        category: 'defenses',
        title: 'Spirit Over-Reserved',
        description: `Spirit is ${spirit ?? 'unknown'}, with ${spiritUnreserved} unreserved. At least one reservation cannot be paid.`,
        currentValue: spiritUnreserved,
        recommendedValue: 0,
        suggestions: [
          'Disable or replace the most expensive Spirit reservation',
          'Add Spirit on gear or the passive tree',
        ],
        location: 'Skills & Gear',
      });
    } else if (spiritUnreserved === 0) {
      warnings.push({
        severity: 'warning',
        category: 'defenses',
        title: 'Spirit Fully Reserved',
        description: 'Spirit is fully reserved; there is no room for another reservation.',
        currentValue: 0,
        recommendedValue: 10,
        suggestions: ['Leave a small Spirit buffer before adding another reservation'],
        location: 'Skills & Gear',
      });
    }

    // Expected HP by level (rough guidelines)
    let expectedHP = 3000; // Base expectation
    if (level >= 80) expectedHP = 4500;
    if (level >= 90) expectedHP = 5500;
    if (level >= 95) expectedHP = 6000;

    if (effectiveHP < expectedHP) {
      const hpType = isESBuild ? 'Energy Shield' : 'Life';
      const deficit = expectedHP - effectiveHP;

      criticalIssues.push({
        severity: 'critical',
        category: 'defenses',
        title: `${hpType} Pool Too Low`,
        description: `${hpType} is ${effectiveHP.toFixed(0)} at level ${level}. Expected at least ${expectedHP} for endgame content. You're ${deficit.toFixed(0)} ${hpType.toLowerCase()} short.`,
        currentValue: effectiveHP,
        recommendedValue: expectedHP,
        suggestions: isESBuild
          ? [
              `Increase %ES on gear (chest, focus)`,
              `Allocate more ES nodes on the passive tree`,
              `Upgrade your chest piece to a higher base ES armour`,
            ]
          : [
              `Look for nearby life nodes on the passive tree`,
              `Add +maximum life to jewelry (rings, amulets, belt)`,
              `Increase %maximum life from gear and tree`,
            ],
        location: isESBuild ? 'Gear & Tree' : 'Gear & Tree',
      });
    } else if (effectiveHP < expectedHP * 1.2) {
      // Within 20% of expected - give a warning
      const hpType = isESBuild ? 'Energy Shield' : 'Life';
      warnings.push({
        severity: 'warning',
        category: 'defenses',
        title: `${hpType} Pool Marginal`,
        description: `${hpType} is ${effectiveHP.toFixed(0)}. This is barely adequate for level ${level}. Consider increasing it for safety.`,
        currentValue: effectiveHP,
        recommendedValue: expectedHP * 1.2,
        suggestions: [
          `Add more ${hpType.toLowerCase()} to gear`,
          `Look for nearby ${hpType.toLowerCase()} nodes on the tree`,
        ],
        location: 'Gear & Tree',
      });
    }
  }

  private validateMana(
    stats: ValidationStats,
    criticalIssues: ValidationIssue[],
    warnings: ValidationIssue[],
    recommendations: ValidationIssue[]
  ): void {
    // Get mana stats (works with both Lua stats object and Map from XML)
    const getMana = (key: string): number => statValue(stats, key) ?? 0;

    const mana = getMana('Mana');
    const manaUnreserved = getMana('ManaUnreserved');
    const manaRegen = getMana('ManaRegen');

    // Skip if no mana data available
    if (mana === 0 && manaUnreserved === 0) {
      return;
    }

    // Check unreserved mana
    if (manaUnreserved < 50) {
      criticalIssues.push({
        severity: 'critical',
        category: 'mana',
        title: 'Insufficient Unreserved Mana',
        description: `Only ${manaUnreserved.toFixed(0)} unreserved mana. You need at least 50 to cast most skills.`,
        currentValue: manaUnreserved,
        recommendedValue: 100,
        suggestions: [
          'Reduce Spirit or mana reservation',
          'Reduce skill mana cost with support gems or gear',
          'Increase the mana pool or regeneration',
        ],
        location: 'Gear & Skills',
      });
    } else if (manaUnreserved < 100) {
      warnings.push({
        severity: 'warning',
        category: 'mana',
        title: 'Low Unreserved Mana',
        description: `${manaUnreserved.toFixed(0)} unreserved mana is low. You may struggle with mana-intensive skills.`,
        currentValue: manaUnreserved,
        recommendedValue: 150,
        suggestions: [
          'Reduce aura reservation slightly',
          'Add -mana cost crafts',
          'Consider increasing mana pool or regeneration',
        ],
        location: 'Gear & Skills',
      });
    }

    // Check mana regeneration for caster builds (if mana costs are significant)
    if (manaRegen > 0 && manaRegen < 50 && manaUnreserved > 100) {
      recommendations.push({
        severity: 'info',
        category: 'mana',
        title: 'Low Mana Regeneration',
        description: `${manaRegen.toFixed(1)} mana/s regeneration may be insufficient for sustained casting.`,
        currentValue: manaRegen,
        recommendedValue: 100,
        suggestions: [
          'Take mana regeneration nodes',
          'Add mana regeneration to gear',
          'Consider a mana flask for long fights',
        ],
        location: 'Gear & Tree',
      });
    }
  }

  private validateAccuracy(
    stats: ValidationStats,
    criticalIssues: ValidationIssue[],
    warnings: ValidationIssue[]
  ): void {
    // Get accuracy stats (works with both Lua stats object and Map from XML)
    const getAccuracy = (key: string): number => statValue(stats, key) ?? 0;

    const hitChance = getAccuracy('HitChance');
    const accuracy = getAccuracy('Accuracy');

    // Skip if no accuracy data (likely a spell build)
    if (hitChance === 0 && accuracy === 0) {
      return;
    }

    // Check hit chance for attack builds
    if (hitChance > 0) {
      if (hitChance < 85) {
        criticalIssues.push({
          severity: 'critical',
          category: 'accuracy',
          title: 'Very Low Hit Chance',
          description: `${hitChance.toFixed(1)}% chance to hit means you miss ${(100 - hitChance).toFixed(1)}% of attacks. This severely reduces your DPS.`,
          currentValue: hitChance,
          recommendedValue: 95,
          suggestions: [
            'Add accuracy to gear (gloves, helmet, jewelry)',
            'Enable Precision aura',
            'Allocate accuracy nodes on the passive tree',
            'Consider using a "Hits can\'t be Evaded" weapon',
          ],
          location: 'Gear & Tree',
        });
      } else if (hitChance < 90) {
        warnings.push({
          severity: 'warning',
          category: 'accuracy',
          title: 'Low Hit Chance',
          description: `${hitChance.toFixed(1)}% chance to hit is below the recommended 95%+.`,
          currentValue: hitChance,
          recommendedValue: 95,
          suggestions: [
            'Add more accuracy to gear',
            'Enable or level up Precision aura',
            'Allocate nearby accuracy nodes',
          ],
          location: 'Gear & Tree',
        });
      }
    }
  }

  private validateImmunities(
    flaskAnalysis: FlaskAnalysis | null,
    warnings: ValidationIssue[],
    recommendations: ValidationIssue[]
  ): void {
    if (!flaskAnalysis) {
      return;
    }

    // Check for critical immunities
    if (!flaskAnalysis.hasBleedImmunity) {
      warnings.push({
        severity: 'warning',
        category: 'immunities',
        title: 'No Bleed Immunity',
        description: 'You have no way to remove bleeding. This is dangerous as bleeds can kill you rapidly while moving.',
        suggestions: [
          `Add a bleed-removal suffix to a charm or flask`,
          `Check gear for bleed immunity`,
        ],
        location: 'Flasks',
      });
    }

    if (!flaskAnalysis.hasFreezeImmunity) {
      warnings.push({
        severity: 'warning',
        category: 'immunities',
        title: 'No Freeze Immunity',
        description: 'You have no freeze immunity. Getting frozen leaves you unable to act and is often fatal.',
        suggestions: [
          `Add a freeze-removal suffix to a charm or flask`,
          `Some items grant freeze immunity (e.g., unique boots)`,
        ],
        location: 'Flasks',
      });
    }

    // Poison immunity is less critical but still recommended
    if (!flaskAnalysis.hasPoisonImmunity) {
      recommendations.push({
        severity: 'info',
        category: 'immunities',
        title: 'Consider Poison Immunity',
        description: 'Poison immunity is useful for certain map mods and enemy types.',
        suggestions: [
          `Add a "of Curing" suffix to a utility flask`,
          `Poison immunity is less critical than freeze/bleed`,
        ],
        location: 'Flasks',
      });
    }
  }

  /**
   * Check that the build has at least 2 of 3 defensive layers:
   *   Avoidance (evasion, suppression, dodge, block)
   *   Mitigation (armour/PDR, endurance charges)
   *   Recovery (regen, leech)
   */
  private validateDefensiveLayers(
    stats: ValidationStats,
    warnings: ValidationIssue[],
    recommendations: ValidationIssue[]
  ): void {
    const getS = (key: string): number => statValue(stats, key) ?? 0;

    const evasion = getS('Evasion');
    const evadeChance = getS('EvadeChance') || getS('AverageEvadeChance');
    const deflectChance = getS('DeflectChance');
    const block = getS('EffectiveBlockChance') || getS('BlockChance');
    const armour = getS('Armour');
    const enduranceCharges = getS('EnduranceChargesMax');
    const lifeRegen = getS('LifeRegen');
    const life = getS('Life') || 1;
    const lifeRegenPct = (lifeRegen / life) * 100;
    const esRecharge = getS('ESRecharge');
    const lifeLeech = getS('LifeLeechGainRate');

    const hasAvoidance =
      evadeChance >= 30 || deflectChance >= 15 || block >= 30 || evasion >= 10000;
    const hasMitigation = armour >= 10000 || enduranceCharges >= 2;
    const hasRecovery = lifeRegenPct >= 1 || esRecharge >= 200 || lifeLeech > 0;

    const layerCount = [hasAvoidance, hasMitigation, hasRecovery].filter(Boolean).length;

    if (layerCount < 2) {
      warnings.push({
        severity: 'warning',
        category: 'defenses',
        title: `Only ${layerCount}/3 Defensive Layers Active`,
        description:
          'Exceptional builds layer avoidance + mitigation + recovery. ' +
          `Currently active: ${[
            hasAvoidance ? 'avoidance' : null,
            hasMitigation ? 'mitigation' : null,
            hasRecovery ? 'recovery' : null,
          ].filter(Boolean).join(', ') || 'none'}. ` +
          'A build relying on a single layer will die when that layer is bypassed.',
        suggestions: [
          !hasAvoidance ? 'Avoidance: evasion, deflection, or block on gear and tree' : 'Avoidance: ✓ active',
          !hasMitigation ? 'Mitigation: armour, endurance charges, or block' : 'Mitigation: ✓ active',
          !hasRecovery ? 'Recovery: life regen nodes, life leech, or gain-on-hit' : 'Recovery: ✓ active',
        ].filter((s) => !s.endsWith('✓ active')),
        location: 'Gear & Tree',
      });
    } else if (layerCount === 2) {
      recommendations.push({
        severity: 'info',
        category: 'defenses',
        title: '2/3 Defensive Layers Active',
        description:
          `Good — you have ${[
            hasAvoidance ? 'avoidance' : null,
            hasMitigation ? 'mitigation' : null,
            hasRecovery ? 'recovery' : null,
          ].filter(Boolean).join(' + ')}. ` +
          'Adding the third layer would make the build significantly more resilient.',
        suggestions: [
          !hasAvoidance ? 'Missing avoidance: consider evasion, deflection, or block' : '',
          !hasMitigation ? 'Missing mitigation: consider armour, endurance charges, or block' : '',
          !hasRecovery ? 'Missing recovery: consider life regen, leech, or gain-on-hit' : '',
        ].filter(Boolean),
        location: 'Gear & Tree',
      });
    }
  }

  /**
   * Check damage scaling quality (for informational purposes).
   * Flags builds that likely rely only on "increased" modifiers with no "more" multipliers.
   */
  private calculateScore(
    criticalIssues: ValidationIssue[],
    warnings: ValidationIssue[],
    recommendations: ValidationIssue[]
  ): number {
    // Start at 10 (perfect)
    let score = 10;

    // Each critical issue removes 3 points
    score -= criticalIssues.length * 3;

    // Each warning removes 1 point
    score -= warnings.length * 1;

    // Each recommendation removes 0.25 points
    score -= recommendations.length * 0.25;

    // Clamp to 0-10
    return Math.max(0, Math.min(10, score));
  }

  private generateSummary(
    score: number
  ): string {
    if (score >= 9) {
      return 'Build is in excellent shape! Only minor improvements possible.';
    } else if (score >= 7) {
      return 'Build is solid but has some issues to address.';
    } else if (score >= 5) {
      return 'Build has notable problems that should be fixed before endgame content.';
    } else if (score >= 3) {
      return 'Build has serious issues that will make it struggle in maps.';
    } else {
      return 'Build has critical problems that must be fixed. It is not viable for endgame in its current state.';
    }
  }

  /**
   * Format validation results for display
   */
  formatValidation(validation: BuildValidation): string {
    let output = '=== Build Validation Report ===\n\n';

    output += `Overall Score: ${validation.overallScore.toFixed(1)}/10\n`;
    output += `Status: ${validation.summary}\n\n`;

    // Critical Issues
    if (validation.criticalIssues.length > 0) {
      output += `=== Critical Issues (${validation.criticalIssues.length}) ===\n`;
      for (const issue of validation.criticalIssues) {
        output += this.formatIssue(issue, '❌');
      }
      output += '\n';
    }

    // Warnings
    if (validation.warnings.length > 0) {
      output += `=== Warnings (${validation.warnings.length}) ===\n`;
      for (const issue of validation.warnings) {
        output += this.formatIssue(issue, '⚠️');
      }
      output += '\n';
    }

    // Recommendations
    if (validation.recommendations.length > 0) {
      output += `=== Recommendations (${validation.recommendations.length}) ===\n`;
      for (const issue of validation.recommendations) {
        output += this.formatIssue(issue, '💡');
      }
      output += '\n';
    }

    if (validation.isValid && validation.warnings.length === 0 && validation.recommendations.length === 0) {
      output += '✅ No issues found! Build looks great!\n';
    }

    return output;
  }

  private formatIssue(issue: ValidationIssue, icon: string): string {
    let output = `\n${icon} ${issue.title}\n`;
    output += `   ${issue.description}\n`;

    if (issue.currentValue !== undefined && issue.recommendedValue !== undefined) {
      output += `   Current: ${issue.currentValue} | Recommended: ${issue.recommendedValue}\n`;
    }

    if (issue.suggestions.length > 0) {
      output += `   Suggestions:\n`;
      for (const suggestion of issue.suggestions) {
        output += `   → ${suggestion}\n`;
      }
    }

    return output;
  }
}
