import { describe, expect, it } from '@jest/globals';
import { parseItem } from '../../../src/services/itemParser';

const runed = [
  'Rarity: RARE',
  'Test Cuirass',
  'Steel Plate',
  'Armour: 274',
  'Quality: 20',
  'Sockets: S',
  'Rune: Greater Body Rune',
  'LevelReq: 65',
  'Implicits: 3',
  '{enchant}{rune}+60 to maximum Life',
  '{enchant}{rune}Bonded: +20 to maximum Life',
  '{enchant}{rune}Bonded: +20 to maximum Mana',
  '+80 to maximum Life',
].join('\n');

describe('PoE2 item text', () => {
  it('reads Sockets and Rune lines', () => {
    const item = parseItem(runed);
    expect(item.runes).toEqual(['Greater Body Rune']);
    expect(item.sockets).toBe(1);
    expect(item.unknown).toEqual([]);
  });

  it('classifies rune lines without swallowing the explicit mod', () => {
    const item = parseItem(runed);
    expect(item.mods.filter((m) => m.type === 'rune')).toHaveLength(3);
    expect(item.explicits.map((m) => m.text)).toEqual(['+80 to maximum Life']);
  });
});
