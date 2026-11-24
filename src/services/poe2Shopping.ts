/**
 * PoE2 shopping plan: the existing build-needs analysis plus real trade2 bands.
 *
 * One plan object feeds both `generate_shopping_list` and `create_budget_build`,
 * so a slot cannot have one price in the shopping list and another in the budget
 * guide. Slots are priced sequentially and each trade call is spaced by 5 s:
 * trade2's account policy is 3 requests / 5 s (measured header
 * `x-rate-limit-account: 3:5:60`) and the IP policy is 15 requests / 60 s. A
 * three-slot plan makes at most 15 calls.
 */
import type { BuildService } from "./buildService.js";
import { ShoppingListService, type ShoppingList } from "./shoppingListService.js";
import { TradeApiClient } from "./tradeClient.js";
import { formatRateSnapshot, loadPoe2Rates, type Poe2Rates } from "./poe2Rates.js";
import {
  bandRequestForSlot,
  findBand,
  type BandResult,
  type BandTier,
  type BandTrade,
} from "./poe2TradeBands.js";

export interface Poe2ShoppingPlan {
  list: ShoppingList;
  markets: Map<string, BandResult>;
  unpriced: Array<{ slot: string; note: string }>;
  skipped: Array<{ slot: string; note: string }>;
  deferred: Array<{ slot: string; note: string }>;
  rates: Poe2Rates;
  tier: BandTier;
  totalFourthExalted: number;
}

/** Gear slots the trade2 category map can price. */
const PRICEABLE_SLOTS = new Set([
  "Helmet",
  "Body Armour",
  "Gloves",
  "Boots",
  "Belt",
  "Amulet",
  "Ring 1",
  "Ring 2",
  "Weapon 1",
  "Weapon 2",
]);

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
/**
 * 5 s between trade2 calls. The measured account policy is 3/5 s and the IP
 * policy is 15/60 s; a three-slot plan makes at most 15 calls, which stays
 * under both. A tighter pace already earned a 30-minute trade2 penalty.
 */
const TRADE_INTERVAL_MS = 5000;
/** Three slots per call: at most 15 requests, under the 15/60 s IP policy. */
const DEFAULT_MAX_SLOTS = 3;

/** 5 s before every trade2 call: at most 12 requests in any 60 s window. */
function pacedTrade(client: TradeApiClient, paceMs = TRADE_INTERVAL_MS): BandTrade {
  return {
    searchItems: async (league, query) => {
      await sleep(paceMs);
      return client.searchItems(league, query);
    },
    fetchItems: async (ids, queryId) => {
      await sleep(paceMs);
      return client.fetchItems(ids, queryId);
    },
  };
}

/**
 * The league a tool without an explicit league should price against: the first
 * non-Standard/Hardcore id from trade2, named in the answer. A caller that
 * passes a league always wins.
 */
export async function resolvePoe2League(trade: TradeApiClient): Promise<string> {
  const leagues = await trade.getLeagues();
  const picked =
    leagues.result.find((entry) => entry.id && !/standard|hardcore/i.test(entry.id)) ??
    leagues.result[0];
  if (!picked?.id) throw new Error("trade2 returned no leagues; pass the league explicitly");
  return picked.id;
}

/** The trade API rejects anonymous weighted searches; fail before the first call. */
export function requireTradeSession(): void {
  if (!process.env.POE_SESSION_ID) {
    throw new Error(
      "POE_SESSION_ID is required for live trade2 pricing; anonymous searches are not used.",
    );
  }
}

export async function buildPoe2ShoppingPlan(
  deps: {
    buildService: BuildService;
    tradeClient: TradeApiClient;
    league: string;
    tier: BandTier;
    maxSlots?: number;
    /** Test hook: 0 removes the 5 s trade pacing. */
    paceMs?: number;
  },
  buildName: string,
): Promise<Poe2ShoppingPlan> {
  const build = await deps.buildService.readBuild(buildName);
  const list = await new ShoppingListService().generateShoppingList(build, buildName, deps.league, {
    // No universal PoE2 life target exists; do not inherit PoE1's 4500.
    lifeTarget: 0,
  });
  const rates = loadPoe2Rates();
  const markets = new Map<string, BandResult>();
  const unpriced: Poe2ShoppingPlan["unpriced"] = [];
  const skipped: Poe2ShoppingPlan["skipped"] = [];
  const trade = pacedTrade(deps.tradeClient, deps.paceMs);
  let rateLimited: string | null = null;

  const maxSlots = deps.maxSlots ?? DEFAULT_MAX_SLOTS;
  const candidates: Array<{ item: (typeof list.items)[number]; request: NonNullable<ReturnType<typeof bandRequestForSlot>> }> = [];
  for (const item of list.items) {
    if (!PRICEABLE_SLOTS.has(item.slot)) {
      skipped.push({
        slot: item.slot,
        note: "not a priced gear slot (Arm/Leg/Charm/Flask); trade2 pricing covers the ten gear slots",
      });
      continue;
    }
    const current = item.currentItem;
    const request = bandRequestForSlot(
      item.slot,
      deps.tier,
      current ? { baseType: current.baseType } : undefined,
    );
    if (!request) {
      skipped.push({
        slot: item.slot,
        note: "empty weapon slot: no base type to search",
      });
      continue;
    }
    candidates.push({ item, request });
  }
  const selected = new Set(candidates.slice(0, maxSlots).map((entry) => entry.item.slot));
  const deferred: Poe2ShoppingPlan["deferred"] = candidates
    .slice(maxSlots)
    .map((entry) => ({
      slot: entry.item.slot,
      note: `not priced in this call (max ${maxSlots} slots; trade2 rate policy)`,
    }));

  for (const { item, request } of candidates) {
    if (!selected.has(item.slot)) continue;
    if (rateLimited) {
      unpriced.push({ slot: item.slot, note: `skipped after a rate limit: ${rateLimited}` });
      continue;
    }

    try {
      markets.set(item.slot, await findBand(trade, deps.league, rates, request));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      unpriced.push({ slot: item.slot, note: `trade search failed: ${message}` });
      if (/rate limited|retry after|429/i.test(message)) {
        rateLimited = message;
      }
    }
  }

  if (markets.size === 0 && unpriced.length > 0) {
    throw new Error(`No slot could be priced: ${unpriced[0].note}`);
  }

  let totalFourthExalted = 0;
  for (const band of markets.values()) {
    if (band.fourthCheapestExalted !== null) totalFourthExalted += band.fourthCheapestExalted;
  }

  return { list, markets, unpriced, skipped, deferred, rates, tier: deps.tier, totalFourthExalted };
}

const nf = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const fmt = (value: number | null): string => (value === null ? "n/a" : nf.format(value));

const currentText = (plan: Poe2ShoppingPlan, slot: string): string => {
  const item = plan.list.items.find((entry) => entry.slot === slot)?.currentItem;
  if (!item) return "(empty)";
  return `${item.rarity} ${item.name}${item.baseType && item.baseType !== item.name ? ` (${item.baseType})` : ""}`;
};

const bandText = (plan: Poe2ShoppingPlan, band: BandResult): string[] => {
  const lines = [
    `  Market: ${band.total} lots${band.band === "ok" ? "" : ` (band: ${band.band})`}, ` +
      `4th lot: ${fmt(band.fourthCheapestExalted)} ex, median: ${fmt(band.medianExalted)} ex`,
    `  Search: ${band.searchUrl}`,
  ];
  const filters = [
    `life >= ${band.filter.lifeMin}`,
    `elemental resistance >= ${band.filter.resMin}`,
    ...(band.filter.dpsMin ? [`dps >= ${band.filter.dpsMin}`] : []),
    ...(band.filter.priceMaxExalted !== undefined ? [`price <= ${fmt(band.filter.priceMaxExalted)} ex`] : []),
  ];
  lines.push(`  Target (trade filter): ${filters.join(", ")}`);
  if (band.lots.length > 0) {
    const sample = band.lots
      .slice(0, 4)
      .map((lot) => `${fmt(lot.amount)} ${lot.currency}`)
      .join(", ");
    lines.push(`  Cheapest lots: ${sample}`);
  }
  for (const note of band.notes) lines.push(`  Note: ${note}`);
  return lines;
};

export function formatPoe2ShoppingPlan(
  plan: Poe2ShoppingPlan,
  heading = "PoE2 shopping list",
): string {
  const { list, rates } = plan;
  const lines: string[] = [
    `=== ${heading}: ${list.buildName} ===`,
    `League: ${list.league}`,
    `Tier: ${plan.tier}`,
    formatRateSnapshot(rates),
    "",
  ];

  const needs: string[] = [];
  for (const [element, gap] of Object.entries(list.buildNeeds.resistanceGaps)) {
    if (gap > 0) needs.push(`${element} resistance +${Math.ceil(gap)}`);
  }
  const withFourth = [...plan.markets.values()].filter(
    (band) => band.fourthCheapestExalted !== null,
  ).length;
  const totalText =
    withFourth === 0
      ? "n/a (no priced band has a 4th lot)"
      : `${fmt(plan.totalFourthExalted)} ex = ` +
        `${fmt(plan.totalFourthExalted * rates.units.exalted)} chaos = ` +
        `${fmt((plan.totalFourthExalted * rates.units.exalted) / rates.units.divine)} divine`;
  lines.push(
    `Build life: ${fmt(list.buildNeeds.life)} (no universal PoE2 life target is asserted)`,
    `Resistance gaps: ${needs.length > 0 ? needs.join(", ") : "none"}`,
    `Total (priced slots, 4th lots): ${totalText}`,
    `Slots priced: ${plan.markets.size} (with a 4th lot: ${withFourth}); deferred: ${plan.deferred.length}; unpriced: ${plan.unpriced.length}; skipped: ${plan.skipped.length}`,
    "",
  );

  const sections: Array<[string, string[]]> = [
    ["Immediate", list.priorities.immediate],
    ["Short term", list.priorities.shortTerm],
    ["Long term", list.priorities.longTerm],
  ];
  const printed = new Set<string>();

  for (const [title, slots] of sections) {
    const present = slots.filter(
      (slot) => plan.markets.has(slot) || plan.unpriced.some((entry) => entry.slot === slot),
    );
    if (present.length === 0) continue;
    lines.push(`## ${title}`);
    for (const slot of present) {
      printed.add(slot);
      const item = list.items.find((entry) => entry.slot === slot);
      const band = plan.markets.get(slot);
      lines.push("", `### ${slot} — current: ${currentText(plan, slot)}`);
      if (item?.reason.length) lines.push(`Why: ${item.reason.join(", ")}`);
      if (band) {
        lines.push(...bandText(plan, band));
      } else if (item) {
        const guide = slot.startsWith("Weapon")
          ? `same base type (${item.currentItem?.baseType ?? "unknown"}); DPS not filtered`
          : item.recommendations[plan.tier].keyStats.join(", ");
        lines.push(`Recommended stats: ${guide}`);
      }
      const unpriced = plan.unpriced.find((entry) => entry.slot === slot);
      if (unpriced) lines.push(`Unpriced: ${unpriced.note}`);
    }
    lines.push("");
  }

  for (const band of plan.markets.values()) {
    if (printed.has(band.slot)) continue;
    lines.push("", `### ${band.slot} — current: ${currentText(plan, band.slot)}`);
    lines.push(...bandText(plan, band));
  }

  const extraUnpriced = plan.unpriced.filter((entry) => !printed.has(entry.slot));
  if (extraUnpriced.length > 0) {
    lines.push("", "## Unpriced slots");
    for (const entry of extraUnpriced) lines.push(`- ${entry.slot}: ${entry.note}`);
  }

  if (plan.skipped.length > 0) {
    lines.push(
      "",
      `Not priced (${plan.skipped.length}): ` +
        plan.skipped.map((entry) => `${entry.slot} (${entry.note})`).join("; "),
    );
  }

  if (plan.deferred.length > 0) {
    lines.push(
      "",
      `Deferred (${plan.deferred.length}): ` +
        plan.deferred.map((entry) => `${entry.slot} (${entry.note})`).join("; "),
    );
  }

  lines.push(
    "",
    "Not modelled: seller response, 0.5.5h item mods that PoB2 0.23.1 cannot parse, and map-tier availability. Prices are live trade2 listing prices; only the currency rates come from the dated snapshot above.",
  );
  return lines.join("\n");
}
