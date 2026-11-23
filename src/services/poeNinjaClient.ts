/**
 * poe.ninja PoE2 economy client.
 *
 * The PoE2 feed quotes every currency against its own `core.primary` (Divine in
 * the 2026-11-23 snapshot, Exalted in earlier ones), so the code never hardcodes
 * a base. Rates are exposed as "units of X per 1 primary".
 */

export interface EconomyItem {
  id: string;
  name: string;
  detailsId: string;
  category?: string;
}

export interface EconomyLine {
  id: string;
  /** Value of one unit in the feed's primary currency. */
  primaryValue: number;
  /** Units of this currency that make one primary. */
  unitsPerPrimary: number;
}

export interface EconomyOverview {
  primary: string;
  secondary: string;
  items: EconomyItem[];
  lines: EconomyLine[];
}

interface RawEconomyResponse {
  core?: {
    primary?: string;
    secondary?: string;
  };
  items?: Array<Partial<EconomyItem>>;
  lines?: Array<{ id?: string; primaryValue?: number }>;
}

/**
 * Normalize a PoE2 exchange overview into primary-relative rates.
 */
export function normalizeEconomyOverview(data: unknown): EconomyOverview {
  const overview = (data ?? {}) as RawEconomyResponse;
  const primary = overview.core?.primary;
  const secondary = overview.core?.secondary ?? '';
  if (typeof primary !== 'string' || primary.length === 0) {
    throw new Error('poe.ninja PoE2 economy response did not name a primary currency');
  }

  const items: EconomyItem[] = (overview.items ?? [])
    .filter((item): item is EconomyItem =>
      typeof item?.id === 'string' && typeof item?.name === 'string' && typeof item?.detailsId === 'string')
    .map((item) => ({
      id: item.id,
      name: item.name,
      detailsId: item.detailsId,
      category: item.category,
    }));

  const lines: EconomyLine[] = [];
  for (const line of overview.lines ?? []) {
    if (typeof line?.id !== 'string' || typeof line?.primaryValue !== 'number') continue;
    if (!Number.isFinite(line.primaryValue) || line.primaryValue <= 0) continue;
    lines.push({
      id: line.id,
      primaryValue: line.primaryValue,
      unitsPerPrimary: line.id === primary ? 1 : 1 / line.primaryValue,
    });
  }
  if (!lines.some((line) => line.id === primary)) {
    lines.push({ id: primary, primaryValue: 1, unitsPerPrimary: 1 });
  }

  return { primary, secondary, items, lines };
}

export class PoeNinjaClient {
  private readonly baseUrl = 'https://poe.ninja/poe2/api/economy/exchange/current';
  private readonly cache = new Map<string, { data: EconomyOverview; timestamp: number }>();
  private readonly cacheTTL: number;

  constructor(options?: { cacheTTL?: number }) {
    this.cacheTTL = options?.cacheTTL ?? 300_000;
  }

  async getEconomyOverview(league: string): Promise<EconomyOverview> {
    const cacheKey = `economy:${league}`;
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < this.cacheTTL) {
      return cached.data;
    }

    const url = `${this.baseUrl}/overview?league=${encodeURIComponent(league)}&type=Currency`;
    const response = await fetch(url, {
      headers: { 'User-Agent': 'pob-mcp-poe2/1.0' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      throw new Error(`poe.ninja API request failed (${response.status}): ${await response.text()}`);
    }

    const data = normalizeEconomyOverview(await response.json());
    this.cache.set(cacheKey, { data, timestamp: Date.now() });
    return data;
  }

  /**
   * Exchange map in "units per 1 primary", keyed by currency id, name and
   * poe.ninja detailsId so callers can use trade2 ids ("exalted") or names.
   */
  async getExchangeMap(league: string): Promise<Map<string, number>> {
    const overview = await this.getEconomyOverview(league);
    const map = new Map<string, number>();
    map.set(overview.primary, 1);
    for (const line of overview.lines) {
      const item = overview.items.find((candidate) => candidate.id === line.id);
      for (const key of [line.id, item?.name, item?.detailsId]) {
        if (key) map.set(key, line.unitsPerPrimary);
      }
    }
    return map;
  }

  /**
   * @deprecated PoE2 rates are "units per 1 primary", not chaos. Kept as an
   * alias while Plan 3 ports the crafting advisor; prefer {@link getExchangeMap}.
   */
  async getCurrencyExchangeMap(league: string): Promise<Map<string, number>> {
    return this.getExchangeMap(league);
  }

  /** Convert `amount` of `from` into `to` using the feed's single rate. */
  async convert(amount: number, from: string, to: string, league: string): Promise<number> {
    const map = await this.getExchangeMap(league);
    const fromRate = map.get(from);
    const toRate = map.get(to);
    if (!fromRate) throw new Error(`unknown currency "${from}" in the poe.ninja PoE2 feed`);
    if (!toRate) throw new Error(`unknown currency "${to}" in the poe.ninja PoE2 feed`);
    return (amount / fromRate) * toRate;
  }
}
