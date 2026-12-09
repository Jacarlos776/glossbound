import { describe, expect, it } from 'vitest';

import { assemblePrompt } from './prompts';
import type { Term } from './terms';

function term(id: string, zh: string, en: string): Term {
  return { id, novelId: 'n', zh, en, category: 'person', addedAtChapter: 1, createdAt: '' };
}

const PARAS = ['林凡起身。', '他看向远方。'];

describe('assemblePrompt (Appendix A.2)', () => {
  it('none arm has no glossary block and keeps the source verbatim', () => {
    const { text, injectedIds } = assemblePrompt(PARAS, 'none', [term('a', '林凡', 'Lin Fan')]);
    expect(injectedIds).toEqual([]);
    expect(text).not.toContain('GLOSSARY');
    expect(text).toContain('<p0>林凡起身。</p0>\n<p1>他看向远方。</p1>');
    expect(text).toContain('Return only JSON: {"paragraphs": ["...", ...]}');
    expect(text).toContain('The array must have exactly 2 entries, in the same order.');
  });

  it('never asks the model to propose new terms', () => {
    expect(assemblePrompt(PARAS, 'matched', [term('a', '林凡', 'Lin Fan')]).text).not.toMatch(
      /new_terms/,
    );
  });

  it('whole arm injects every given row in A.2 format', () => {
    const rows = [term('a', '林凡', 'Lin Fan'), term('b', '林家', 'Lin Clan')];
    const { text, injectedIds } = assemblePrompt(PARAS, 'whole', rows);
    expect(injectedIds).toEqual(['a', 'b']);
    expect(text).toContain(
      'GLOSSARY. Use these exact English translations:\n- Lin Fan (林凡) [person]\n- Lin Clan (林家) [person]',
    );
  });

  it('a glossary arm with no rows gets the plain prompt', () => {
    expect(assemblePrompt(PARAS, 'matched', []).text).toBe(assemblePrompt(PARAS, 'none', []).text);
  });

  it('the arms differ only in the glossary block', () => {
    const rows = [term('b', '林家', 'Lin Clan')];
    const none = assemblePrompt(PARAS, 'none', []).text;
    const matched = assemblePrompt(PARAS, 'matched', rows).text;
    expect(
      matched.replace(
        'GLOSSARY. Use these exact English translations:\n- Lin Clan (林家) [person]\n\n',
        '',
      ),
    ).toBe(none);
  });
});
