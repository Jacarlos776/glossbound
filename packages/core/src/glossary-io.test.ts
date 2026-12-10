import { describe, expect, it } from 'vitest';

import { InMemoryBackend } from './backend';
import {
  GLOSSARY_FORMAT,
  exportGlossary,
  glossaryFileName,
  parseGlossaryFile,
  parseGlossaryText,
} from './glossary-io';
import { GlossaryService } from './service';
import { ValidationError } from './terms';

const NOW = '2026-12-10T00:00:00.000Z';

async function setup() {
  let n = 0;
  const svc = new GlossaryService(new InMemoryBackend(), {
    newId: () => `id-${++n}`,
    now: () => NOW,
  });
  const novel = await svc.createNovel('火影：人在木叶', { titleEn: 'Naruto: Leaf Village Menma' });
  await svc.addKeptTerms(
    novel.id,
    [
      { zh: '木叶', en: 'Konoha', category: 'place' },
      { zh: '面麻', en: 'Menma', category: 'person' },
      { zh: '面麻站', en: 'Menma Station', category: 'place' },
    ],
    1,
  );
  const bad = (await svc.listTerms(novel.id)).find((t) => t.zh === '面麻站')!;
  await svc.deleteTerms(novel.id, [bad.id]);
  return { svc, novelId: novel.id };
}

describe('glossary export and import', () => {
  it('round-trips a glossary, blocked text included, into a new novel', async () => {
    const { svc, novelId } = await setup();
    const file = await exportGlossary(svc, novelId, () => NOW);
    expect(file).toMatchObject({
      format: GLOSSARY_FORMAT,
      version: 1,
      novel: { title: '火影：人在木叶', titleEn: 'Naruto: Leaf Village Menma' },
      blocked: ['面麻站'],
    });
    expect(glossaryFileName(file)).toBe('Naruto-Leaf-Village-Menma.glossary.json');
    expect(glossaryFileName({ novel: { title: 'A\\B/C' } })).toBe('A-B-C.glossary.json');
    expect(glossaryFileName({ novel: { title: '???' } })).toBe('glossary.glossary.json');

    const parsed = parseGlossaryText(JSON.stringify(file));
    const copy = await svc.createNovel('copy');
    const r = await svc.mergeTerms(copy.id, parsed.terms, {
      mode: 'keep-mine',
      blocked: parsed.blocked,
    });
    expect(r).toEqual({ added: 2, updated: 0, unchanged: 0, skipped: 0 });
    const terms = await svc.listTerms(copy.id);
    expect(terms.map((t) => [t.zh, t.en, t.category])).toEqual(
      file.terms.map((t) => [t.zh, t.en, t.category]),
    );
    expect(await svc.listBlocked(copy.id)).toEqual(['面麻站']);
  });

  it("keeps the reader's version by default and uses the file's when asked", async () => {
    const { svc, novelId } = await setup();
    const rows = [
      { zh: '木叶', en: 'Leaf Village', category: 'place' as const },
      { zh: '宇智波', en: 'Uchiha', category: 'organization' as const },
      { zh: '叶', en: 'Leaf', category: 'place' as const }, // one character: skipped
      { zh: '宇智波', en: 'Uchiha clan', category: 'organization' as const }, // repeat: skipped
    ];
    expect(await svc.mergeTerms(novelId, rows, { mode: 'keep-mine' })).toEqual({
      added: 1,
      updated: 0,
      unchanged: 1,
      skipped: 2,
    });
    expect((await svc.listTerms(novelId)).find((t) => t.zh === '木叶')!.en).toBe('Konoha');

    expect(await svc.mergeTerms(novelId, rows, { mode: 'use-file' })).toEqual({
      added: 0,
      updated: 1,
      unchanged: 1,
      skipped: 2,
    });
    expect((await svc.listTerms(novelId)).find((t) => t.zh === '木叶')!.en).toBe('Leaf Village');
  });

  it('unblocks text that an imported file brings back as a term', async () => {
    const { svc, novelId } = await setup();
    await svc.mergeTerms(novelId, [{ zh: '面麻站', en: 'Menma Station', category: 'place' }], {
      mode: 'keep-mine',
    });
    expect(await svc.listBlocked(novelId)).toEqual([]);
  });

  it('rejects files that are not JSON, not a glossary, or from a newer version', () => {
    expect(() => parseGlossaryText('{oops')).toThrow(/not valid JSON/);
    expect(() => parseGlossaryFile([{ zh: '木叶' }])).toThrow(ValidationError);
    expect(() => parseGlossaryFile({ format: 'other', terms: [] })).toThrow(/not a Glossbound/);
    expect(() => parseGlossaryFile({ format: GLOSSARY_FORMAT, version: 99, terms: [] })).toThrow(
      /newer version/,
    );
    expect(() => parseGlossaryFile({ format: GLOSSARY_FORMAT, version: 1 })).toThrow(/term list/);
  });
});
