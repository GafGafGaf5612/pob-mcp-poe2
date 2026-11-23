import { describe, it, expect, jest, afterEach } from '@jest/globals';
import { TradeApiClient, normalizeModArray } from '../../src/services/tradeClient';

interface MakeRequestShim {
  makeRequest(method: string, url: string, body?: unknown): Promise<unknown>;
}

describe('TradeApiClient.fetchItems batching', () => {
  it('splits lists above the 10-id API cap into sequential batched requests', async () => {
    const client = new TradeApiClient({ requestsPerSecond: 1000 });
    const urls: string[] = [];
    const shim = client as unknown as MakeRequestShim;
    jest.spyOn(shim, 'makeRequest').mockImplementation(async (_method: string, url: string) => {
      urls.push(url);
      const ids = new URL(url, 'https://x').pathname.replace('/api/trade2/fetch/', '').split(',');
      return { result: ids.map((id: string) => ({ id })) };
    });

    const ids = Array.from({ length: 25 }, (_, i) => `id${i}`);
    const items = await client.fetchItems(ids, 'q1');

    expect(items).toHaveLength(25);
    expect(urls).toHaveLength(3);
    for (const u of urls) {
      const n = new URL(u, 'https://x').pathname.replace('/api/trade/fetch/', '').split(',').length;
      expect(n).toBeLessThanOrEqual(10);
    }
    // order preserved: consumers rank by position
    expect(items.map((i) => (i as { id: string }).id)).toEqual(ids);
  });

  it('passes short lists through as a single request', async () => {
    const client = new TradeApiClient({ requestsPerSecond: 1000 });
    const shim = client as unknown as MakeRequestShim;
    const spy = jest.spyOn(shim, 'makeRequest').mockImplementation(async (_m: string, url: string) => {
      const ids = new URL(url, 'https://x').pathname.replace('/api/trade2/fetch/', '').split(',');
      return { result: ids.map((id: string) => ({ id })) };
    });
    const items = await client.fetchItems(['a', 'b', 'c']);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(items).toHaveLength(3);
  });
});

interface CacheShim {
  cache: Map<string, unknown>;
}

describe('TradeApiClient response cache bounds', () => {
  it('evicts oldest entries instead of growing without limit', async () => {
    const client = new TradeApiClient({ requestsPerSecond: 1000 });
    const shim = client as unknown as CacheShim;
    const put = (client as unknown as {
      putInCache(key: string, data: unknown, ttl: number): void;
    }).putInCache.bind(client);

    for (let i = 0; i < 260; i++) put(`k${i}`, i, 300_000);

    expect(shim.cache.size).toBe(200);
    // Oldest-by-insertion dropped first; newest retained.
    expect(shim.cache.has('k0')).toBe(false);
    expect(shim.cache.has('k259')).toBe(true);
  });

  it('a cache hit refreshes recency so hot entries survive eviction', async () => {
    const client = new TradeApiClient({ requestsPerSecond: 1000 });
    const shim = client as unknown as CacheShim;
    const internals = client as unknown as {
      putInCache(key: string, data: unknown, ttl: number): void;
      getFromCache<T>(key: string): T | null;
    };

    internals.putInCache('hot', 'value', 300_000);
    for (let i = 0; i < 199; i++) internals.putInCache(`k${i}`, i, 300_000);
    expect(internals.getFromCache<string>('hot')).toBe('value');
    internals.putInCache('push', 0, 300_000); // triggers one eviction
    internals.putInCache('push2', 0, 300_000);

    // Without the read-refresh, 'hot' (first inserted) would be the first
    // eviction victim; with it, the two pushes evict k0/k1 instead.
    expect(internals.getFromCache<string>('hot')).toBe('value');
    expect(shim.cache.has('k0')).toBe(false);
  });
});

describe('TradeApiClient transient retry (exponential backoff)', () => {
  const okResponse = (payload: unknown) =>
    new Response(JSON.stringify(payload), { status: 200 });

  const fastClient = (opts?: { maxRetries?: number }) =>
    new TradeApiClient({ requestsPerSecond: 1000, retryBaseDelayMs: 1, ...opts });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('retries a connection failure and succeeds on the next attempt', async () => {
    const client = fastClient();
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }))
      .mockResolvedValueOnce(okResponse({ result: [] }));

    await expect(client.getLeagues()).resolves.toBeDefined();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('retries 5xx responses (Cloudflare flakes) until success', async () => {
    const client = fastClient();
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
      .mockResolvedValueOnce(okResponse({ result: [] }));

    await expect(client.getLeagues()).resolves.toBeDefined();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('gives up after maxRetries and surfaces the 5xx error', async () => {
    const client = fastClient({ maxRetries: 2 });
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response('down', { status: 500 }));

    await expect(client.getLeagues()).rejects.toThrow(/500/);
    expect(fetchSpy).toHaveBeenCalledTimes(3); // 1 + 2 retries
  });

  it('does NOT retry a 400 — the same bad query will fail again', async () => {
    const client = fastClient();
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('bad query', { status: 400 }));

    await expect(client.getLeagues()).rejects.toThrow(/400/);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('backs off exponentially between attempts', async () => {
    const client = new TradeApiClient({ requestsPerSecond: 1000, retryBaseDelayMs: 20 });
    jest.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(okResponse({ result: [] }));

    const started = Date.now();
    await client.getLeagues();
    const elapsed = Date.now() - started;
    // base*2^0 + base*2^1 = 60ms minimum for two retries at base 20
    expect(elapsed).toBeGreaterThanOrEqual(55);
  });
});

describe('normalizeModArray / fetchItems mod normalization', () => {
  it('turns string and object-style mods into strings', () => {
    expect(normalizeModArray(['+10 to Strength', { description: '+20 to Dexterity', hash: 'x', mods: [] }]))
      .toEqual(['+10 to Strength', '+20 to Dexterity']);
    expect(normalizeModArray(undefined)).toEqual([]);
  });

  it('normalizes mods at the fetchItems boundary', async () => {
    const client = new TradeApiClient({ requestsPerSecond: 1000 });
    jest.spyOn(client as unknown as MakeRequestShim, 'makeRequest').mockResolvedValue({
      result: [{ id: 'a', item: { explicitMods: ['+10 to Strength', { description: '+20 to Dexterity' }] } }],
    });
    const [listing] = await client.fetchItems(['a']);
    expect((listing.item as { explicitMods: string[] }).explicitMods).toEqual(['+10 to Strength', '+20 to Dexterity']);
  });
});

describe('trade2 transport', () => {
  const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('searches the poe2 realm and sends the session cookie', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(() => ok({ id: 'q1', result: [], total: 0 }));
    process.env.POE_SESSION_ID = 'test-session';
    try {
      const client = new TradeApiClient({ requestsPerSecond: 100 });
      await client.searchItems('Forbidden Rites', { query: { status: { option: 'online' }, filters: {} } } as never);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('https://www.pathofexile.com/api/trade2/search/poe2/Forbidden%20Rites');
      expect((init.headers as Record<string, string>).Cookie).toBe('POESESSID=test-session');
    } finally {
      delete process.env.POE_SESSION_ID;
    }
  });

  it('fetches with query id and realm', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(() => ok({ result: [] }));
    const client = new TradeApiClient({ requestsPerSecond: 100 });
    await client.fetchItems(['a', 'b'], 'q1');
    expect(fetchMock.mock.calls[0][0]).toBe('https://www.pathofexile.com/api/trade2/fetch/a,b?query=q1&realm=poe2');
  });

  it('reads league data for the poe2 realm', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(() =>
      ok({ result: [{ id: 'Forbidden Rites', realm: 'poe2', text: 'Forbidden Rites' }] }));
    const client = new TradeApiClient({ requestsPerSecond: 100 });
    const leagues = await client.getLeagues();
    expect(fetchMock.mock.calls[0][0]).toBe('https://www.pathofexile.com/api/trade2/data/leagues');
    expect(leagues.result[0].realm).toBe('poe2');
  });

  it('treats 429 as final and does not retry', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(new Response('rate limited', { status: 429, headers: { 'Retry-After': '7' } })));
    const client = new TradeApiClient({ requestsPerSecond: 100, maxRetries: 3, retryBaseDelayMs: 1 });
    await expect(client.searchItems('Forbidden Rites', { query: { filters: {} } } as never)).rejects.toThrow(/Rate limited/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

