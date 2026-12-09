import { cut } from 'jieba-wasm';
import { describe, expect, it } from 'vitest';

import { keepToken, segment } from './segment';
import { idf, poolCandidates, rankCandidates, type IdfTable } from './tfidf';

describe('keepToken', () => {
  it('keeps two-plus Han characters only', () => {
    expect(keepToken('石小白')).toBe(true);
    expect(keepToken('灾魔')).toBe(true);
    expect(keepToken('的')).toBe(false); // one character
    expect(keepToken('2024')).toBe(false);
    expect(keepToken('第3章')).toBe(false); // digit
    expect(keepToken('……')).toBe(false); // punctuation
    expect(keepToken('ab')).toBe(false); // no Han
  });
});

describe('segment (real jieba-wasm)', () => {
  it('keeps names whole and drops punctuation and single characters', () => {
    const tokens = segment('我就是命运的主宰，拯救世界的英雄石小白！', cut);
    expect(tokens).toContain('石小白');
    expect(tokens).not.toContain('的');
    expect(tokens.some((t) => /[，！]/.test(t))).toBe(false);
  });
});

describe('rankCandidates', () => {
  const table: IdfTable = { docs: 99, df: { 世界: 90, 英雄: 30 } };

  it('scores tf x idf', () => {
    expect(idf(table, '石小白')).toBeCloseTo(Math.log(100) + 1);
    // 石小白 2 x 5.61, 世界 2 x 1.09 = 2.19, 英雄 1 x 2.17
    const ranked = rankCandidates(['世界', '世界', '石小白', '英雄', '石小白'], table);
    expect(ranked.map((c) => c.zh)).toEqual(['石小白', '世界', '英雄']);
    expect(ranked[0]).toMatchObject({ zh: '石小白', tf: 2 });
  });

  it('excludes known glossary terms and caps at top K', () => {
    const tokens = ['甲乙', '丙丁', '戊己', '石小白'];
    const ranked = rankCandidates(tokens, table, { topK: 2, exclude: new Set(['石小白']) });
    expect(ranked).toHaveLength(2);
    expect(ranked.map((c) => c.zh)).not.toContain('石小白');
  });

  it('breaks ties deterministically', () => {
    const a = rankCandidates(['乙乙', '甲甲'], table).map((c) => c.zh);
    const b = rankCandidates(['甲甲', '乙乙'], table).map((c) => c.zh);
    expect(a).toEqual(b);
  });
});

describe('poolCandidates (Experiment A)', () => {
  it('drops candidates whose token occurs in only one chapter text', () => {
    const per = [
      [
        { zh: '石小白', tf: 5, score: 9 },
        { zh: '沙坑', tf: 3, score: 8 },
      ],
      [{ zh: '单良', tf: 4, score: 9 }],
    ];
    const tokens = [['石小白', '沙坑'], ['石小白', '单良'], ['单良']];
    const pooled = poolCandidates(per, tokens);
    expect(pooled.map((p) => p.zh).sort()).toEqual(['单良', '石小白'].sort());
    expect(pooled.find((p) => p.zh === '石小白')).toMatchObject({
      firstChapter: 1,
      rankedIn: [1],
      occursIn: 2,
    });
    expect(pooled.find((p) => p.zh === '单良')).toMatchObject({ firstChapter: 2, occursIn: 2 });
  });
});
