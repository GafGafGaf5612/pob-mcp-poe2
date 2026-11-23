import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from '@jest/globals';
import { itemListingToPobText, parseItem, stripTradeMarkup } from '../../../src/services/itemParser';

const fixture = (name: string) =>
  JSON.parse(readFileSync(join('tests/fixtures/poe2/trade2', name), 'utf8'));

describe('trade2 item text', () => {
  it('strips trade markup', () => {
    expect(stripTradeMarkup('[Physical|Physical] Damage')).toBe('Physical Damage');
    expect(stripTradeMarkup('+23 to [Armour|Armour]')).toBe('+23 to Armour');
    expect(stripTradeMarkup('[Resistances|Lightning Resistance]')).toBe('Lightning Resistance');
  });

  it('converts a rare bow into PoB2 text', () => {
    const text = itemListingToPobText(fixture('item-bow.json'));
    expect(text).toContain('Item Class: Bows');
    expect(text).toContain('Rarity: Rare');
    expect(text).toContain('Physical Damage:');
    expect(text).toMatch(/Requires: Level \d+/);
    expect(text).not.toContain('[');
    const parsed = parseItem(text);
    expect(parsed.unknown).toEqual([]);
    expect(parsed.explicits.length).toBeGreaterThan(0);
  });

  it('emits sockets and rune mods for a runed item', () => {
    const text = itemListingToPobText(fixture('item-runed-helmet.json'));
    expect(text).toMatch(/^Sockets: S/m);
    expect(text).toMatch(/^Rune: Greater Body Rune$/m);
    expect(text).toContain('{enchant}{rune}+60 to maximum Life');
    const parsed = parseItem(text);
    expect(parsed.runes).toEqual(['Greater Body Rune']);
    expect(parsed.mods.filter((m) => m.type === 'rune')).toHaveLength(3);
  });

  it('keeps the magic affix name and base apart', () => {
    const text = itemListingToPobText(fixture('item-magic-helmet.json'));
    const parsed = parseItem(text);
    expect(parsed.rarity).toBe('MAGIC');
    expect(parsed.base.length).toBeGreaterThan(0);
    expect(parsed.unknown).toEqual([]);
  });

  it('keeps a ring implicit in the implicit budget', () => {
    const text = itemListingToPobText(fixture('item-rare-ring.json'));
    expect(text).toMatch(/^Implicits: 1$/m);
    expect(text).toContain('+8% to all Elemental Resistances');
    const parsed = parseItem(text);
    expect(parsed.mods.filter((m) => m.type === 'implicit')).toHaveLength(1);
    expect(parsed.explicits.length).toBeGreaterThan(0);
  });

  it('falls back to the listed item class when the class entry is not first', () => {
    const text = itemListingToPobText(fixture('item-rare-ring.json'));
    expect(text.split('\n')[0]).toBe('Item Class: Rings');
  });

  it('emits item level and corruption so PoB2 keeps quality and legality', () => {
    const corrupted = { ...fixture('item-rare-ring.json'), ilvl: 82, corrupted: true, mirrored: false };
    const text = itemListingToPobText(corrupted);
    expect(text).toContain('Item Level: 82');
    expect(text).toMatch(/^Corrupted$/m);
    const parsed = parseItem(text);
    expect(parsed.unknown).toEqual([]);
  });
});
