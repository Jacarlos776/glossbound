import { describe, expect, it } from 'vitest';

import { findMatches, findOccurrences } from './matcher';
import type { Term } from './terms';

function term(zh: string, id = zh): Term {
  return {
    id,
    novelId: 'n',
    zh,
    en: `EN(${zh})`,
    category: 'person',
    addedAtChapter: 1,
    createdAt: '',
  };
}

describe('findOccurrences (leftmost-longest, non-overlapping)', () => {
  it('takes the longest term at a position and does not re-match inside it', () => {
    const terms = [term('林凡'), term('林凡哥'), term('凡哥')];
    const occ = findOccurrences('林凡哥来了，凡哥也来了', terms);
    expect(occ.map((o) => [o.term.zh, o.start, o.end])).toEqual([
      ['林凡哥', 0, 3],
      ['凡哥', 6, 8],
    ]);
  });

  it('does not inject a short term that only appears nested in a longer match', () => {
    const terms = [term('星辰学院'), term('学院')];
    expect(findMatches('他走进星辰学院', terms).map((t) => t.zh)).toEqual(['星辰学院']);
    expect(findMatches('星辰学院和学院', terms).map((t) => t.zh)).toEqual(['星辰学院', '学院']);
  });

  it('never matches one-character terms', () => {
    expect(findMatches('凡人林凡', [term('凡'), term('林凡')]).map((t) => t.zh)).toEqual(['林凡']);
  });

  it('falls back to the next start when a longer prefix dead-ends', () => {
    // 石小 is a trie prefix of 石小白 but not a term; 小白 must still match at 1.
    const occ = findOccurrences('石小黑和小白', [term('石小白'), term('小白')]);
    expect(occ.map((o) => [o.term.zh, o.start])).toEqual([['小白', 4]]);
  });

  it('counts every occurrence, in code points', () => {
    const occ = findOccurrences('𠀋石小白，石小白', [term('石小白')]);
    expect(occ.map((o) => o.start)).toEqual([1, 5]);
  });

  it('returns distinct terms in first-occurrence order', () => {
    const terms = [term('筑基丹'), term('林家'), term('林凡')];
    expect(findMatches('林凡拿走了林家的筑基丹，林凡', terms).map((t) => t.zh)).toEqual([
      '林凡',
      '林家',
      '筑基丹',
    ]);
  });

  it('handles empty input', () => {
    expect(findMatches('', [term('林家')])).toEqual([]);
    expect(findMatches('林家', [])).toEqual([]);
  });
});
