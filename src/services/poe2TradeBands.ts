/**
 * PoE2 trade bands.
 *
 * A band is one slot's live trade2 query, tightened until it holds 4–20 lots,
 * with the 4th-cheapest lot as the purchase price and the median as context.
 * The query is price-sorted, so the first fetch contains the cheapest lots;
 * the band then caps the price at the 10th fetched lot and re-runs, which is
 * what makes the "4–20" rule measurable instead of aspirational.
 *
 * Prices are converted from the listing currency with the dated
 * `rates_poe2.json`; an unknown currency is excluded and named, never zero.
 */
import { TradeApiClient } from "./tradeClient.js";
import { TradeQueryBuilder } from "./tradeQueryBuilder.js";
import { toChaos, toExalted, type Poe2Rates } from "./poe2Rates.js";

export type BandTier = "budget" | "medium" | "endgame";

export interface BandRequest {
  slot: string;
  category?: string;
  baseType?: string;
  lifeMin: number;
  resMin: number;
  dpsMin?: number;
}

/** The two trade calls a band needs; lets callers pace them without a full client. */
export interface BandTrade {
  searchItems: TradeApiClient["searchItems"];
  fetchItems: TradeApiClient["fetchItems"];
}

export interface BandLot {
  id: string;
  amount: number;
  currency: string;
  chaos: number;
  exalted: number;
  link: string;
}

export interface BandResult {
  slot: string;
  total: number;
  fetched: number;
  lots: BandLot[];
  fourthCheapestExalted: number | null;
  medianExalted: number | null;
  band: "ok" | "weak" | "broad";
  filter: {
    lifeMin: number;
    resMin: number;
    dpsMin?: number;
    priceMaxExalted?: number;
  };
  searchUrl: string;
  notes: string[];
}

interface TierTarget {
  lifeMin: number;
  resMin: number;
}

/**
 * Tier policy, not a game rule: budget/medium/endgame move the pseudo-life and
 * pseudo-total-elemental-resistance minimums. The actual band is whatever the
 * market returns for these filters.
 */
const TIER_TARGETS: Record<BandTier, TierTarget> = {
  budget: { lifeMin: 60, resMin: 60 },
  medium: { lifeMin: 80, resMin: 90 },
  endgame: { lifeMin: 100, resMin: 110 },
};

/** Slots the shopping service exposes, mapped to trade2 categories. */
const SLOT_CATEGORY: Record<string, string> = {
  Helmet: "helmet",
  "Body Armour": "body armour",
  Gloves: "gloves",
  Boots: "boots",
  Belt: "belt",
  Amulet: "amulet",
  "Ring 1": "ring",
  "Ring 2": "ring",
};

export function slotCategory(slot: string): string | null {
  return SLOT_CATEGORY[slot] ?? null;
}

/**
 * A category request for defensive/jewellery slots, a base-type-only request
 * for a weapon the build already wears. PoE2 item text carries no damage/APS
 * lines, so a DPS minimum would be invented; the base type is the axis. An
 * empty weapon slot has no base, so it returns null instead of searching a
 * random weapon class.
 */
export function bandRequestForSlot(
  slot: string,
  tier: BandTier,
  current?: { baseType?: string },
): BandRequest | null {
  const targets = TIER_TARGETS[tier];
  const category = slotCategory(slot);
  if (category) {
    return { slot, category, lifeMin: targets.lifeMin, resMin: targets.resMin };
  }
  if (/^Weapon \d$/i.test(slot) && current?.baseType) {
    return { slot, baseType: current.baseType, lifeMin: 0, resMin: 0 };
  }
  return null;
}

const searchUrl = (league: string, queryId: string): string =>
  `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}/${queryId}`;

const itemUrl = (league: string, queryId: string, itemId: string): string =>
  `${searchUrl(league, queryId)}#${itemId}`;

const median = (values: number[]): number | null => {
  if (values.length === 0) return null;
  const middle = Math.floor(values.length / 2);
  return values.length % 2 === 1
    ? values[middle]
    : (values[middle - 1] + values[middle]) / 2;
};

function buildQuery(request: BandRequest, priceMaxExalted?: number): ReturnType<TradeQueryBuilder["build"]> {
  const builder = new TradeQueryBuilder().withOnlineStatus("online").withSort("price", "asc");

  if (request.category) builder.withType(request.category);
  else if (request.baseType) builder.withType(request.baseType);

  const stats: Array<{ id: string; min: number }> = [];
  if (request.lifeMin > 0) stats.push({ id: "pseudo.pseudo_total_life", min: request.lifeMin });
  if (request.resMin > 0) {
    stats.push({ id: "pseudo.pseudo_total_elemental_resistance", min: request.resMin });
  }
  if (stats.length > 0) builder.withStats(stats);
  if (request.dpsMin && request.dpsMin > 0) builder.withDPS(request.dpsMin);
  if (priceMaxExalted !== undefined) builder.withPriceRange(undefined, priceMaxExalted);

  return builder.build();
}

async function bandOnce(
  trade: BandTrade,
  league: string,
  rates: Poe2Rates,
  request: BandRequest,
  priceMaxExalted?: number,
  fetchLots = true,
): Promise<BandResult> {
  const search = await trade.searchItems(league, buildQuery(request, priceMaxExalted));
  // One fetch covers at most 10 ids; the account policy for trade2 search is
  // 3 requests / 5 s, so a second fetch would starve the rest of the plan.
  const ids = fetchLots ? (search.result ?? []).slice(0, 10) : [];
  const listings = ids.length > 0 ? await trade.fetchItems(ids, search.id) : [];
  const notes: string[] = [];
  const lots: BandLot[] = [];

  for (const listing of listings) {
    const price = listing.listing?.price;
    const amount = Number(price?.amount);
    const currency = price?.currency ? String(price.currency) : "";
    if (!price || !Number.isFinite(amount) || amount <= 0 || currency === "") {
      notes.push(`lot ${listing.id} has no usable price and was excluded`);
      continue;
    }
    try {
      lots.push({
        id: listing.id,
        amount,
        currency,
        chaos: toChaos(rates, amount, currency),
        exalted: toExalted(rates, amount, currency),
        link: itemUrl(league, search.id, listing.id),
      });
    } catch (error) {
      notes.push(
        `lot ${listing.id} (${amount} ${currency}) excluded: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  lots.sort((a, b) => a.exalted - b.exalted);
  const prices = lots.map((lot) => lot.exalted);
  const total = Number(search.total ?? 0);
  const band: BandResult["band"] =
    total < 4 || lots.length < 4 ? "weak" : total > 20 ? "broad" : "ok";

  return {
    slot: request.slot,
    total,
    fetched: listings.length,
    lots,
    fourthCheapestExalted: lots[3]?.exalted ?? null,
    medianExalted: median(prices),
    band,
    filter: {
      lifeMin: request.lifeMin,
      resMin: request.resMin,
      ...(request.dpsMin ? { dpsMin: request.dpsMin } : {}),
      ...(priceMaxExalted !== undefined ? { priceMaxExalted } : {}),
    },
    searchUrl: searchUrl(league, search.id),
    notes,
  };
}

/**
 * Finds the 4–20-lot band for one slot. A weak first search is widened once by
 * 10 life/res; then a price cap at the 10th fetched lot narrows a broad
 * result. A cap that races below 4 lots is discarded in favour of the wide
 * band, and the note says so.
 */
export async function findBand(
  trade: BandTrade,
  league: string,
  rates: Poe2Rates,
  request: BandRequest,
): Promise<BandResult> {
  const notes: string[] = [];
  let effective = { ...request };
  let wide = await bandOnce(trade, league, rates, effective);

  if ((wide.total < 4 || wide.lots.length < 4) && (effective.lifeMin > 0 || effective.resMin > 0)) {
    effective = {
      ...effective,
      lifeMin: Math.max(0, effective.lifeMin - 10),
      resMin: Math.max(0, effective.resMin - 10),
    };
    wide = await bandOnce(trade, league, rates, effective);
    notes.push("widened life/res by 10 because the first band had fewer than 4 priced lots");
  }

  // Broad bands are narrowed to the 10th fetched lot: one extra search, no
  // second fetch, and the resulting band is at most ~10 lots (ties aside).
  const capPrice =
    wide.total > 20 && wide.lots.length >= 4
      ? wide.lots[Math.min(9, wide.lots.length - 1)].exalted
      : null;

  if (capPrice !== null && capPrice > 0) {
    const cap = Math.ceil(capPrice * 100) / 100;
    const capped = await bandOnce(trade, league, rates, effective, cap, false);
    if (capped.total >= 4) {
      return {
        ...wide,
        total: capped.total,
        band: capped.total > 20 ? "broad" : "ok",
        filter: { ...wide.filter, priceMaxExalted: cap },
        searchUrl: capped.searchUrl,
        notes: [
          ...notes,
          ...wide.notes,
          `price-capped at ${cap.toFixed(2)} ex (10th fetched lot; trade2 account limit is 3 requests / 5 s)`,
        ],
      };
    }
    notes.push("price-capped band dropped below 4 lots; kept the wider band");
  }

  return { ...wide, notes: [...notes, ...wide.notes] };
}
