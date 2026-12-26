import { describe, expect, it } from 'vitest';

import { packBatches } from './text';

describe('packBatches', () => {
  const ten = (n: number) => Array.from({ length: n }, () => '一二三四五六七八九十');

  it('keeps everything in one batch when it fits', () => {
    expect(packBatches(ten(5), 50, 100)).toHaveLength(1);
  });

  it('splits over the character cap into similar-sized batches', () => {
    // 110 characters with a 100 cap: two batches of 60 and 50, not 100 and 10.
    expect(packBatches(ten(11), 50, 100).map((b) => b.length)).toEqual([6, 5]);
  });

  it('still respects the paragraph limit', () => {
    expect(packBatches(ten(5), 2, 1000).map((b) => b.length)).toEqual([2, 2, 1]);
  });

  it('gives an oversized paragraph its own batch and rejects bad limits', () => {
    const long = 'x'.repeat(300);
    expect(packBatches(['a', long, 'b'], 50, 100)).toEqual([['a'], [long], ['b']]);
    expect(packBatches([], 8, 100)).toEqual([]);
    expect(() => packBatches(['a'], 0, 100)).toThrow(/>= 1/);
    expect(() => packBatches(['a'], 1, 0)).toThrow(/>= 1/);
  });
});
