import { describe, expect, it } from '@jest/globals';
import { StatMapper } from '../../../src/services/statMapper';
import { TRADE2_STATS } from '../../../src/data/trade2Stats.generated';

describe('PoE2 stat mapper', () => {
  it('loads the full trade2 feed (groups flattened)', () => {
    expect(TRADE2_STATS.length).toBeGreaterThan(7000);
    expect(TRADE2_STATS.some((s) => s.type === 'pseudo')).toBe(true);
    expect(TRADE2_STATS.some((s) => s.id === 'pseudo.pseudo_total_life')).toBe(true);
    expect(TRADE2_STATS.some((s) => s.id.startsWith('rune.'))).toBe(true);
  });

  it('finds a pseudo stat by its trade text', () => {
    const hit = new StatMapper().fuzzySearch('total maximum life')[0];
    expect(hit.tradeId).toBe('pseudo.pseudo_total_life');
    expect(hit.category).toBe('pseudo');
  });

  it('searches by trade id', () => {
    const hit = new StatMapper().fuzzySearch('rune.stat_3299347043')[0];
    expect(hit.tradeId).toBe('rune.stat_3299347043');
  });
});
