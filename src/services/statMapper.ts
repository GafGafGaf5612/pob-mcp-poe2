/**
 * Stat Mapping System
 *
 * Maps PoB2 stat names to PoE2 trade2 stat IDs, using the generated feed
 * snapshot (`src/data/trade2Stats.generated.ts`). The feed is the source of
 * truth: a hand-written table silently drops the next league's stat group.
 */

import { TRADE2_STATS } from '../data/trade2Stats.generated.js';

interface StatMapping {
  pobName: string;
  tradeId: string;
  category: string;
  aliases: string[];
  description?: string;
}

/** PoE2 calculator keys that have no PoE1 counterpart (or a different name). */
export const POE2_STAT_KEYS = [
  'Spirit',
  'SpiritUnreserved',
  'DeflectChance',
  'DeflectionRating',
  'EffectiveBlockChance',
  'EffectiveSpellBlockChance',
  'EvadeChance',
  'TotalEHP',
  'Life',
  'Mana',
  'EnergyShield',
  'Armour',
  'Evasion',
  'FireResist',
  'ColdResist',
  'LightningResist',
  'ChaosResist',
] as const;

/**
 * Service for mapping between PoB stats and Trade API stat IDs
 */
export class StatMapper {
  private allStats: StatMapping[] = [];

  constructor() {
    this.allStats = TRADE2_STATS.map((entry) => ({
      pobName: entry.text,
      tradeId: entry.id,
      category: entry.type,
      aliases: [],
      description: entry.text,
    }));
  }

  /**
   * Search for stats by fuzzy matching
   * Returns matching stat mappings sorted by relevance
   */
  fuzzySearch(query: string, limit: number = 10): StatMapping[] {
    const queryLower = query.toLowerCase();
    const results: Array<{ mapping: StatMapping; score: number }> = [];

    // Check all mappings and aliases
    for (const mapping of this.allStats) {
      let score = 0;

      // Exact match on PoB name
      if (mapping.pobName.toLowerCase() === queryLower) {
        score = 100;
      }
      // Contains match on PoB name
      else if (mapping.pobName.toLowerCase().includes(queryLower)) {
        score = 80;
      }
      // Exact match on trade ID
      else if (mapping.tradeId.toLowerCase() === queryLower) {
        score = 90;
      }
      // Contains match on trade ID
      else if (mapping.tradeId.toLowerCase().includes(queryLower)) {
        score = 70;
      }

      // Check aliases
      for (const alias of mapping.aliases) {
        const aliasLower = alias.toLowerCase();
        if (aliasLower === queryLower) {
          score = Math.max(score, 95);
        } else if (aliasLower.includes(queryLower)) {
          score = Math.max(score, 75);
        }
      }

      // Word-by-word matching
      const queryWords = queryLower.split(/\s+/);
      const nameWords = mapping.pobName.toLowerCase().split(/\s+/);
      const aliasWords = mapping.aliases.flatMap(a => a.toLowerCase().split(/\s+/));

      let wordMatches = 0;
      for (const qWord of queryWords) {
        if (nameWords.some(w => w.includes(qWord)) || aliasWords.some(w => w.includes(qWord))) {
          wordMatches++;
        }
      }

      if (wordMatches > 0) {
        score = Math.max(score, (wordMatches / queryWords.length) * 60);
      }

      if (score > 0) {
        results.push({ mapping, score });
      }
    }

    // Sort by score descending
    results.sort((a, b) => b.score - a.score);

    return results.slice(0, limit).map(r => r.mapping);
  }
}
