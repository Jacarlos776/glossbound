import { GlossaryService, InMemoryBackend, exportGlossary } from '@glossbound/core';
import { describe, expect, it } from 'vitest';

import { importGlossary, importSummary, saveDraft } from './glossary-edit';

async function setup() {
  const svc = new GlossaryService(new InMemoryBackend());
  const novel = await svc.createNovel('火影');
  return { svc, novelId: novel.id };
}

describe('saveDraft', () => {
  it('adds a new term, then updates it by id', async () => {
    const { svc, novelId } = await setup();
    const added = await saveDraft(svc, novelId, { zh: '木叶', en: 'Konoha', category: 'place' });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    const updated = await saveDraft(svc, novelId, {
      id: added.term.id,
      zh: '木叶',
      en: 'Leaf Village',
      category: 'place',
    });
    expect(updated).toMatchObject({ ok: true, term: { en: 'Leaf Village' } });
    expect(await svc.countTerms(novelId)).toBe(1);
  });

  it('returns a readable error instead of throwing', async () => {
    const { svc, novelId } = await setup();
    expect(await saveDraft(svc, novelId, { zh: '叶', en: 'Leaf', category: 'place' })).toEqual({
      ok: false,
      error: 'Chinese terms need at least two characters.',
    });
    expect(
      await saveDraft(svc, novelId, { id: 'gone', zh: '木叶', en: 'Konoha', category: 'place' }),
    ).toEqual({ ok: false, error: 'This term no longer exists. Reload the glossary.' });
  });
});

describe('importGlossary', () => {
  it('imports an exported file and summarises the result', async () => {
    const { svc, novelId } = await setup();
    await svc.addTerm(novelId, { zh: '木叶', en: 'Konoha', category: 'place' });
    const text = JSON.stringify(await exportGlossary(svc, novelId));
    const other = await svc.createNovel('copy');
    expect(await importGlossary(svc, other.id, text, 'keep-mine')).toEqual({
      ok: true,
      message: 'Imported: 1 added.',
    });
    expect(await importGlossary(svc, other.id, text, 'keep-mine')).toEqual({
      ok: true,
      message: 'Imported: 0 added, 1 already there.',
    });
  });

  it('reports a file that is not a glossary', async () => {
    const { svc, novelId } = await setup();
    expect(await importGlossary(svc, novelId, '[1, 2]', 'keep-mine')).toEqual({
      ok: false,
      message: 'This file is not a Glossbound glossary.',
    });
  });

  it('lists every count that is not zero', () => {
    expect(importSummary({ added: 2, updated: 1, unchanged: 3, skipped: 1 })).toBe(
      'Imported: 2 added, 1 updated, 3 already there, 1 skipped (invalid or repeated).',
    );
  });
});
