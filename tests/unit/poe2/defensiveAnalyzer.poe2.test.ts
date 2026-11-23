import { describe, expect, it } from '@jest/globals';
import { analyzeDefenses } from '../../../src/defensiveAnalyzer';

const stats = {
  Life: 2807, Mana: 708, EnergyShield: 0, Armour: 8886, Evasion: 571,
  FireResist: 75, ColdResist: 75, LightningResist: 75, ChaosResist: 29,
  MissingFireResist: 0, MissingColdResist: 0, MissingLightningResist: 0, MissingChaosResist: 46,
  Spirit: 100, SpiritUnreserved: -58, SpiritReserved: 100,
  BlockChance: 0, BlockChanceMax: 50, EffectiveBlockChance: 0,
  DeflectChance: 0, EvadeChance: 6, TotalEHP: 10378.47,
};

describe('PoE2 defence analysis', () => {
  it('reports spirit deficit and PoE2 avoidance layers', () => {
    const analysis = analyzeDefenses(stats);
    expect(analysis.avoidance).toMatchObject({ evadeChance: 6, deflectChance: 0, blockChance: 0 });
    expect(analysis.spirit).toMatchObject({ reserved: 100, unreserved: -58 });
    expect(analysis.recommendations.some((rec) => /spirit/i.test(rec.issue))).toBe(true);
  });

  it('never recommends PoE1-only systems', () => {
    const text = JSON.stringify(analyzeDefenses(stats)).toLowerCase();
    for (const banned of [
      'pantheon', 'brine king', 'spell suppression', 'bandit', 'awakened',
      'constitution', 'heart of oak', 'vitality', 'precision', "warlord's mark", 'wicked ward',
      'grace', 'determination', 'amethyst', 'acrobatics', 'of curing',
    ]) {
      expect(text).not.toContain(banned);
    }
  });

  it('uses Missing*Resist for the resistance gap', () => {
    expect(analyzeDefenses(stats).resistances.chaos.missing).toBe(46);
  });
});
