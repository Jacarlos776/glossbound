import { describe, expect, it } from 'vitest';

import { InMemoryBatchCache, fnv1a, hashPrompt } from './cache';

describe('fnv1a / hashPrompt', () => {
  it('is deterministic', () => {
    expect(fnv1a('林凡')).toBe(fnv1a('林凡'));
    expect(hashPrompt('m', 'p')).toBe(hashPrompt('m', 'p'));
  });

  it('changes with the model or any prompt text', () => {
    const base = hashPrompt('m', '<p0>甲。</p0>');
    expect(hashPrompt('m', '<p0>乙。</p0>')).not.toBe(base);
    expect(hashPrompt('m2', '<p0>甲。</p0>')).not.toBe(base);
  });
});

describe('InMemoryBatchCache', () => {
  it('round-trips and evicts oldest beyond cap', async () => {
    const cache = new InMemoryBatchCache(2);
    await cache.put('k1', ['a']);
    await cache.put('k2', ['b']);
    expect(await cache.get('k1')).toEqual(['a']);
    await cache.put('k3', ['c']);
    expect(await cache.get('k1')).toBeUndefined();
    expect(await cache.get('k3')).toEqual(['c']);
  });

  it('misses on unknown keys', async () => {
    expect(await new InMemoryBatchCache().get('nope')).toBeUndefined();
  });
});
