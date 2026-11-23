import { describe, expect, it } from '@jest/globals';
import { StatMapper } from '../../src/services/statMapper.js';

describe('StatMapper trade2 catalog', () => {
  const mapper = new StatMapper();
  const ids = (query: string) => mapper.fuzzySearch(query, 5).map((m) => m.tradeId);

  it('matches life through its trade2 text', () => {
    const hits = ids('total maximum life');
    expect(hits).toContain('pseudo.pseudo_total_life');
  });

  it('matches energy shield phrasing', () => {
    expect(ids('total maximum energy shield')).toContain('pseudo.pseudo_total_energy_shield');
  });

  it('matches resistance phrasing', () => {
    expect(ids('total fire resistance')).toContain('pseudo.pseudo_total_fire_resistance');
  });

  it('returns nothing for gibberish instead of noise', () => {
    expect(mapper.fuzzySearch('zzqqxx', 5)).toEqual([]);
  });
});
