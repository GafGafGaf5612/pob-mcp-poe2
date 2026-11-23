import { describe, expect, it } from '@jest/globals';
import { notSupported } from '../../../src/utils/notSupported';

describe('notSupported', () => {
  it('names the tool and the reason', () => {
    const result = notSupported('search_cluster_jewels', 'PoE2 has no cluster jewels');
    expect(result.content[0].text).toBe('notSupported: search_cluster_jewels — PoE2 has no cluster jewels');
  });
});
