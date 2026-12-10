import { describe, expect, it } from 'vitest';

import { packBatches, splitChapters, splitParagraphs } from './text';

describe('splitParagraphs', () => {
  it('splits on newlines and drops blanks', () => {
    expect(splitParagraphs('甲。\n\n乙。\n   \n丙。')).toEqual(['甲。', '乙。', '丙。']);
  });

  it('handles CRLF and returns empty for blank input', () => {
    expect(splitParagraphs('甲。\r\n乙。')).toEqual(['甲。', '乙。']);
    expect(splitParagraphs('   \n  ')).toEqual([]);
  });
});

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

describe('splitChapters', () => {
  it('splits on === markers with titles', () => {
    const out = splitChapters('=== Ch 1 ===\n甲。\n=== Ch 2 ===\n乙。\n丙。');
    expect(out).toEqual([
      { title: 'Ch 1', text: '甲。' },
      { title: 'Ch 2', text: '乙。\n丙。' },
    ]);
  });

  it('numbers untitled segments and drops empties', () => {
    const out = splitChapters('前言。\n=== 中 ===\n文。\n\n\n=== 后 ===\n尾。');
    expect(out.map((c) => c.title)).toEqual(['Chapter 1', '中', '后']);
    const dropped = splitChapters('前言。\n=== 空 ===\n\n\n=== 后 ===\n尾。');
    expect(dropped.map((c) => c.title)).toEqual(['Chapter 1', '后']);
  });

  it('treats marker-less input as one chapter, blank as none', () => {
    expect(splitChapters('只有正文。')).toEqual([{ title: 'Chapter 1', text: '只有正文。' }]);
    expect(splitChapters('   \n  ')).toEqual([]);
  });
});
