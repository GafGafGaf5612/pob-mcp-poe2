import { describe, expect, it } from '@jest/globals';
import { ValidationService } from '../../../src/services/validationService';

const build = { Build: { className: 'Mercenary', ascendClassName: 'Gemling Legionnaire', level: '93' } } as never;
const stats = {
  Life: 2807, EnergyShield: 0, ManaUnreserved: 708, SpiritUnreserved: -58,
  FireResist: 75, ColdResist: 75, LightningResist: 75, ChaosResist: 29,
  MissingFireResist: 0, MissingColdResist: 0, MissingLightningResist: 0, MissingChaosResist: 46,
};

describe('PoE2 build validation', () => {
  it('flags negative Spirit and the chaos gap', () => {
    const result = new ValidationService().validateBuild(build, null, stats);
    const text = JSON.stringify(result).toLowerCase();
    expect(text).toContain('spirit');
    expect(text).toContain('chaos resistance');
    expect(result.isValid).toBe(false);
  });

  it('does not mention PoE1 systems', () => {
    const text = JSON.stringify(new ValidationService().validateBuild(build, null, stats)).toLowerCase();
    for (const banned of [
      'pantheon', 'brine king', 'spell suppression', 'bandit', 'enlighten', 'awakened',
      'constitution', 'heart of oak', 'vitality', 'precision', "warlord's mark", 'wicked ward',
      'grace', 'determination', 'amethyst', 'acrobatics', 'of curing',
    ]) {
      expect(text).not.toContain(banned);
    }
  });
});
