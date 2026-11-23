import { describe, expect, it } from '@jest/globals';
import { TradeQueryBuilder } from '../../../src/services/tradeQueryBuilder';

describe('trade2 query builder', () => {
  it('maps PoE2 item types to trade2 categories', () => {
    const category = (type: string) =>
      new TradeQueryBuilder().withType(type).build().query.filters?.type_filters?.filters?.category?.option;
    expect(category('spear')).toBe('weapon.spear');
    expect(category('quarterstaff')).toBe('weapon.warstaff');
    expect(category('focus')).toBe('armour.focus');
    expect(category('charm')).toBe('flask.charm');
  });

  it('omits the price option by default (Exalted Orb equivalent)', () => {
    const price = new TradeQueryBuilder().withPriceRange(1, 5).build()
      .query.filters?.trade_filters?.filters?.price;
    expect(price).toEqual({ min: 1, max: 5 });
    const chaos = new TradeQueryBuilder().withPriceRange(1, 5, 'chaos').build()
      .query.filters?.trade_filters?.filters?.price;
    expect(chaos?.option).toBe('chaos');
  });

  it('uses equipment_filters for defence and spirit', () => {
    const filters = new TradeQueryBuilder()
      .withDefenses({ min: 500 }, { min: 100 }, { min: 50 })
      .withSpirit(30)
      .build().query.filters as any;
    expect(filters.equipment_filters.filters).toMatchObject({
      ar: { min: 500 }, ev: { min: 100 }, es: { min: 50 }, spirit: { min: 30 },
    });
    expect(filters.armour_filters).toBeUndefined();
  });

  it('refuses PoE1 link and colour socket filters', () => {
    expect(() => new TradeQueryBuilder().withLinks(5)).toThrow(/no links/);
    expect(() => new TradeQueryBuilder().withSockets(1, 1, 1, 0)).toThrow(/rune sockets/);
  });

  it('keeps pseudo resistance ids and and-group stats', () => {
    const q = new TradeQueryBuilder().withResistances({ fire: 40, cold: 40, lightning: 40 }).build();
    expect(q.query.stats?.[0].filters.map((f) => f.id)).toEqual([
      'pseudo.pseudo_total_fire_resistance',
      'pseudo.pseudo_total_cold_resistance',
      'pseudo.pseudo_total_lightning_resistance',
    ]);
  });
});
