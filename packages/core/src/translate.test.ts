import { describe, expect, it } from 'vitest';

import {
  buildRunBatch,
  ParagraphCountError,
  parsePartialTranslation,
  parseTranslationResponse,
} from './translate';
import type { Term } from './terms';

function term(id: string, zh: string): Term {
  return {
    id,
    novelId: 'n',
    zh,
    en: `EN-${zh}`,
    category: 'setting',
    addedAtChapter: 1,
    createdAt: '',
  };
}

describe('buildRunBatch', () => {
  const terms = [term('a', '林凡'), term('b', '林家'), term('c', '筑基丹')];

  it('none arm selects no rows', () => {
    const b = buildRunBatch(['林凡来了'], 'none', terms);
    expect(b.rows).toEqual([]);
    expect(b.injectedIds).toEqual([]);
  });

  it('whole arm selects every term', () => {
    expect(buildRunBatch(['无关文本'], 'whole', terms).injectedIds).toEqual(['a', 'b', 'c']);
  });

  it('matched arm selects only terms found in this batch', () => {
    expect(buildRunBatch(['林凡来了', '筑基丹'], 'matched', terms).injectedIds).toEqual(['a', 'c']);
  });

  it('rejects an empty batch; a whole chapter is allowed', () => {
    expect(() => buildRunBatch([], 'none', terms)).toThrow(/No paragraphs/);
    expect(buildRunBatch(new Array(168).fill('x'), 'none', terms).prompt).toContain(
      'exactly 168 entries',
    );
  });
});

describe('parsePartialTranslation', () => {
  it('returns only finished paragraphs, however the reply is cut', () => {
    const texts = ['He said "run".', 'C:\\path, [x]', 'Line\nbreak', '', '好。'];
    const full = '```json\n' + JSON.stringify({ paragraphs: texts }, null, 1);
    let most = 0;
    for (let i = 0; i <= full.length; i++) {
      const got = parsePartialTranslation(full.slice(0, i));
      expect(got).toEqual(texts.slice(0, got.length));
      expect(got.length).toBeGreaterThanOrEqual(most);
      most = got.length;
    }
    expect(most).toBe(texts.length);
  });

  it('stops at anything that is not a string and ignores other replies', () => {
    expect(parsePartialTranslation('{"paragraphs": ["A", 5, "B"]}')).toEqual(['A']);
    expect(parsePartialTranslation('{"error": ["A"]}')).toEqual([]);
  });
});

describe('parseTranslationResponse', () => {
  it('returns the paragraphs and ignores extra keys', () => {
    expect(
      parseTranslationResponse({ paragraphs: ['A', 'B'], new_terms: [{ chinese: '甲' }] }, 2),
    ).toEqual(['A', 'B']);
  });

  it('throws ParagraphCountError on mismatch, missing array, and non-objects', () => {
    expect(() => parseTranslationResponse({ paragraphs: ['A'] }, 2)).toThrow(ParagraphCountError);
    expect(() => parseTranslationResponse({ paragraphs: ['A'] }, 2)).toThrow(/mismatch/);
    expect(() => parseTranslationResponse({ paragraphs: 'nope' }, 1)).toThrow(/missing/);
    expect(() => parseTranslationResponse(null, 1)).toThrow(/non-object/);
    expect(() => parseTranslationResponse([1, 2], 2)).toThrow(/non-object/);
  });
});
