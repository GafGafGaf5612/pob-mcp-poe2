import fs from 'fs';
import path from 'path';
import { describe, expect, it } from '@jest/globals';
import { parseItem } from '../../../src/services/itemParser';

interface OracleSample {
  label: string;
  raw: string;
  implicits: string[];
  explicits: string[];
  runes: string[];
  runeMods: string[];
  sockets: number;
  unparsed: string[];
}

const oracle: { pobVersion: string | null; treeVersion: string | null; samples: OracleSample[] } =
  JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../fixtures/poe2/item-oracle.json'), 'utf-8'));

describe(`itemParser vs PoB2 ${oracle.pobVersion} (tree ${oracle.treeVersion})`, () => {
  it('captured PoE2 samples', () => {
    expect(oracle.samples.length).toBeGreaterThan(0);
    expect(oracle.pobVersion).toBe('0.26.0');
  });

  it.each(oracle.samples.map((s) => [s.label, s] as const))('agrees with PoB2: %s', (_label, sample) => {
    const parsed = parseItem(sample.raw);
    const byType = (type: string) => parsed.mods.filter((m) => m.type === type).map((m) => m.text);
    expect(sample.unparsed).toEqual([]);
    expect(parsed.unknown).toEqual([]);
    expect(parsed.runes).toEqual(sample.runes);
    expect(parsed.sockets ?? 0).toBe(sample.sockets);
    expect(byType('implicit')).toEqual(sample.implicits);
    expect(byType('rune')).toEqual(sample.runeMods);
    expect(parsed.explicits.map((m) => m.text)).toEqual(sample.explicits);
  });
});
