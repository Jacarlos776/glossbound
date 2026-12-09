import { describe, expect, it } from 'vitest';

import { InMemoryBackend } from './backend';
import { GlossaryService } from './service';
import { NotFoundError, ValidationError } from './terms';

function setup() {
  let n = 0;
  return new GlossaryService(new InMemoryBackend(), {
    newId: () => `id-${++n}`,
    now: () => '2026-11-20T00:00:00.000Z',
  });
}

describe('novels', () => {
  it('creates with a unique slug, or with a caller-chosen key', async () => {
    const svc = setup();
    expect((await svc.createNovel('Absolute Choice')).id).toBe('absolute-choice');
    expect((await svc.createNovel('Absolute Choice')).id).toBe('absolute-choice-2');
    const keyed = await svc.createNovel('绝对选项', {
      id: '69shuba:12345',
      titleEn: 'Absolute Choice',
    });
    expect(keyed).toMatchObject({
      id: '69shuba:12345',
      title: '绝对选项',
      titleEn: 'Absolute Choice',
      glossaryVersion: 1,
      minedChapters: [],
    });
    await expect(svc.createNovel('again', { id: '69shuba:12345' })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(svc.createNovel('  ')).rejects.toBeInstanceOf(ValidationError);
  });

  it('tracks mined chapters once each', async () => {
    const svc = setup();
    const novel = await svc.createNovel('N');
    expect(await svc.isChapterMined(novel.id, 'ch-1')).toBe(false);
    await svc.markChapterMined(novel.id, 'ch-1');
    await svc.markChapterMined(novel.id, 'ch-1');
    expect(await svc.isChapterMined(novel.id, 'ch-1')).toBe(true);
    expect((await svc.requireNovel(novel.id)).minedChapters).toEqual(['ch-1']);
  });

  it('deletes a novel with its terms and reports missing novels', async () => {
    const svc = setup();
    const novel = await svc.createNovel('N');
    await svc.addKeptTerms(novel.id, [{ zh: '石小白', en: 'Shi Xiaobai', category: 'person' }], 1);
    await svc.deleteNovel(novel.id);
    await expect(svc.listTerms(novel.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('addKeptTerms', () => {
  it('stores gate-kept terms as active right away and bumps the version once', async () => {
    const svc = setup();
    const novel = await svc.createNovel('N');
    const added = await svc.addKeptTerms(
      novel.id,
      [
        { zh: '石小白', en: 'Shi Xiaobai', category: 'person' },
        { zh: '灾魔', en: 'Calamity Demon', category: 'setting' },
      ],
      3,
    );
    expect(added.map((t) => [t.zh, t.addedAtChapter])).toEqual([
      ['石小白', 3],
      ['灾魔', 3],
    ]);
    expect((await svc.requireNovel(novel.id)).glossaryVersion).toBe(2);
    expect(await svc.countTerms(novel.id)).toBe(2);
  });

  it('never changes an existing rendering and skips duplicates and one-character terms', async () => {
    const svc = setup();
    const novel = await svc.createNovel('N');
    await svc.addKeptTerms(novel.id, [{ zh: '石小白', en: 'Shi Xiaobai', category: 'person' }], 1);
    const added = await svc.addKeptTerms(
      novel.id,
      [
        { zh: '石小白', en: 'Little White Stone', category: 'person' },
        { zh: '凡', en: 'Fan', category: 'person' },
        { zh: '单良', en: 'Shan Liang', category: 'person' },
        { zh: '单良', en: 'Dan Liang', category: 'person' },
      ],
      2,
    );
    expect(added.map((t) => t.en)).toEqual(['Shan Liang']);
    const terms = await svc.listTerms(novel.id);
    expect(terms.find((t) => t.zh === '石小白')?.en).toBe('Shi Xiaobai');
  });

  it('does not bump the version when nothing new was added', async () => {
    const svc = setup();
    const novel = await svc.createNovel('N');
    expect(await svc.addKeptTerms(novel.id, [], 1)).toEqual([]);
    expect((await svc.requireNovel(novel.id)).glossaryVersion).toBe(1);
  });
});

describe('listTerms filters (read-only glossary viewer)', () => {
  it('searches zh or en and filters by category', async () => {
    const svc = setup();
    const novel = await svc.createNovel('N');
    await svc.addKeptTerms(
      novel.id,
      [
        { zh: '石小白', en: 'Shi Xiaobai', category: 'person' },
        { zh: '星辰学院', en: 'Starlight Academy', category: 'place' },
      ],
      1,
    );
    expect((await svc.listTerms(novel.id, { search: '学院' })).map((t) => t.zh)).toEqual([
      '星辰学院',
    ]);
    expect((await svc.listTerms(novel.id, { search: 'shi' })).map((t) => t.zh)).toEqual(['石小白']);
    expect((await svc.listTerms(novel.id, { category: 'place' })).map((t) => t.zh)).toEqual([
      '星辰学院',
    ]);
  });
});
