import { describe, expect, it } from 'vitest';

import {
  bookPrefix,
  chapterKeyFor,
  chapterNumberFromTitle,
  identifyNovel,
  parseChineseNumber,
} from './identity';

describe('identifyNovel', () => {
  it('keys known sites by book id with no user step', () => {
    expect(identifyNovel('https://www.69shuba.com/txt/12345/67890')).toEqual({
      kind: 'known',
      novelId: '69shuba:12345',
      siteName: '69shuba',
    });
    expect(identifyNovel('https://69shuba.tw/book/12345.htm')).toMatchObject({
      novelId: '69shuba:12345',
    });
  });

  it('falls back to a user binding on unknown sites or unparseable URLs', () => {
    expect(identifyNovel('https://novels.example/book/88/3.html')).toEqual({
      kind: 'binding',
      bindingKey: 'https://novels.example/book/88/',
      siteName: null,
    });
    expect(identifyNovel('https://www.69shuba.com/other')).toMatchObject({
      kind: 'binding',
      siteName: '69shuba',
    });
  });
});

describe('bookPrefix / chapterKeyFor', () => {
  it('drops the last path segment and the hash', () => {
    expect(bookPrefix(new URL('https://a.example/x/y/z.html?q=1'))).toBe('https://a.example/x/y/');
    expect(bookPrefix(new URL('https://a.example/z.html'))).toBe('https://a.example/');
    expect(chapterKeyFor('https://a.example/x/1.html?p=2#top')).toBe(
      'https://a.example/x/1.html?p=2',
    );
  });
});

describe('chapter numbers', () => {
  it('parses Chinese and Arabic numerals', () => {
    expect(parseChineseNumber('十二')).toBe(12);
    expect(parseChineseNumber('十')).toBe(10);
    expect(parseChineseNumber('一百零五')).toBe(105);
    expect(parseChineseNumber('两千三百')).toBe(2300);
    expect(parseChineseNumber('一万零一')).toBe(10001);
    expect(parseChineseNumber('abc')).toBeNull();
  });

  it('reads 第N章 titles', () => {
    expect(chapterNumberFromTitle('第一章： 选择吧，少年')).toBe(1);
    expect(chapterNumberFromTitle('第12章 第三个选项')).toBe(12);
    expect(chapterNumberFromTitle('第１２章')).toBe(12);
    expect(chapterNumberFromTitle('楔子')).toBeNull();
  });
});
