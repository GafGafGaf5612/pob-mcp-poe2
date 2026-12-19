import { wrapHandler } from '../utils/errorHandling.js';
import { notSupported } from '../utils/notSupported.js';
import { TradeApiClient } from '../services/tradeClient.js';
import { TradeQueryBuilder } from '../services/tradeQueryBuilder.js';
import type { TradeItem, TradeQuery } from '../types/tradeTypes.js';
import { StatMapper } from '../services/statMapper.js';
import { ItemRecommendationEngine } from '../services/itemRecommendationEngine.js';
import { ItemListing, ItemRecommendation, ResistanceRequirements, BudgetConstraints } from '../types/tradeTypes.js';
import { CostBenefitAnalyzer } from '../services/costBenefitAnalyzer.js';
import { PoeNinjaClient } from '../services/poeNinjaClient.js';
import { chaosPerUnit, formatRateSnapshot, loadPoe2Rates, toChaos } from '../services/poe2Rates.js';

interface TradeContext {
  tradeClient: TradeApiClient;
  statMapper?: StatMapper;
  recommendationEngine?: ItemRecommendationEngine;
  ninjaClient?: PoeNinjaClient;
}

const MAX_WEIGHTED_STATS = 8;

/**
 * trade2 rejects a weighted search with 25 stats as "Query is too complex".
 * Keep the highest-weight stats and scale the weighted-sum minimum so the
 * remaining filters still describe the same relative quality.
 */
export function trimWeightedQuery(query: TradeQuery): { query: TradeQuery; note: string | null } {
  const clone = JSON.parse(JSON.stringify(query)) as TradeQuery;
  let removed = 0;

  for (const group of clone.query?.stats ?? []) {
    if (group.type !== 'weight' || !group.filters || group.filters.length <= MAX_WEIGHTED_STATS) continue;
    const before = group.filters.length;
    const weights = group.filters.map((filter) => Number(filter.value?.weight) || 0);
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    const ranked = group.filters
      .map((filter, index) => ({ filter, weight: weights[index] }))
      .sort((a, b) => b.weight - a.weight)
      .slice(0, MAX_WEIGHTED_STATS);
    const keptWeight = ranked.reduce((sum, entry) => sum + entry.weight, 0);
    if (group.value?.min !== undefined && totalWeight > 0) {
      group.value = {
        ...group.value,
        min: Math.floor(group.value.min * (keptWeight / totalWeight)),
      };
    }
    group.filters = ranked.map((entry) => entry.filter);
    removed += before - group.filters.length;
  }

  return {
    query: clone,
    note:
      removed > 0
        ? `Weighted query trimmed by ${removed} stats (trade2 complexity limit; kept the top ${MAX_WEIGHTED_STATS}).`
        : null,
  };
}

export async function handleFindWeightedTradeItems(context: TradeContext & { getLuaClient: () => import('../pobLuaBridge.js').PoBLuaApiClient | null; ensureLuaClient: () => Promise<void> }, args: { league: string; slot: string; options?: Record<string, unknown>; limit?: number }) {
  return wrapHandler('find weighted trade items', async () => {
    await context.ensureLuaClient();
    const luaClient = context.getLuaClient();
    if (!luaClient) throw new Error('Lua bridge not active. Use lua_load_build first.');
    const generated = await luaClient.generateWeightedTradeQuery(args.slot, args.options);
    let query = generated.query as TradeQuery;
    let warning = generated.warning ?? '';

    let searchResult;
    try {
      searchResult = await context.tradeClient.searchItems(args.league, query);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/Query is too complex/i.test(message)) throw error;
      const trimmed = trimWeightedQuery(query);
      if (!trimmed.note) throw error;
      query = trimmed.query;
      warning = [warning, trimmed.note].filter(Boolean).join(' ');
      searchResult = await context.tradeClient.searchItems(args.league, query);
    }

    const prefix = warning ? `${warning}\n\n` : '';
    if (!searchResult.result?.length) {
      return { content: [{ type: 'text' as const, text: `${prefix}No weighted items found in ${args.league}.` }] };
    }
    const ids = searchResult.result.slice(0, Math.min(args.limit ?? 5, 10));
    const items = await context.tradeClient.fetchItems(ids, searchResult.id);
    const output = await formatSearchResults(items, searchResult.total, args.league, searchResult.id, context.ninjaClient);
    return { content: [{ type: 'text' as const, text: `${prefix}${output}` }] };
  });
}

/**
 * Run PoB's own stat-weight generator for a slot and return the trade request body.
 * Makes no Trade API request, so it needs neither POE_TRADE_ENABLED nor POE_SESSION_ID.
 * The bridge already returns the full body ({ query, sort, engine }).
 */
export async function handleGenerateWeightedTradeQuery(context: { getLuaClient: () => import('../pobLuaBridge.js').PoBLuaApiClient | null; ensureLuaClient: () => Promise<void> }, args: { slot: string; league?: string; options?: Record<string, unknown> }) {
  return wrapHandler('generate weighted trade query', async () => {
    await context.ensureLuaClient();
    const luaClient = context.getLuaClient();
    if (!luaClient) throw new Error('Lua bridge not active. Use lua_load_build first.');
    const result = await luaClient.generateWeightedTradeQuery(args.slot, args.options);
    return {
      content: [{
        type: 'text' as const,
        text: `=== Weighted Trade Query (${args.slot}) ===\n${JSON.stringify(result.query, null, 2)}` +
          (result.warning ? `\n\nWarning: ${result.warning}` : ''),
      }],
    };
  });
}

// ========================================
// Trade Site URL Helpers
// ========================================

function getTradeSearchUrl(league: string, searchId: string): string {
  return `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}/${searchId}`;
}

function getTradeItemUrl(league: string, searchId: string, itemId: string): string {
  // Individual items can be highlighted in the search results
  return `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}/${searchId}#${itemId}`;
}

// The MCP schema exposes `mods` with `stat_id` while the handler internally
// uses `stats` with `id` (the PoE trade API shape). Accept both and normalize
// so neither convention silently drops filters.
export function toStatFilters(
  stats?: Array<{ id: string; min?: number; max?: number }>,
  mods?: Array<{ stat_id: string; min?: number; max?: number }>
): Array<{ id: string; min?: number; max?: number }> {
  if (stats && stats.length > 0) return stats;
  if (mods && mods.length > 0) {
    return mods.map((mod) => ({ id: mod.stat_id, min: mod.min, max: mod.max }));
  }
  return [];
}

/**
 * Search the Path of Exile trade site for items
 */
export async function handleSearchTradeItems(
  context: TradeContext,
  args: {
    league: string;
    item_name?: string;
    item_type?: string;
    min_price?: number;
    max_price?: number;
    price_currency?: string;
    online_only?: boolean;
    online_status?: 'available' | 'online' | 'onlineleague' | 'securable' | 'any';
    rarity?: 'normal' | 'magic' | 'rare' | 'unique' | 'any';
    item_rarity?: 'normal' | 'magic' | 'rare' | 'unique' | 'any';
    min_links?: number;
    stats?: Array<{ id: string; min?: number; max?: number }>;
    mods?: Array<{ stat_id: string; min?: number; max?: number }>;
    sort?: 'price_asc' | 'price_desc';
    limit?: number;
  }
): Promise<{
  content: Array<{
    type: string;
    text: string;
  }>;
}> {
  return wrapHandler('search trade items', async () => {
    const {
      league,
      item_name,
      item_type,
      min_price,
      max_price,
      price_currency,
      online_only = true,
      online_status,
      rarity,
      item_rarity,
      min_links,
      stats,
      mods,
      sort = 'price_asc',
      limit = 5,
    } = args;

    // Build the query
    const builder = new TradeQueryBuilder();

    if (min_links) {
      throw new Error('PoE2 items have no links; use support gems');
    }

    if (item_name) {
      builder.withName(item_name);
    }

    if (item_type) {
      builder.withType(item_type);
    }

    const effectiveRarity = rarity ?? item_rarity;
    if (effectiveRarity) {
      builder.withRarity(effectiveRarity);
    }


    const statFilters = toStatFilters(stats, mods);
    if (statFilters.length > 0) {
      builder.withStats(statFilters);
    }

    builder.applyOptions({
      league,
      onlineOnly: online_only,
      onlineStatus: online_status,
      minPrice: min_price,
      maxPrice: max_price,
      priceCurrency: price_currency,
      sort,
      limit,
    });

    const query = builder.build();

    // Execute search
    const searchResult = await context.tradeClient.searchItems(league, query);

    if (!searchResult.result || searchResult.result.length === 0) {
      return {
        content: [
          {
            type: 'text',
            text: `No items found matching your search criteria in ${league} league.`,
          },
        ],
      };
    }

    // Fetch first batch of items (up to limit)
    const itemIdsToFetch = searchResult.result.slice(0, Math.min(limit, 10));
    const items = await context.tradeClient.fetchItems(itemIdsToFetch, searchResult.id);

    // Format results with real-time currency rates
    const output = await formatSearchResults(items, searchResult.total, league, searchResult.id, context.ninjaClient);

    return {
      content: [
        {
          type: 'text',
          text: output,
        },
      ],
    };
  });
}

/**
 * Get current market price for an item
 */
export async function handleGetItemPrice(
  context: TradeContext,
  args: {
    item_name: string;
    league?: string;
    item_type?: string;
    rarity?: 'unique' | 'rare' | 'magic' | 'normal';
  }
): Promise<{
  content: Array<{
    type: string;
    text: string;
  }>;
}> {
  return wrapHandler('get item price', async () => {
    const { item_name, league = 'Standard', item_type, rarity } = args;

    // Build query
    const builder = new TradeQueryBuilder()
      .withName(item_name)
      .withOnlineStatus('available');

    if (item_type) {
      builder.withType(item_type);
    }

    if (rarity) {
      builder.withRarity(rarity);
    }

    builder.withSort('price', 'asc');

    const query = builder.build();

    // Search
    const searchResult = await context.tradeClient.searchItems(league, query);

    if (!searchResult.result || searchResult.result.length === 0) {
      return {
        content: [
          {
            type: 'text',
            text: `No price data found for "${item_name}" in ${league}.`,
          },
        ],
      };
    }

    // Fetch first 10 items to get price range
    const itemIdsToFetch = searchResult.result.slice(0, Math.min(10, searchResult.result.length));
    const items = await context.tradeClient.fetchItems(itemIdsToFetch, searchResult.id);

    // Calculate price statistics — flatMap narrows away unpriced listings,
    // so the price object needs no re-assertion downstream.
    const prices = items.flatMap(item =>
      item.listing.price
        ? [{ amount: item.listing.price.amount, currency: item.listing.price.currency }]
        : [],
    );

    if (prices.length === 0) {
      return {
        content: [
          {
            type: 'text',
            text: `No priced listings found for "${item_name}" in ${league}.`,
          },
        ],
      };
    }

    // Group by currency
    const byCurrency = new Map<string, number[]>();
    for (const price of prices) {
      const bucket = byCurrency.get(price.currency);
      if (bucket) {
        bucket.push(price.amount);
      } else {
        byCurrency.set(price.currency, [price.amount]);
      }
    }

    // Format output
    let output = `=== Price Check: ${item_name} ===\n`;
    output += `League: ${league}\n`;
    output += `Total Listings: ${searchResult.total}\n\n`;

    for (const [currency, amounts] of byCurrency.entries()) {
      amounts.sort((a, b) => a - b);
      const min = amounts[0];
      const max = amounts[amounts.length - 1];
      const median = amounts[Math.floor(amounts.length / 2)];
      const avg = amounts.reduce((sum, val) => sum + val, 0) / amounts.length;

      output += `${currency}:\n`;
      output += `  Low: ${min.toFixed(1)} ${currency}\n`;
      output += `  Median: ${median.toFixed(1)} ${currency}\n`;
      output += `  Average: ${avg.toFixed(1)} ${currency}\n`;
      output += `  High: ${max.toFixed(1)} ${currency}\n`;
      output += `  Sample Size: ${amounts.length} listings\n\n`;
    }

    return {
      content: [
        {
          type: 'text',
          text: output,
        },
      ],
    };
  });
}

/**
 * Get available leagues
 */
export async function handleGetLeagues(
  context: TradeContext
): Promise<{
  content: Array<{
    type: string;
    text: string;
  }>;
}> {
  return wrapHandler('get leagues', async () => {
    const leagueData = await context.tradeClient.getLeagues();

    if (!leagueData.result || leagueData.result.length === 0) {
      return {
        content: [
          {
            type: 'text',
            text: 'No leagues found.',
          },
        ],
      };
    }

    let output = '=== Available Leagues ===\n\n';

    for (const league of leagueData.result) {
      output += `- ${league.id}`;
      if (league.text) {
        output += ` (${league.text})`;
      }
      if (league.realm) {
        output += ` [${league.realm}]`;
      }
      output += '\n';
    }

    return {
      content: [
        {
          type: 'text',
          text: output,
        },
      ],
    };
  });
}

// ========================================
// Helper Functions
// ========================================

/**
 * Fetch value rates (primary per unit) and the feed's primary name.
 *
 * poe.ninja PoE2 publishes "units per 1 primary"; the analyzer multiplies the
 * price by "primary per unit", so the map is inverted once, here.
 */
async function getEconomyContext(
  ninjaClient: PoeNinjaClient | undefined,
  league: string,
): Promise<{ primary: string; valueCurrency: string; valueRates: Map<string, number> }> {
  if (!ninjaClient) return { primary: 'primary', valueCurrency: 'value', valueRates: new Map() };
  try {
    const overview = await ninjaClient.getEconomyOverview(league);
    const unitsPerPrimary = await ninjaClient.getExchangeMap(league);
    // Value the items in Exalted (trade2's default price option) when the feed
    // has it, else in the feed's own primary. Metrics are then not denominated
    // in a unit whose magnitude swings with the primary.
    const valueCurrency = unitsPerPrimary.has('exalted') ? 'exalted' : overview.primary;
    const perValueUnit = unitsPerPrimary.get(valueCurrency) ?? 1;
    const valueRates = new Map<string, number>();
    for (const [currency, units] of unitsPerPrimary.entries()) {
      if (units > 0) valueRates.set(currency, perValueUnit / units);
    }
    return { primary: overview.primary, valueCurrency, valueRates };
  } catch (error) {
    console.error('[Trade] Failed to fetch currency rates from poe.ninja:', error);
    return { primary: 'primary', valueCurrency: 'value', valueRates: new Map() };
  }
}

async function formatSearchResults(items: ItemListing[], totalResults: number, league: string, searchId: string, ninjaClient?: PoeNinjaClient): Promise<string> {
  let output = `=== Trade Search (${league}) ===\n`;
  output += `Found: ${totalResults} | Showing: ${items.length}\n`;
  output += `🔗 ${getTradeSearchUrl(league, searchId)}\n\n`;

  // Fetch real-time currency rates from poe.ninja
  const { valueCurrency, valueRates } = await getEconomyContext(ninjaClient, league);

  // Analyze items for cost/benefit with real rates
  const analyzer = new CostBenefitAnalyzer({ valueCurrency });
  const analyses = analyzer.analyzeAndRank(items, valueRates);

  for (let i = 0; i < analyses.length; i++) {
    const analysis = analyses[i];
    const listing = analysis.listing;
    const item = listing.item;
    const price = listing.listing.price;
    const seller = listing.listing.account;
    const metrics = analysis.metrics;

    // Rank by value, not by search order
    const valueRank = analysis.rank || (i + 1);
    const searchRank = items.indexOf(listing) + 1;

    output += `${searchRank}. ${item.name || item.typeLine}`;

    // Show value indicator
    const tierEmoji = {
      'excellent': ' 💎',
      'good': ' ✨',
      'average': '',
      'poor': ' ⚠️'
    }[metrics.valueTier];
    output += tierEmoji;

    if (metrics.isBudgetPick) {
      output += ' 💰';
    }

    output += `\n`;

    if (item.name && item.typeLine && item.name !== item.typeLine) {
      output += `   Base: ${item.typeLine}\n`;
    }

    if (price) {
      output += `   Price: ${price.amount} ${price.currency}`;
      if (analysis.priceConvertible) {
        output += ` (≈ ${analysis.priceInValueUnit.toFixed(2)} ${valueCurrency})`;
      } else {
        output += ` (no ${valueCurrency} rate for ${price.currency})`;
      }
      output += `\n`;
    } else {
      output += `   Price: Not listed\n`;
    }

    // Show value score
    output += `   Value: ${metrics.valueScore.toFixed(0)}/100 (${metrics.valueTier})`;
    if (valueRank <= 3) {
      output += ` - #${valueRank} best value`;
    }
    output += `\n`;

    output += `   ilvl: ${item.ilvl}`;

    if (item.corrupted) {
      output += ' (Corrupted)';
    }

    output += '\n';

    // Links
    if (item.sockets && item.sockets.length > 0) {
      output += `   Rune sockets: ${item.sockets.length}\n`;
    }

    // Show key stats in condensed format
    const stats = analysis.stats;
    const statParts: string[] = [];
    if (stats.life > 0) statParts.push(`+${stats.life} Life`);
    if (stats.es > 0) statParts.push(`+${stats.es} ES`);
    if (stats.totalResist > 0) statParts.push(`+${stats.totalResist}% Res`);
    if (statParts.length > 0) {
      output += `   Stats: ${statParts.join(', ')}\n`;
    }

    output += `   ${seller?.online ? '🟢' : '🔴'} ${seller?.name ?? 'unknown'}\n`;
    output += `   🔗 ${getTradeItemUrl(league, searchId, listing.id)}\n\n`;
  }

  output += `\n💎=excellent ✨=good ⚠️=poor 💰=budget 🟢=online 🔴=offline`;
  return output;
}

/**
 * Search for stat IDs by name (fuzzy matching)
 */
export async function handleSearchStats(
  context: TradeContext,
  args: {
    query: string;
    limit?: number;
  }
): Promise<{
  content: Array<{
    type: string;
    text: string;
  }>;
}> {
  return wrapHandler('search stats', async () => {
    const { query, limit = 10 } = args;

    if (!context.statMapper) {
      return {
        content: [
          {
            type: 'text',
            text: 'Stat mapper not available.',
          },
        ],
      };
    }

    const results = context.statMapper.fuzzySearch(query, limit);

    if (results.length === 0) {
      return {
        content: [
          {
            type: 'text',
            text: `No stats found matching "${query}".`,
          },
        ],
      };
    }

    let output = `=== Stat Search Results for "${query}" ===\n\n`;
    output += `Found ${results.length} matching stats:\n\n`;

    for (let i = 0; i < results.length; i++) {
      const stat = results[i];
      output += `${i + 1}. ${stat.pobName}\n`;
      output += `   Trade ID: ${stat.tradeId}\n`;
      output += `   Category: ${stat.category}\n`;

      if (stat.description) {
        output += `   Description: ${stat.description}\n`;
      }

      if (stat.aliases.length > 0) {
        output += `   Aliases: ${stat.aliases.slice(0, 3).join(', ')}`;
        if (stat.aliases.length > 3) {
          output += ` (+${stat.aliases.length - 3} more)`;
        }
        output += '\n';
      }

      output += '\n';
    }

    output += `\nTo use in searches, reference the Trade ID in the stats parameter.`;

    return {
      content: [
        {
          type: 'text',
          text: output,
        },
      ],
    };
  });
}

// Phase 3: Recommendation Engine Handlers

export async function handleFindResistanceGear(
  context: TradeContext,
  args: {
    league: string;
    fire_resist_needed?: number;
    cold_resist_needed?: number;
    lightning_resist_needed?: number;
    chaos_resist_needed?: number;
    max_price_per_item?: number;
    total_budget?: number;
    currency?: string;
    slots?: string[];
    limit?: number;
  }
): Promise<{ content: Array<{ type: string; text: string }> }> {
  return wrapHandler('find resistance gear', async () => {
    const {
      league,
      fire_resist_needed = 0,
      cold_resist_needed = 0,
      lightning_resist_needed = 0,
      chaos_resist_needed = 0,
      max_price_per_item = 50,
      total_budget = 200,
      currency = 'exalted',
      slots,
      limit = 8,
    } = args;

    if (!context.recommendationEngine) {
      return {
        content: [{ type: 'text', text: 'Recommendation engine not available.' }],
      };
    }

    const resistanceGaps: ResistanceRequirements = {
      fire: fire_resist_needed,
      cold: cold_resist_needed,
      lightning: lightning_resist_needed,
      chaos: chaos_resist_needed,
    };

    const budget: BudgetConstraints = {
      maxPricePerItem: max_price_per_item,
      totalBudget: total_budget,
      currency,
    };

    const { valueCurrency, valueRates } = await getEconomyContext(context.ninjaClient, league);
    const recommendations = await context.recommendationEngine.findResistanceGear(
      resistanceGaps,
      budget,
      league,
      slots,
      { valueRates, valueCurrency },
    );

    if (recommendations.length === 0) {
      return {
        content: [{ type: 'text', text: `No resistance gear found in ${league} that matches your requirements within budget.` }],
      };
    }

    const output = formatResistanceRecommendations(recommendations.slice(0, limit), resistanceGaps, league);
    return { content: [{ type: 'text', text: output }] };
  });
}

function formatResistanceRecommendations(
  recommendations: ItemRecommendation[],
  resistanceGaps: ResistanceRequirements,
  league: string
): string {
  const targets = [];
  if (resistanceGaps.fire > 0) targets.push(`${resistanceGaps.fire}% Fire`);
  if (resistanceGaps.cold > 0) targets.push(`${resistanceGaps.cold}% Cold`);
  if (resistanceGaps.lightning > 0) targets.push(`${resistanceGaps.lightning}% Lightning`);
  if (resistanceGaps.chaos && resistanceGaps.chaos > 0) targets.push(`${resistanceGaps.chaos}% Chaos`);

  let output = `=== Resistance Gear (${league}) ===\n`;
  output += `Need: ${targets.join(', ')}\n`;
  output += `${recommendations.length} found\n\n`;

  for (const rec of recommendations) {
    const item = rec.listing.item;
    const price = rec.listing.listing.price;

    output += `${rec.rank}. ${item.name || item.typeLine}`;
    if (rec.priority === 'high') output += ' ⭐';
    output += `\n`;

    if (item.typeLine && item.name !== item.typeLine) {
      output += `   Type: ${item.typeLine}\n`;
    }

    output += `   Score: ${rec.score.toFixed(1)}/100 (${rec.priority} priority)\n`;

    if (price) {
      output += `   Price: ${price.amount} ${price.currency}`;
      if (rec.costBenefit.price > 0) {
        output += ` (≈ ${rec.costBenefit.price.toFixed(2)} ${rec.costBenefit.currency})`;
      }
      output += `\n`;
    }

    if (rec.costBenefit.resistGain) {
      const gains = [];
      const rg = rec.costBenefit.resistGain;
      if (rg.fire) gains.push(`${rg.fire}% Fire`);
      if (rg.cold) gains.push(`${rg.cold}% Cold`);
      if (rg.lightning) gains.push(`${rg.lightning}% Lightning`);
      if (rg.chaos) gains.push(`${rg.chaos}% Chaos`);

      if (gains.length > 0) {
        output += `   Provides: ${gains.join(', ')}\n`;
      }
    }

    if (rec.costBenefit.efficiency) {
      output += `   Efficiency: ${rec.costBenefit.efficiency.toFixed(2)} resist per ${rec.costBenefit.currency}\n`;
    }

    if (rec.reasons.length > 0) {
      output += `   Why:\n`;
      for (const reason of rec.reasons.slice(0, 2)) {
        output += `     - ${reason}\n`;
      }
    }

    output += `   ${rec.listing.listing.account?.online ? '🟢' : '🔴'} ${rec.listing.listing.account?.name ?? 'unknown'}\n`;
    output += `   🔗 ${getTradeItemUrl(league, rec.searchId, rec.listing.id)}\n\n`;
  }

  return output;
}

/**
 * Compare multiple trade items side-by-side
 */
export async function handleCompareTradeItems(
  context: TradeContext,
  args: {
    item_ids: string[];
    search_id?: string;
    build_context?: {
      life_needed?: number;
      es_needed?: number;
      dps_target?: number;
      fire_resist_needed?: number;
      cold_resist_needed?: number;
      lightning_resist_needed?: number;
    };
  }
): Promise<{
  content: Array<{
    type: string;
    text: string;
  }>;
}> {
  return wrapHandler('compare trade items', async () => {
    const { item_ids, search_id, build_context } = args;

    if (!item_ids || item_ids.length === 0) {
      return {
        content: [{ type: 'text', text: 'No item IDs provided for comparison.' }],
      };
    }

    if (item_ids.length > 5) {
      return {
        content: [{ type: 'text', text: 'Can only compare up to 5 items at once.' }],
      };
    }

    const items = await context.tradeClient.fetchItems(item_ids, search_id);

    if (items.length === 0) {
      return {
        content: [{ type: 'text', text: 'No items found with the provided IDs.' }],
      };
    }

    const output = formatItemComparison(items, build_context);
    return { content: [{ type: 'text', text: output }] };
  });
}

function formatItemComparison(
  items: ItemListing[],
  buildContext?: {
    life_needed?: number;
    es_needed?: number;
    dps_target?: number;
    fire_resist_needed?: number;
    cold_resist_needed?: number;
    lightning_resist_needed?: number;
  }
): string {
  let output = `=== Item Comparison (${items.length}) ===\n\n`;

  const itemStats = items.map(listing => {
    const item = listing.item;
    const price = listing.listing.price;

    return {
      name: item.name || item.typeLine,
      typeLine: item.typeLine,
      price: price ? price.amount + ' ' + price.currency : 'No price',
      priceAmount: price?.amount || 0,
      ilvl: item.ilvl,
      corrupted: item.corrupted || false,
      links: 0,
      runeSockets: item.sockets?.length ?? 0,
      life: extractStatValue(item, 'life'),
      es: extractStatValue(item, 'energy shield'),
      armour: extractStatValue(item, 'armour'),
      evasion: extractStatValue(item, 'evasion'),
      fireResist: extractResistValue(item, 'fire'),
      coldResist: extractResistValue(item, 'cold'),
      lightningResist: extractResistValue(item, 'lightning'),
      chaosResist: extractResistValue(item, 'chaos'),
      seller: listing.listing.account?.name ?? 'unknown',
      online: listing.listing.account?.online ?? false,
    };
  });

  const maxLife = Math.max(...itemStats.map(i => i.life));
  const maxES = Math.max(...itemStats.map(i => i.es));
  const minPrice = Math.min(...itemStats.filter(i => i.priceAmount > 0).map(i => i.priceAmount));

  for (let i = 0; i < itemStats.length; i++) {
    const stats = itemStats[i];
    output += (i + 1) + '. ' + stats.name + '\n';

    if (stats.name !== stats.typeLine) {
      output += '   Base: ' + stats.typeLine + '\n';
    }

    output += '   Price: ' + stats.price;
    if (stats.priceAmount === minPrice && minPrice > 0) {
      output += ' 💰 (Best Value)';
    }
    output += '\n';

    output += '   ilvl: ' + stats.ilvl;
    if (stats.corrupted) output += ' (Corrupted)';
    output += '\n';

    if (stats.links > 0) {
      output += '   Links: ' + stats.links + 'L\n';
    }

    if (stats.life > 0) {
      output += '   Life: +' + stats.life;
      if (stats.life === maxLife) output += ' ⭐';
      if (buildContext?.life_needed && stats.life >= buildContext.life_needed) {
        output += ' ✓';
      }
      output += '\n';
    }

    if (stats.es > 0) {
      output += '   ES: +' + stats.es;
      if (stats.es === maxES) output += ' ⭐';
      if (buildContext?.es_needed && stats.es >= buildContext.es_needed) {
        output += ' ✓';
      }
      output += '\n';
    }

    if (stats.armour > 0) {
      output += '   Armour: ' + stats.armour + '\n';
    }

    if (stats.evasion > 0) {
      output += '   Evasion: ' + stats.evasion + '\n';
    }

    const resists = [];
    if (stats.fireResist > 0) {
      let resistStr = stats.fireResist + '% Fire';
      if (buildContext?.fire_resist_needed && stats.fireResist >= buildContext.fire_resist_needed) {
        resistStr += ' ✓';
      }
      resists.push(resistStr);
    }
    if (stats.coldResist > 0) {
      let resistStr = stats.coldResist + '% Cold';
      if (buildContext?.cold_resist_needed && stats.coldResist >= buildContext.cold_resist_needed) {
        resistStr += ' ✓';
      }
      resists.push(resistStr);
    }
    if (stats.lightningResist > 0) {
      let resistStr = stats.lightningResist + '% Lightning';
      if (buildContext?.lightning_resist_needed && stats.lightningResist >= buildContext.lightning_resist_needed) {
        resistStr += ' ✓';
      }
      resists.push(resistStr);
    }
    if (stats.chaosResist > 0) {
      resists.push(stats.chaosResist + '% Chaos');
    }

    if (resists.length > 0) {
      output += '   Resistances: ' + resists.join(', ') + '\n';
    }

    output += '   Seller: ' + stats.seller;
    if (stats.online) output += ' (Online)';
    output += '\n\n';
  }

  output += '=== Summary ===\n';
  output += '⭐ = Best value for that stat\n';
  output += '✓ = Meets build requirement\n';
  output += '💰 = Cheapest option\n';

  return output;
}

function extractStatValue(item: TradeItem, statName: string): number {
  const allMods = [
    ...(item.explicitMods || []),
    ...(item.implicitMods || []),
    ...(item.craftedMods || []),
  ];

  for (const mod of allMods) {
    if (mod.toLowerCase().includes(statName.toLowerCase())) {
      const match = mod.match(/(\d+)/);
      if (match) {
        return parseInt(match[1], 10);
      }
    }
  }

  return 0;
}

function extractResistValue(item: TradeItem, element: string): number {
  const allMods = [
    ...(item.explicitMods || []),
    ...(item.implicitMods || []),
    ...(item.craftedMods || []),
  ];

  let total = 0;

  for (const mod of allMods) {
    const lowerMod = mod.toLowerCase();

    if (lowerMod.includes(element + ' resistance')) {
      const match = mod.match(/(-?\d+)%/);
      if (match) total += parseInt(match[1], 10);
    }

    if ((element === 'fire' || element === 'cold' || element === 'lightning') &&
        (lowerMod.includes('all elemental resistances') || lowerMod.includes('to all resistances'))) {
      const match = mod.match(/(-?\d+)%/);
      if (match) total += parseInt(match[1], 10);
    }
  }

  return total;
}


/**
 * PoB2 weighted search turned into the repo 4-20 band: tighten the price cap
 * until the search leaves 4-20 listings, then report the 4th-cheapest lot (the
 * band ceiling) and the median. The query is PoB2 TradeQueryGenerator output,
 * so its stats match the loaded build.
 */
export async function handlePob2TradeBand(
  context: TradeContext & {
    getLuaClient: () => import('../pobLuaBridge.js').PoBLuaApiClient | null;
    ensureLuaClient: () => Promise<void>;
  },
  args: {
    league: string;
    slot: string;
    cap_div?: number;
    options?: Record<string, unknown>;
    limit?: number;
  },
) {
  return wrapHandler('pob2 trade band', async () => {
    await context.ensureLuaClient();
    const lua = context.getLuaClient();
    if (!lua) throw new Error('Lua bridge not active. Use lua_load_build first.');
    const rates = loadPoe2Rates();
    const capDiv = Number(args.cap_div ?? 10);
    if (!Number.isFinite(capDiv) || capDiv <= 0) throw new Error('cap_div must be a positive number');
    const capChaos = capDiv * chaosPerUnit(rates, 'divine');

    const generated = await lua.generateWeightedTradeQuery(args.slot, args.options ?? {});
    const body = generated.query as { query?: TradeQuery['query']; sort?: TradeQuery['sort'] };
    // PoB dev returns the whole request body ({ query, sort, engine }); older
    // builds return only the inner query. Normalise to the TradeQuery shape so
    // the price/status filters land inside `query.query`.
    let query: TradeQuery = body.query
      ? { query: body.query, sort: body.sort }
      : ({ query: body as TradeQuery['query'] });
    let warning = generated.warning ?? '';

    const setCap = (cap: number) => {
      const q = query.query ?? (query.query = {});
      q.status = { option: 'securable' };
      const filters = (q.filters ??= {});
      const trade = (filters.trade_filters ??= { filters: {} });
      trade.filters = { ...(trade.filters ?? {}), price: { max: Math.max(1, Math.round(cap)) } };
      query.sort = { price: 'asc' };
    };

    let cap = capChaos;
    let search = await searchWithComplexityRetry(context, args.league, query, cap, setCap, warning);
    query = search.query;
    warning = search.warning;
    let result = search.result;

    let low = 0;
    let high = capChaos;
    for (let i = 0; i < 3; i += 1) {
      if (result.total > 20 && result.total > 0) {
        high = cap;
        cap = Math.max(1, (low + high) / 2);
      } else if (result.total < 4) {
        // The cap is a budget constraint: never raise it above cap_div.
        break;
      } else {
        break;
      }
      setCap(cap);
      try {
        result = await context.tradeClient.searchItems(args.league, query);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const retry = message.match(/Retry after (\d+)ms/i);
        if (!retry) throw error;
        await new Promise((resolve) => setTimeout(resolve, Math.min(65000, Number(retry[1]) + 500)));
        result = await context.tradeClient.searchItems(args.league, query);
      }
    }

    if (!result.result?.length) {
      return {
        content: [{
          type: 'text' as const,
          text: (warning ? warning + '\n\n' : '') + 'No listings at or below ' + capDiv + ' divine (' + Math.round(capChaos) + ' chaos). Increase cap_div or loosen the slot.',
        }],
      };
    }

    const ids = result.result.slice(0, Math.min(20, Math.max(4, args.limit ?? 20)));
    const listings = await context.tradeClient.fetchItems(ids, result.id);
    const priced = listings
      .map((listing) => {
        const price = listing.listing.price;
        if (!price) return null;
        try {
          return { listing, chaos: toChaos(rates, price.amount, price.currency) };
        } catch {
          return null;
        }
      })
      .filter((entry): entry is { listing: ItemListing; chaos: number } => entry !== null)
      .sort((a, b) => a.chaos - b.chaos);

    if (priced.length === 0) {
      return { content: [{ type: 'text' as const, text: 'Trade returned listings without convertible prices.' }] };
    }
    const fourth = priced[Math.min(3, priced.length - 1)];
    const median = priced.length % 2
      ? priced[(priced.length - 1) / 2].chaos
      : (priced[priced.length / 2 - 1].chaos + priced[priced.length / 2].chaos) / 2;
    const toDiv = (chaos: number) => (chaos / chaosPerUnit(rates, 'divine')).toFixed(2);
    const lines = [
      '=== Trade band: ' + args.slot + ' (' + args.league + ') ===',
      formatRateSnapshot(rates),
      'Listings: ' + result.total + '; cap ' + capDiv + ' divine (' + Math.round(capChaos) + ' chaos)',
      'Band ceiling (4th lot): ' + toDiv(fourth.chaos) + ' div (' + Math.round(fourth.chaos) + ' chaos)',
      'Median of fetched: ' + toDiv(median) + ' div (' + Math.round(median) + ' chaos)',
      'Search: ' + getTradeSearchUrl(args.league, result.id),
      '',
    ];
    for (let i = 0; i < Math.min(priced.length, 8); i += 1) {
      const { listing, chaos } = priced[i];
      lines.push((i + 1) + '. ' + (listing.item.name || listing.item.typeLine) + ' - ' + toDiv(chaos) + ' div');
    }
    if (warning) lines.push('', 'Warning: ' + warning);
    return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
  });
}

async function searchWithComplexityRetry(
  context: TradeContext,
  league: string,
  query: TradeQuery,
  cap: number,
  setCap: (cap: number) => void,
  warning: string,
) {
  setCap(cap);
  try {
    return { query, warning, result: await context.tradeClient.searchItems(league, query) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const retry = message.match(/Retry after (\d+)ms/i);
    if (retry) {
      // trade2 asked us to stop; wait once, then resend the same query.
      await new Promise((resolve) => setTimeout(resolve, Math.min(65000, Number(retry[1]) + 500)));
      return { query, warning, result: await context.tradeClient.searchItems(league, query) };
    }
    if (!/Query is too complex/i.test(message)) throw error;
    const next = trimBandQuery(query);
    return {
      query: next,
      warning: [warning, 'Trimmed the weighted stat group to the top 8 weights (trade2 complexity limit).'].filter(Boolean).join(' '),
      result: await context.tradeClient.searchItems(league, next),
    };
  }
}

function trimBandQuery(query: TradeQuery): TradeQuery {
  const clone = JSON.parse(JSON.stringify(query)) as TradeQuery;
  for (const group of clone.query.stats ?? []) {
    const filters = group.filters ?? [];
    if (filters.length <= 8) continue;
    filters.sort((a, b) => {
      const aw = Number((a.value as { weight?: number } | undefined)?.weight ?? 0);
      const bw = Number((b.value as { weight?: number } | undefined)?.weight ?? 0);
      return bw - aw;
    });
    group.filters = filters.slice(0, 8);
  }
  return clone;
}

/** Convert fetched listings to a price summary (4th lot, median) in chaos. */
function summarizeListingPrices(
  listings: ItemListing[],
  rates: ReturnType<typeof loadPoe2Rates>,
): { priced: Array<{ listing: ItemListing; chaos: number }>; fourth?: number; median?: number } {
  const priced = listings
    .map((listing) => {
      const price = listing.listing.price;
      if (!price) return null;
      try {
        return { listing, chaos: toChaos(rates, price.amount, price.currency) };
      } catch {
        return null;
      }
    })
    .filter((entry): entry is { listing: ItemListing; chaos: number } => entry !== null)
    .sort((a, b) => a.chaos - b.chaos);
  if (priced.length === 0) return { priced };
  const fourth = priced[Math.min(3, priced.length - 1)].chaos;
  const median = priced.length % 2
    ? priced[(priced.length - 1) / 2].chaos
    : (priced[priced.length / 2 - 1].chaos + priced[priced.length / 2].chaos) / 2;
  return { priced, fourth, median };
}

/**
 * Price a concrete item text. Rare items are searched by base plus PoB2's
 * weighted stats (the exact explicit rolls are not turned into filters);
 * uniques are searched by name. This is a band, not a single-lot quote.
 */
export async function handlePob2PriceItem(
  context: TradeContext & {
    getLuaClient: () => import('../pobLuaBridge.js').PoBLuaApiClient | null;
    ensureLuaClient: () => Promise<void>;
  },
  args: { league: string; slot: string; item_text: string; cap_div?: number; options?: Record<string, unknown>; limit?: number },
) {
  return wrapHandler('pob2 price item', async () => {
    await context.ensureLuaClient();
    const lua = context.getLuaClient();
    if (!lua) throw new Error('Lua bridge not active. Use lua_load_build first.');
    const rates = loadPoe2Rates();
    const capDiv = Number(args.cap_div ?? 10);
    const capChaos = capDiv * chaosPerUnit(rates, 'divine');
    const parsed = await lua.parseItem(args.item_text);
    const generated = await lua.generateWeightedTradeQuery(args.slot, args.options ?? {});
    const body = generated.query as { query?: TradeQuery['query']; sort?: TradeQuery['sort'] };
    const query: TradeQuery = body.query ? { query: body.query, sort: body.sort } : { query: body as TradeQuery['query'] };
    const inner = query.query;
    inner.status = { option: 'securable' };
    const typeFilters = (inner.filters ??= {});
    const typeFilterGroup = { filters: { ...(typeFilters.type_filters?.filters ?? {}) } as Record<string, unknown> };
    typeFilters.type_filters = typeFilterGroup;
    const rarity = String(parsed.rarity ?? '').toUpperCase();
    if (rarity === 'UNIQUE') {
      inner.name = String(parsed.name ?? '').split(',')[0].trim();
      typeFilterGroup.filters.rarity = { option: 'unique' };
    } else {
      inner.type = parsed.base;
      typeFilterGroup.filters.rarity = { option: 'nonunique' };
    }
    typeFilters.trade_filters = { filters: { ...(typeFilters.trade_filters?.filters ?? {}), price: { max: Math.max(1, Math.round(capChaos)) } } };
    query.sort = { price: 'asc' };
    const result = await context.tradeClient.searchItems(args.league, query);
    if (!result.result?.length) {
      return { content: [{ type: 'text' as const, text: 'No listings for ' + (inner.name || parsed.base) + ' at or below ' + capDiv + ' divine.' }] };
    }
    const listings = await context.tradeClient.fetchItems(result.result.slice(0, Math.min(20, args.limit ?? 20)), result.id);
    const summary = summarizeListingPrices(listings, rates);
    if (summary.fourth === undefined) {
      return { content: [{ type: 'text' as const, text: 'Listings had no convertible prices.' }] };
    }
    const toDiv = (chaos: number) => (chaos / chaosPerUnit(rates, 'divine')).toFixed(2);
    const lines = [
      '=== Price: ' + (inner.name || parsed.base) + ' (' + args.slot + ', ' + args.league + ') ===',
      formatRateSnapshot(rates),
      'Listings: ' + result.total + '; cap ' + capDiv + ' divine',
      'Band ceiling (4th lot): ' + toDiv(summary.fourth) + ' div',
      'Median of fetched: ' + toDiv(summary.median ?? summary.fourth) + ' div',
      'Search: ' + getTradeSearchUrl(args.league, result.id),
      '',
    ];
    for (let i = 0; i < Math.min(summary.priced.length, 8); i += 1) {
      const { listing, chaos } = summary.priced[i];
      lines.push((i + 1) + '. ' + (listing.item.name || listing.item.typeLine) + ' - ' + toDiv(chaos) + ' div');
    }
    if (rarity !== 'UNIQUE') lines.push('', 'Note: rare items are matched by base + build weights, not by the exact explicit rolls.');
    return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
  });
}

/**
 * Find rare bases with room for a deterministic bench craft. This is the
 * search half of tools/trade/craft_base.mjs: it applies empty prefix/suffix
 * and ilvl filters and returns priced listings. Bench legality and cost are
 * not checked here.
 */
export async function handlePob2CraftBase(
  context: TradeContext,
  args: {
    league: string;
    base: string;
    cap_div?: number;
    open?: 'prefix' | 'suffix' | 'any';
    ilvl?: number;
    key_mods?: Array<{ id: string; min?: number }>;
    limit?: number;
  },
) {
  return wrapHandler('pob2 craft base', async () => {
    const rates = loadPoe2Rates();
    const capDiv = Number(args.cap_div ?? 10);
    const capChaos = capDiv * chaosPerUnit(rates, 'divine');
    const open = args.open ?? 'any';
    const ilvl = Number(args.ilvl ?? 80);
    const openFilter = open === 'prefix'
      ? { id: 'pseudo.pseudo_number_of_empty_prefix_mods', value: { min: 1 }, disabled: false }
      : open === 'suffix'
        ? { id: 'pseudo.pseudo_number_of_empty_suffix_mods', value: { min: 1 }, disabled: false }
        : { id: 'pseudo.pseudo_number_of_empty_affix_mods', value: { min: 1 }, disabled: false };
    const keyMods = (args.key_mods ?? []).map((mod) => ({ id: mod.id, value: { min: mod.min ?? 1 }, disabled: false }));
    const query: TradeQuery = {
      query: {
        status: { option: 'securable' },
        type: args.base,
        stats: [{ type: 'and', filters: [openFilter, ...keyMods] }],
        filters: {
          type_filters: { filters: { rarity: { option: 'rare' }, ilvl: { min: ilvl } } },
          trade_filters: { filters: { price: { max: Math.max(1, Math.round(capChaos)) } } },
        },
      },
      sort: { price: 'asc' },
    };
    (query.query.filters as Record<string, unknown>).misc_filters = {
      filters: { corrupted: { option: 'false' }, mirrored: { option: 'false' } },
    };
    const result = await context.tradeClient.searchItems(args.league, query);
    if (!result.result?.length) {
      return { content: [{ type: 'text' as const, text: 'No ' + args.base + ' bases with open ' + open + ' at ilvl ' + ilvl + ' under ' + capDiv + ' divine.' }] };
    }
    const listings = await context.tradeClient.fetchItems(result.result.slice(0, Math.min(20, args.limit ?? 10)), result.id);
    const summary = summarizeListingPrices(listings, rates);
    const toDiv = (chaos: number) => (chaos / chaosPerUnit(rates, 'divine')).toFixed(2);
    const lines = [
      '=== Craft bases: ' + args.base + ' (open ' + open + ', ilvl ' + ilvl + ', ' + args.league + ') ===',
      formatRateSnapshot(rates),
      'Listings: ' + result.total + '; cap ' + capDiv + ' divine',
      summary.fourth !== undefined ? '4th lot: ' + toDiv(summary.fourth) + ' div' : 'No priced lots',
      'Search: ' + getTradeSearchUrl(args.league, result.id),
      '',
    ];
    for (let i = 0; i < Math.min(summary.priced.length, 10); i += 1) {
      const { listing, chaos } = summary.priced[i];
      lines.push((i + 1) + '. ' + (listing.item.name || listing.item.typeLine) + ' ilvl ' + (listing.item.ilvl ?? '?') + ' - ' + toDiv(chaos) + ' div');
    }
    lines.push('', 'Note: bench legality/cost is not checked; verify ilvl and groups before crafting.');
    return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
  });
}
