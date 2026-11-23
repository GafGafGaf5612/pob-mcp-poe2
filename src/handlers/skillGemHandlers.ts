import type { BuildService } from "../services/buildService.js";
import type { PoBBuild, PoBGem } from "../types.js";
import type { SkillGemService } from "../services/skillGemService.js";
import { toFiniteNumber, type PoBLuaApiClient, type SocketGroupEntry } from "../pobLuaBridge.js";
import { wrapHandler } from "../utils/errorHandling.js";
import { loadBuildIfDifferent } from "../utils/namedBuild.js";
import { notSupported } from "../utils/notSupported.js";

interface SkillGemHandlerContext {
  buildService: BuildService;
  skillGemService: SkillGemService;
  pobDirectory?: string;
  getLuaClient?: () => PoBLuaApiClient | null;
  ensureLuaClient?: () => Promise<void>;
}

interface MeasuredSupport {
  gem: string;
  replaces?: string;
  tags: string[];
  dpsBefore: number;
  dpsAfter: number;
  delta: number;
}

function outputDps(output: Record<string, unknown> | undefined): number {
  return toFiniteNumber(output?.CombinedDPS) ?? toFiniteNumber(output?.TotalDPS) ?? 0;
}

function formatDpsChange(before: number, after: number): string {
  if (before === 0) return `${Math.round(before)} → ${Math.round(after)} (baseline 0)`;
  const pct = ((after - before) / before) * 100;
  return `${Math.round(before)} → ${Math.round(after)} (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%)`;
}

/**
 * Measure compatible supports by swapping them into the real socket group with
 * `simulate_gems`; the Lua action restores the group, so the loaded build is
 * unchanged even when a candidate fails.
 */
async function measureSupportSuggestions(
  context: SkillGemHandlerContext,
  buildName: string,
  skillIndex: number,
  count: number,
): Promise<MeasuredSupport[] | null> {
  const luaClient = context.getLuaClient?.();
  if (!luaClient || !context.ensureLuaClient) return null;
  await context.ensureLuaClient();

  // Keep the live build when it is already the requested one: reloading the
  // on-disk XML would discard unsaved items/nodes the user just added.
  if (context.pobDirectory) {
    await loadBuildIfDifferent(luaClient, buildName, context.pobDirectory);
  } else {
    const xml = await context.buildService.readBuildXml(buildName);
    await luaClient.loadBuildXml(xml, buildName);
  }

  const skillData = await luaClient.getSkills();
  const groups = (skillData.groups ?? []) as SocketGroupEntry[];
  const group = groups[skillIndex] ?? groups[0];
  const names = (group?.gems ?? [])
    .map((gem) => (typeof gem === "string" ? gem : String(gem.name ?? "")))
    .filter(Boolean);
  const active = names[0];
  if (!active) return [];

  const supports = names.slice(1);
  const candidates = context.skillGemService
    .getCompatibleSupportNames(active, names)
    .slice(0, 16);
  const measured: MeasuredSupport[] = [];
  for (const gem of candidates) {
    const replaces = supports.length >= 5 ? names[names.length - 1] : undefined;
    const next = replaces ? [...names.slice(0, names.length - 1), gem] : [...names, gem];
    try {
      const { base, output } = await luaClient.simulateGems({ groupIndex: group?.index ?? skillIndex + 1, gems: next });
      const dpsBefore = outputDps(base as unknown as Record<string, unknown>);
      const dpsAfter = outputDps(output as unknown as Record<string, unknown>);
      if (dpsAfter <= dpsBefore) continue;
      measured.push({
        gem,
        replaces,
        tags: context.skillGemService.getGemInfo(gem)?.tags ?? [],
        dpsBefore,
        dpsAfter,
        delta: dpsAfter - dpsBefore,
      });
    } catch {
      // An incompatible or unknown gem is simply not a suggestion.
    }
  }
  return measured.sort((a, b) => b.delta - a.delta).slice(0, count);
}

/**
 * Handle analyze_skill_links tool call
 */
export async function handleAnalyzeSkillLinks(
  context: SkillGemHandlerContext,
  args?: { build_name?: string; skill_index?: number }
) {
  return wrapHandler('analyze skill links', async () => {
  const { buildService, skillGemService } = context;

  if (!args?.build_name) {
    throw new Error("build_name is required");
  }

  const buildData = await buildService.readBuild(args.build_name);
  const skillIndex = args.skill_index || 0;

  const analysis = skillGemService.analyzeSkillLinks(buildData, skillIndex);

  // Format output
  const outputLines: string[] = [
    `=== Skill Analysis: ${analysis.activeSkill.name} ===`,
    '',
    `Active Skill: ${analysis.activeSkill.name} (Level ${analysis.activeSkill.level}/${analysis.activeSkill.quality})`,
    `Tags: ${analysis.activeSkill.tags.join(", ")}`,
    `Archetype: ${analysis.archetype}`,
    '',
    `=== Support Gems (${analysis.linkCount} gems in group) ===`,
  ];

  for (let i = 0; i < analysis.supports.length; i++) {
    const support = analysis.supports[i];
    const symbol = support.rating === "excellent" ? "✓" : support.rating === "poor" ? "✗" : "⚠";

    outputLines.push(`${i + 1}. ${symbol} ${support.name} (${support.level}/${support.quality}) - ${
      support.rating.charAt(0).toUpperCase() + support.rating.slice(1)
    }`);

    if (support.issues && support.issues.length > 0) {
      for (const issue of support.issues) {
        outputLines.push(`   ⚠ ${issue}`);
      }
    }

    if (support.recommendations && support.recommendations.length > 0) {
      for (const rec of support.recommendations) {
        outputLines.push(`   → ${rec}`);
      }
    }
  }

  if (analysis.issues.length > 0) {
    outputLines.push('', '=== Issues Detected ===');
    for (const issue of analysis.issues) {
      outputLines.push(`⚠ ${issue}`);
    }
  }

  outputLines.push(`\n=== Archetype Match: ${Math.round(analysis.archetypeMatch)}% ===`);
  if (analysis.archetypeMatch >= 80) {
    outputLines.push(`Strong alignment with "${analysis.archetype}" archetype`);
  } else if (analysis.archetypeMatch >= 60) {
    outputLines.push(`Moderate alignment with "${analysis.archetype}" archetype`);
  } else {
    outputLines.push(`Weak alignment with "${analysis.archetype}" archetype - consider reviewing gem choices`);
  }

  outputLines.push('', '💡 Use suggest_support_gems to see recommended improvements');
  const output = outputLines.join('\n');

  return {
    content: [
      {
        type: "text" as const,
        text: output,
      },
    ],
  };
  });
}

/**
 * Handle suggest_support_gems tool call
 */
export async function handleSuggestSupportGems(
  context: SkillGemHandlerContext,
  args?: {
    build_name?: string;
    skill_index?: number;
    count?: number;
    include_exceptional?: boolean;
    budget?: "league_start" | "mid_league" | "endgame";
  }
) {
  return wrapHandler('suggest support gems', async () => {
  const { buildService, skillGemService } = context;

  if (!args?.build_name) {
    throw new Error("build_name is required");
  }

  const buildData = await buildService.readBuild(args.build_name);
  const skillIndex = args.skill_index || 0;

  const suggestions = skillGemService.suggestSupportGems(buildData, skillIndex, {
    count: args.count,
    includeExceptional: args.include_exceptional,
    budget: args.budget,
  });

  // Get current analysis for context
  const analysis = skillGemService.analyzeSkillLinks(buildData, skillIndex);

  // PoE2 has no links: a socket group has support slots. Measure every
  // compatible candidate on the real group and rank by the engine's delta.
  const measured = await measureSupportSuggestions(
    context,
    args.build_name,
    skillIndex,
    args.count ?? 5,
  );
  if (measured) {
    const measuredLines: string[] = [
      `=== Measured Support Gems for ${analysis.activeSkill.name} ===`,
      '',
      `Compatible supports are filtered by PoE2 tags; each DPS value is measured by swapping it into the group and restored afterwards.`,
      '',
    ];
    if (measured.length === 0) {
      measuredLines.push('No compatible support changed DPS on this build.');
    } else {
      for (let i = 0; i < measured.length; i++) {
        const entry = measured[i];
        measuredLines.push(`${i + 1}. ${entry.gem}`);
        if (entry.replaces) measuredLines.push(`   Replaces: ${entry.replaces}`);
        if (entry.tags.length > 0) measuredLines.push(`   Tags: ${entry.tags.filter((tag) => tag !== 'support').join(', ')}`);
        measuredLines.push(`   DPS: ${formatDpsChange(entry.dpsBefore, entry.dpsAfter)}`);
        measuredLines.push('');
      }
    }
    return {
      content: [{ type: "text" as const, text: measuredLines.join('\n') }],
    };
  }

  // Format output
  const outputLines: string[] = [
    `=== Support Gem Recommendations for ${analysis.activeSkill.name} ===`,
    '',
  ];

  if (suggestions.length === 0) {
    outputLines.push('No recommendations found. Your current setup appears optimal!');
    return {
      content: [
        {
          type: "text" as const,
          text: outputLines.join('\n'),
        },
      ],
    };
  }

  outputLines.push(`Top ${suggestions.length} Recommendations:`, '');

  for (let i = 0; i < suggestions.length; i++) {
    const suggestion = suggestions[i];

    outputLines.push(`${i + 1}. ${suggestion.gem}`);
    if (suggestion.replaces) {
      outputLines.push(`   Replaces: ${suggestion.replaces}`);
    }
    outputLines.push(`   Est. DPS Increase: +${suggestion.dpsIncrease.toFixed(1)}%`);
    outputLines.push(`   Why: ${suggestion.reasoning}`);
    outputLines.push(`   Cost: ${suggestion.cost}`);

    if (suggestion.requires && suggestion.requires.length > 0) {
      outputLines.push(`   Requires: ${suggestion.requires.join(", ")}`);
    }

    if (suggestion.conflicts && suggestion.conflicts.length > 0) {
      outputLines.push(`   ⚠ Conflicts: ${suggestion.conflicts.join(", ")}`);
    }

    outputLines.push('');
  }

  // Add budget-specific recommendations
  const budget = args.budget || "endgame";
  const bestBudget = suggestions.find((s) => s.cost.includes("Chaos"));
  const bestEndgame = suggestions.find((s) => s.dpsIncrease === Math.max(...suggestions.map((s) => s.dpsIncrease)));

  if (bestBudget && budget === "endgame") {
    outputLines.push(`💡 Best Bang-for-Buck: ${bestBudget.gem} (+${bestBudget.dpsIncrease.toFixed(1)}% for ${bestBudget.cost})`);
  }
  if (bestEndgame) {
    outputLines.push(`💡 ${budget === "endgame" ? "Endgame" : "Best"} Priority: ${bestEndgame.gem} (+${bestEndgame.dpsIncrease.toFixed(1)}%)`);
  }
  const output = outputLines.join('\n');

  return {
    content: [
      {
        type: "text" as const,
        text: output,
      },
    ],
  };
  });
}

/**
 * Handle compare_gem_setups tool call
 */
export async function handleCompareGemSetups(
  context: SkillGemHandlerContext,
  args: {
    build_name: string;
    skill_index?: number;
    setups: Array<{ name: string; gems: string[] }>;
  }
) {
  const { buildService } = context;

  if (!args.build_name) {
    throw new Error("build_name is required");
  }

  if (!args.setups || args.setups.length < 2) {
    throw new Error("At least 2 setups are required for comparison");
  }

  const buildData = await buildService.readBuild(args.build_name);

  // Get active skill name for context
  const skills = extractSkills(buildData);
  const skillIndex = args.skill_index || 0;
  const activeSkillName = skills[skillIndex]?.gems[0]?.nameSpec || "Unknown Skill";

  const luaClient = context.getLuaClient?.();
  if (luaClient && context.ensureLuaClient) {
    await context.ensureLuaClient();
    if (context.pobDirectory) {
      await loadBuildIfDifferent(luaClient, args.build_name, context.pobDirectory);
    } else {
      await luaClient.loadBuildXml(await buildService.readBuildXml(args.build_name), args.build_name);
    }
    const liveGroups = (await luaClient.getSkills()).groups ?? [];
    const liveGroup = liveGroups[skillIndex] ?? liveGroups[0];
    const lines: string[] = [
      `=== Measured Gem Setups for ${activeSkillName} ===`,
      '',
      `Each setup is calculated on the loaded build, then the original gem group is restored.`,
      '',
    ];
    for (const setup of args.setups) {
      try {
        const { base, output } = await luaClient.simulateGems({
          groupIndex: liveGroup?.index ?? skillIndex + 1,
          gems: setup.gems,
        });
        const before = outputDps(base as unknown as Record<string, unknown>);
        const after = outputDps(output as unknown as Record<string, unknown>);
        lines.push(`**${setup.name}** (${setup.gems.length} gems)`);
        lines.push(`  Gems: ${setup.gems.join(', ')}`);
        lines.push(`  DPS: ${formatDpsChange(before, after)}`);
        lines.push('');
      } catch (error) {
        lines.push(`**${setup.name}** — could not be measured: ${error instanceof Error ? error.message : String(error)}`);
        lines.push('');
      }
    }
    return { content: [{ type: "text" as const, text: lines.join('\n') }] };
  }

  const outputLines: string[] = [
    `=== Gem Setup Comparison for ${activeSkillName} ===`,
    '',
    'NOTE: Live DPS simulation per-setup is not yet supported (gem-swap requires PoB API extension).',
    'Showing structural analysis of each setup.',
    '',
  ];

  // Known "more" multiplier support gems
  const MORE_MULTIPLIERS = new Set([
    'Controlled Destruction', 'Elemental Focus', 'Concentrated Effect',
    'Multistrike', 'Faster Attacks', 'Faster Casting', 'Spell Echo',
    'Brutality', 'Void Manipulation', 'Swift Affliction', 'Efficacy',
    'Empower', 'Intensify', 'Infused Channelling', 'Close Combat',
    'Exceptional Controlled Destruction', 'Exceptional Elemental Focus',
    'Exceptional Void Manipulation', 'Exceptional Brutality',
    'Exceptional Swift Affliction', 'Exceptional Efficacy',
  ]);
  const PENETRATION_GEMS = new Set([
    'Fire Penetration', 'Cold Penetration', 'Lightning Penetration',
    'Combustion', 'Energy Leech', 'Ice Bite',
    'Exceptional Fire Penetration', 'Exceptional Cold Penetration', 'Exceptional Lightning Penetration',
  ]);

  for (let i = 0; i < args.setups.length; i++) {
    const setup = args.setups[i];
    const letter = String.fromCharCode(65 + i);
    const moreCount = setup.gems.filter(g => MORE_MULTIPLIERS.has(g)).length;
    const hasPen = setup.gems.some(g => PENETRATION_GEMS.has(g));

    outputLines.push(`Setup ${letter}: "${setup.name}"`);
    outputLines.push(`  Gems (${setup.gems.length} gems): ${setup.gems.join(", ")}`);
    let moreLine = `  "More" multipliers: ${moreCount}`;
    if (setup.gems.length >= 5 && moreCount < 2) moreLine += ` ⚠ (low for a ${setup.gems.length}-gem setup)`;
    outputLines.push(moreLine);
    let penLine = `  Penetration: ${hasPen ? 'Yes' : 'None'}`;
    if (!hasPen) penLine += ` ⚠`;
    outputLines.push(penLine, '');
  }

  outputLines.push('=== Note ===');
  outputLines.push('For accurate DPS comparison, use add_gem + lua_get_stats to manually test each setup.');
  const output = outputLines.join('\n');

  return {
    content: [
      {
        type: "text" as const,
        text: output,
      },
    ],
  };
}

/**
 * Handle validate_gem_quality tool call
 */
export async function handleValidateGemQuality(
  context: SkillGemHandlerContext,
  args?: { build_name?: string; include_corrupted?: boolean }
) {
  const { buildService, skillGemService } = context;

  if (!args?.build_name) {
    throw new Error("build_name is required");
  }

  const buildData = await buildService.readBuild(args.build_name);

  const validation = skillGemService.validateGemQuality(buildData, {
    includeCorrupted: args.include_corrupted,
  });

  // Format output
  const outputLines: string[] = ['=== Gem Quality Validation ===', ''];

  if (validation.needsQuality.length > 0) {
    outputLines.push(`⚠ ${validation.needsQuality.length} gem(s) need quality improvement:`);
    for (let i = 0; i < validation.needsQuality.length; i++) {
      const gem = validation.needsQuality[i];
      outputLines.push(`${i + 1}. ${gem.gem}: ${gem.current} → ${gem.recommended} (Impact: ${gem.impact})`);
    }
    outputLines.push('');
  } else {
    outputLines.push('✓ All gems have quality 20', '');
  }

  if (validation.exceptionalUpgrades.length > 0) {
    outputLines.push('⭐ Exceptional Gem Upgrades Available:');
    for (let i = 0; i < validation.exceptionalUpgrades.length; i++) {
      const upgrade = validation.exceptionalUpgrades[i];
      outputLines.push(`${i + 1}. ${upgrade.gem} → ${upgrade.exceptional}`);
      outputLines.push(`   Est. DPS Gain: ${upgrade.dpsGain}`);
    }
    outputLines.push('');
  }

  if (validation.corruptionTargets && validation.corruptionTargets.length > 0) {
    outputLines.push('💎 Corruption Opportunities:');
    for (let i = 0; i < validation.corruptionTargets.length; i++) {
      const target = validation.corruptionTargets[i];
      outputLines.push(`${i + 1}. ${target.gem} (current) → ${target.target} (corrupted)`);
      outputLines.push(`   Risk: ${target.risk}`);
    }
    outputLines.push('');
  }

  if (validation.needsQuality.length > 0) {
    const highPriority = validation.needsQuality.find((g) => g.impact === "High");
    if (highPriority) {
      outputLines.push(`💡 Priority: Quality your ${highPriority.gem} first (highest impact)`);
    }
  } else if (validation.exceptionalUpgrades.length > 0) {
    outputLines.push('💡 Consider Exceptional gem upgrades for significant DPS improvements');
  } else {
    outputLines.push('🎉 Your gems are fully optimized!');
  }
  const output = outputLines.join('\n');

  return {
    content: [
      {
        type: "text" as const,
        text: output,
      },
    ],
  };
}

/**
 * Handle find_optimal_links tool call
 */
export async function handleFindOptimalLinks(
  context: SkillGemHandlerContext,
  args: {
    build_name: string;
    skill_index?: number;
    link_count: number;
    budget?: "league_start" | "mid_league" | "endgame";
  }
) {
  const { buildService, skillGemService } = context;

  if (!args.build_name) {
    throw new Error("build_name is required");
  }

  if (!args.link_count || args.link_count < 4 || args.link_count > 6) {
    throw new Error("link_count must be between 4 and 6");
  }

  const buildData = await buildService.readBuild(args.build_name);
  const skillIndex = args.skill_index || 0;

  const analysis = skillGemService.analyzeSkillLinks(buildData, skillIndex);
  const measured = await measureSupportSuggestions(context, args.build_name, skillIndex, args.link_count - 1);
  if (measured) {
    const lines: string[] = [
      `=== Optimal ${args.link_count}-Gem Setup for ${analysis.activeSkill.name} ===`,
      '',
      `PoE2 socket group: 1 active gem + ${args.link_count - 1} support slot(s).`,
      'Supports are ranked by measured DPS on the loaded build; the group is restored after every swap.',
      '',
    ];
    if (measured.length === 0) {
      lines.push('No compatible support changed DPS on this build.');
    } else {
      for (let i = 0; i < measured.length; i++) {
        const entry = measured[i];
        lines.push(`${i + 1}. ${entry.gem}` + (entry.replaces ? ` (replace ${entry.replaces})` : ''));
        lines.push(`   DPS: ${formatDpsChange(entry.dpsBefore, entry.dpsAfter)}`);
      }
    }
    return { content: [{ type: "text" as const, text: lines.join('\n') }] };
  }

  const suggestions = skillGemService.suggestSupportGems(buildData, skillIndex, {
    count: args.link_count - 1, // Subtract 1 for active skill
    includeExceptional: args.budget !== "league_start",
    budget: args.budget,
  });

  const budget = args.budget || "endgame";

  // Format output
  const outputLines: string[] = [
    `=== Optimal ${args.link_count}-Gem Setup for ${analysis.activeSkill.name} ===`,
    '',
    `Budget: ${budget.replace("_", " ").replace(/\b\w/g, (l) => l.toUpperCase())}`,
    '',
    '🏆 Optimal Setup:',
    `1. ${analysis.activeSkill.name} (${analysis.activeSkill.level}/${analysis.activeSkill.quality})`,
  ];

  for (let i = 0; i < Math.min(suggestions.length, args.link_count - 1); i++) {
    outputLines.push(`${i + 2}. ${suggestions[i].gem}`);
  }

  outputLines.push('', '=== Upgrade Path ===', '');

  let cumulativeDPS = 0;
  for (let i = 0; i < Math.min(suggestions.length, args.link_count - 1); i++) {
    const suggestion = suggestions[i];
    cumulativeDPS += suggestion.dpsIncrease;

    let stepLine = `Step ${i + 1}: Add ${suggestion.gem}`;
    if (suggestion.replaces) {
      stepLine += ` (replace ${suggestion.replaces})`;
    }
    outputLines.push(stepLine);
    outputLines.push(`Cost: ${suggestion.cost}`);
    outputLines.push(`Est. DPS Increase: +${suggestion.dpsIncrease.toFixed(1)}%`);
    outputLines.push('');
  }

  outputLines.push('=== Summary ===');
  outputLines.push(`Total Est. DPS Increase: +${cumulativeDPS.toFixed(1)}%`);

  if (budget === "league_start") {
    outputLines.push('', '💡 League start setup focuses on easily obtainable gems');
  } else if (budget === "mid_league") {
    outputLines.push('', '💡 Mid-league setup balances cost and performance');
  } else {
    const bestSuggestion = suggestions[0];
    if (bestSuggestion) {
      outputLines.push('', `💡 Best first upgrade: ${bestSuggestion.gem} (+${bestSuggestion.dpsIncrease.toFixed(1)}%)`);
    }
  }
  const output = outputLines.join('\n');

  return {
    content: [
      {
        type: "text" as const,
        text: output,
      },
    ],
  };
}

/**
 * Handle gem_upgrade_path tool call
 */
export async function handleGemUpgradePath(
  context: SkillGemHandlerContext,
  args: { build_name?: string; budget?: string }
) {
  if ((process.env.POB_GAME ?? "poe2") === "poe2") {
    return notSupported(
      "gem_upgrade_path",
      "its advice is PoE1 (level 20, Hillock bench, 21/20 Vaal corruption); PoE2 supports cap at level 1 and quality/corruption rules are not modelled here",
    );
  }
  if (!context.ensureLuaClient || !context.getLuaClient) {
    throw new Error('Lua bridge not configured. Use lua_load_build first.');
  }
  await context.ensureLuaClient();
  const luaClient = context.getLuaClient();
  if (!luaClient) throw new Error('Lua bridge not active. Use lua_load_build first.');

  const skills = await luaClient.getSkills();
  const groups: SocketGroupEntry[] = skills?.groups ?? [];

  const budgetTier = ((args.budget || 'endgame') as 'league_start' | 'mid_league' | 'endgame');
  const budgetMap: Record<string, number> = { league_start: 0, mid_league: 50, endgame: 999 };
  const budgetChaos = budgetMap[budgetTier] ?? 999;

  interface GemUpgrade {
    gemName: string;
    groupLabel: string;
    currentLevel: number;
    currentQuality: number;
    action: string;
    priority: number;
    costEstimate: string;
    reason: string;
  }

  const upgrades: GemUpgrade[] = [];

  for (const group of groups) {
    const isMain = group.index === skills.mainSocketGroup;
    for (const gem of (group.gems ?? [])) {
      // Gems can be bare strings, or objects whose name is empty (unnamed/unknown gem).
      const name: string = typeof gem === 'string' ? gem : String(gem?.name ?? '');
      if (!name) continue;
      const level: number = gem?.level ?? 1;
      const quality: number = gem?.quality ?? 0;
      const isSupport = name.includes('Support') || name.includes('Mirage') || gem?.isSupport;
      const multiplier = isMain ? 3 : 1;

      // Level upgrade
      if (level < 20) {
        upgrades.push({
          gemName: name,
          groupLabel: group.label || `Group ${group.index}`,
          currentLevel: level,
          currentQuality: quality,
          action: `Level to 20 (currently ${level})`,
          priority: (20 - level) * multiplier * (isSupport ? 0.8 : 1.2),
          costEstimate: 'Free (just level it)',
          reason: 'Every gem level increases gem power — level gems in inactive weapon swap slots',
        });
      }

      // Quality upgrade
      if (quality < 20) {
        const costChaos = Math.round((20 - quality) * 0.2);
        if (costChaos <= budgetChaos) {
          upgrades.push({
            gemName: name,
            groupLabel: group.label || `Group ${group.index}`,
            currentLevel: level,
            currentQuality: quality,
            action: `Bring to 20% quality (currently ${quality}%)`,
            priority: (20 - quality) * multiplier * (isSupport ? 0.6 : 0.9),
            costEstimate: `~${costChaos}c in Gemcutter's Prisms`,
            reason: 'Quality bonuses stack with gem level — use Hillock crafting bench for +28% quality',
          });
        }
      }

      // 21/20 via corruption
      if (level === 20 && quality === 20 && isMain) {
        upgrades.push({
          gemName: name,
          groupLabel: group.label || `Group ${group.index}`,
          currentLevel: level,
          currentQuality: quality,
          action: 'Corrupt for 21/20 (Vaal Orb on 20/20)',
          priority: 15 * multiplier,
          costEstimate: '25% chance of 21/20, 25% chance brick — buy pre-corrupted 21/20 for safety',
          reason: 'Level 21 is a significant DPS increase for active gems; corruption is high-risk/reward',
        });
      }

      // Exceptional version for supports
      if (isSupport && isMain && level >= 18 && budgetTier === 'endgame') {
        upgrades.push({
          gemName: name,
          groupLabel: group.label || `Group ${group.index}`,
          currentLevel: level,
          currentQuality: quality,
          action: `Buy Exceptional ${name.replace(' Support', '')} Support`,
          priority: 20,
          costEstimate: 'Varies greatly — check poe.ninja prices',
          reason: 'Exceptional supports have higher quality bonuses and occasionally better base effects',
        });
      }
    }
  }

  upgrades.sort((a, b) => b.priority - a.priority);

  const outputLines: string[] = ['=== Gem Upgrade Path ===', `Budget tier: ${budgetTier}`, ''];

  if (upgrades.length === 0) {
    outputLines.push('All gems appear to be fully upgraded!');
    return { content: [{ type: 'text' as const, text: outputLines.join('\n') }] };
  }

  let rank = 1;
  for (const u of upgrades.slice(0, 15)) {
    outputLines.push(`**${rank}. ${u.gemName}** (${u.groupLabel})`);
    outputLines.push(`   Action: ${u.action}`);
    outputLines.push(`   Cost: ${u.costEstimate}`);
    outputLines.push(`   Why: ${u.reason}`);
    outputLines.push('');
    rank++;
  }

  outputLines.push('_Use `validate_gem_quality` for a full gem quality audit._');

  return { content: [{ type: 'text' as const, text: outputLines.join('\n') }] };
}

/**
 * Helper: Extract skills from build
 */
function extractSkills(build: PoBBuild): Array<{ gems: PoBGem[]; slot: string }> {
  const skills: Array<{ gems: PoBGem[]; slot: string }> = [];

  if (build.Skills?.SkillSet) {
    const skillSets = Array.isArray(build.Skills.SkillSet)
      ? build.Skills.SkillSet
      : [build.Skills.SkillSet];

    for (const skillSet of skillSets) {
      if (skillSet.Skill) {
        const skillArray = Array.isArray(skillSet.Skill) ? skillSet.Skill : [skillSet.Skill];

        for (const skill of skillArray) {
          if (skill.Gem) {
            const gems = Array.isArray(skill.Gem) ? skill.Gem : [skill.Gem];
            skills.push({
              gems,
              slot: skill.slot || "Unknown",
            });
          }
        }
      }
    }
  }

  return skills;
}
