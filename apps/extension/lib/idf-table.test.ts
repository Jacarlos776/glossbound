import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { idf, rankCandidates, type IdfTable } from '@glossbound/core';
import { describe, expect, it } from 'vitest';

const table = JSON.parse(
  readFileSync(join(import.meta.dirname, '../public/idf-zhwiki-jieba-v1.json'), 'utf8'),
) as IdfTable;

describe('bundled word-frequency table', () => {
  it('ranks a rare name above everyday words used more often', () => {
    const tokens = ['知道', '知道', '知道', '什么', '什么', '什么', '石小白', '石小白'];
    expect(rankCandidates(tokens, table)[0]?.zh).toBe('石小白');
  });

  it('treats a word it has never seen as the rarest, and no count exceeds the documents', () => {
    expect(table.df['石小白']).toBeUndefined();
    expect(idf(table, '石小白')).toBeGreaterThan(idf(table, '尸体'));
    expect(Object.values(table.df).every((n) => n > 0 && n <= table.docs)).toBe(true);
  });
});
