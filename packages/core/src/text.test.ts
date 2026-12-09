import { describe, expect, it } from 'vitest';

import { splitBatches, splitChapters, splitParagraphs } from './text';

describe('splitParagraphs', () => {
  it('splits on newlines and drops blanks', () => {
    expect(splitParagraphs('甲。\n\n乙。\n   \n丙。')).toEqual(['甲。', '乙。', '丙。']);
  });

  it('handles CRLF and returns empty for blank input', () => {
    expect(splitParagraphs('甲。\r\n乙。')).toEqual(['甲。', '乙。']);
    expect(splitParagraphs('   \n  ')).toEqual([]);
  });
});

describe('splitBatches', () => {
  it('chunks evenly and with a remainder', () => {
    const paras = Array.from({ length: 10 }, (_, i) => `p${i}`);
    expect(splitBatches(paras, 4)).toEqual([
      ['p0', 'p1', 'p2', 'p3'],
      ['p4', 'p5', 'p6', 'p7'],
      ['p8', 'p9'],
    ]);
  });

  it('handles empty input and rejects size < 1', () => {
    expect(splitBatches([], 8)).toEqual([]);
    expect(() => splitBatches(['a'], 0)).toThrow(/>= 1/);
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
