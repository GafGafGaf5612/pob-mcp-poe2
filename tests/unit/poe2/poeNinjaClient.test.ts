import { readFileSync } from 'node:fs';
import { describe, expect, it, jest, afterEach } from '@jest/globals';
import { normalizeEconomyOverview, PoeNinjaClient } from '../../../src/services/poeNinjaClient';

const raw = JSON.parse(readFileSync('tests/fixtures/poe2/ninja/economy-currency.json', 'utf8'));

describe('poe.ninja PoE2 economy', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('normalizes rates against the feed primary, not a hardcoded base', () => {
    const overview = normalizeEconomyOverview(raw);
    expect(overview.primary).toBe(raw.core.primary);
    const map = new Map(overview.lines.map((line) => [line.id, line.unitsPerPrimary]));
    expect(map.get(overview.primary)).toBe(1);
    const exalted = raw.lines.find((line: { id: string }) => line.id === 'exalted');
    expect(map.get('exalted')).toBeCloseTo(1 / exalted.primaryValue, 6);
  });

  it('answers a conversion in both directions', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify(raw), { status: 200 })));
    const client = new PoeNinjaClient({ cacheTTL: 0 });
    const divines = await client.convert(1, 'divine', 'exalted', 'Forbidden Rites');
    expect(divines).toBeGreaterThan(1);
    const back = await client.convert(divines, 'exalted', 'divine', 'Forbidden Rites');
    expect(back).toBeCloseTo(1, 6);
  });

  it('calls the PoE2 economy endpoint', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response(JSON.stringify(raw), { status: 200 })));
    await new PoeNinjaClient().getEconomyOverview('Forbidden Rites');
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://poe.ninja/poe2/api/economy/exchange/current/overview?league=Forbidden%20Rites&type=Currency',
    );
  });
});
