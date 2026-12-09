import { describe, expect, it } from 'vitest';

import { parseGuoFengPair } from './guofeng';
import { ValidationError } from './terms';

const ZH = [
  '<BOOK id="114">',
  '<CHAPTER id="55">',
  '林凡来了。',
  '他走了。',
  '<CHAPTER id="56">',
  '筑基丹发光。',
  '<BOOK id="115">',
  '<CHAPTER id="1">',
  '新书开始。',
].join('\n');

const EN = [
  '<BOOK id="114">',
  '<CHAPTER id="55">',
  'Lin Fan came.',
  'He left.',
  '<CHAPTER id="56">',
  'The pill glows.',
  '<BOOK id="115">',
  '<CHAPTER id="1">',
  'New book begins.',
].join('\n');

describe('parseGuoFengPair', () => {
  it('splits chapters with book ids and aligned refs', () => {
    const chapters = parseGuoFengPair(ZH, EN);
    expect(chapters.map((c) => `${c.bookId}/${c.chapterId}`)).toEqual([
      '114/55',
      '114/56',
      '115/1',
    ]);
    expect(chapters[0]).toMatchObject({
      source: ['林凡来了。', '他走了。'],
      ref: ['Lin Fan came.', 'He left.'],
    });
  });

  it('drops pre-tag lines and empty chapters, throws on misalignment', () => {
    const withHeader = `HEADER JUNK\n${ZH}`;
    expect(parseGuoFengPair(withHeader, `HEADER JUNK\n${EN}`)).toHaveLength(3);
    expect(() => parseGuoFengPair('a\nb', 'a')).toThrow(ValidationError);
  });
});
