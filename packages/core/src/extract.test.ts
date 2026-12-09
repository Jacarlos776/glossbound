import { describe, expect, it } from 'vitest';

import {
  buildExtractPrompt,
  expectedSlots,
  parseExtractResponse,
  type ExtractItem,
} from './extract';
import type { Term } from './terms';

function term(zh: string, en = `EN-${zh}`): Term {
  return { id: zh, novelId: 'n', zh, en, category: 'person', addedAtChapter: 1, createdAt: '' };
}
const TERMS = [term('石小白', 'Shi Xiaobai'), term('灾魔', 'Calamity Demon'), term('学院')];

const ITEMS: ExtractItem[] = [
  {
    source: '石小白看着灾魔，石小白笑了。',
    translation: 'Shi Xiaobai looked at the disaster demon, and Xiaobai smiled.',
  },
  { source: '没有术语的段落。', translation: 'A paragraph with no terms.' },
  { source: '灾魔来了。', translation: 'The demon came.' },
];

describe('expectedSlots', () => {
  it('lists every occurrence per paragraph using the matcher', () => {
    expect(expectedSlots(ITEMS, TERMS)).toEqual([
      { p: 0, zh: '石小白', occurrence: 1 },
      { p: 0, zh: '灾魔', occurrence: 1 },
      { p: 0, zh: '石小白', occurrence: 2 },
      { p: 2, zh: '灾魔', occurrence: 1 },
    ]);
  });
});

describe('buildExtractPrompt', () => {
  it('reproduces Appendix A.3 for a single paragraph and never shows English targets', () => {
    const items = [ITEMS[0]!];
    const p = buildExtractPrompt(items, expectedSlots(items, TERMS))!;
    expect(p).toContain('Below are a Chinese paragraph, its English translation, and');
    expect(p).toContain('Terms: 石小白 (2 occurrences), 灾魔');
    expect(p).toContain('{"renderings": [{"zh": "...", "occurrence": 1, "en": "..."}]}');
    expect(p).not.toContain('Calamity Demon');
  });

  it('numbers only the paragraphs that hold terms in the chapter variant', () => {
    const p = buildExtractPrompt(ITEMS, expectedSlots(ITEMS, TERMS))!;
    expect(p).toContain('[0]\nChinese: 石小白看着灾魔');
    expect(p).toContain('[2]\nChinese: 灾魔来了。');
    expect(p).not.toContain('[1]');
  });

  it('returns null when nothing needs extracting', () => {
    expect(buildExtractPrompt([ITEMS[1]!], [])).toBeNull();
  });
});

describe('parseExtractResponse', () => {
  it('aligns answers to slots and flags words not found in the translation', () => {
    const slots = expectedSlots(ITEMS, TERMS);
    const { renderings, warnings } = parseExtractResponse(
      {
        renderings: [
          { p: 0, zh: '石小白', occurrence: 1, en: 'Shi Xiaobai' },
          { p: 0, zh: '灾魔', occurrence: 1, en: 'disaster demon' },
          { p: 0, zh: '石小白', occurrence: 2, en: 'Little White' }, // not in the translation
          { p: 9, zh: '灾魔', occurrence: 1, en: 'x' }, // unknown slot, ignored
        ],
      },
      ITEMS,
      slots,
    );
    expect(renderings.map((r) => [r.p, r.zh, r.occurrence, r.status])).toEqual([
      [0, '石小白', 1, 'rendered'],
      [0, '灾魔', 1, 'rendered'],
      [0, '石小白', 2, 'not-in-translation'],
      [2, '灾魔', 1, 'missing'],
    ]);
    expect(warnings).toContain('1 slot(s) unanswered');
  });

  it('treats null as untranslated and reads single-paragraph answers without p', () => {
    const items = [ITEMS[2]!];
    const { renderings } = parseExtractResponse(
      { renderings: [{ zh: '灾魔', occurrence: 1, en: null }] },
      items,
      expectedSlots(items, TERMS),
    );
    expect(renderings).toEqual([
      { p: 0, zh: '灾魔', occurrence: 1, en: null, status: 'untranslated' },
    ]);
  });
});
