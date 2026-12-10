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

describe('reader edits', () => {
  async function withTerms() {
    const svc = setup();
    const novel = await svc.createNovel('火影');
    await svc.addKeptTerms(
      novel.id,
      [
        { zh: '面麻站', en: 'Menma Station', category: 'place' },
        { zh: '木叶', en: 'Konoha', category: 'place' },
      ],
      3,
    );
    const [mis, leaf] = await svc.listTerms(novel.id);
    return { svc, novelId: novel.id, mis: mis!, leaf: leaf! };
  }

  it('adds a term by hand, marked as the reader’s, and unblocks it', async () => {
    const { svc, novelId, leaf } = await withTerms();
    await svc.deleteTerms(novelId, [leaf.id]);
    const t = await svc.addTerm(novelId, { zh: ' 木叶 ', en: ' Leaf Village ', category: 'place' });
    expect(t).toMatchObject({
      zh: '木叶',
      en: 'Leaf Village',
      source: 'user',
      addedAtChapter: null,
    });
    expect(await svc.listBlocked(novelId)).toEqual([]);
  });

  it('rejects a duplicate, one-character or incomplete term', async () => {
    const { svc, novelId } = await withTerms();
    await expect(svc.addTerm(novelId, { zh: '木叶', en: 'x', category: 'place' })).rejects.toThrow(
      ValidationError,
    );
    await expect(svc.addTerm(novelId, { zh: '叶', en: 'Leaf', category: 'place' })).rejects.toThrow(
      /two characters/,
    );
    await expect(svc.addTerm(novelId, { zh: '鸣人', en: ' ', category: 'person' })).rejects.toThrow(
      /English/,
    );
    await expect(
      svc.addTerm(novelId, { zh: '鸣人', en: 'Naruto', category: 'hero' as never }),
    ).rejects.toThrow(/category/);
  });

  it('edits a term, blocks a replaced Chinese text and bumps the version', async () => {
    const { svc, novelId, mis } = await withTerms();
    const before = (await svc.requireNovel(novelId)).glossaryVersion;
    const t = await svc.updateTerm(novelId, mis.id, {
      zh: '面麻',
      en: 'Menma',
      category: 'person',
    });
    expect(t).toMatchObject({ id: mis.id, zh: '面麻', en: 'Menma', category: 'person' });
    expect(t.updatedAt).toBeDefined();
    expect(await svc.listBlocked(novelId)).toEqual(['面麻站']);
    expect((await svc.requireNovel(novelId)).glossaryVersion).toBe(before + 1);
  });

  it('refuses to edit into a duplicate or a missing term', async () => {
    const { svc, novelId, mis } = await withTerms();
    await expect(svc.updateTerm(novelId, mis.id, { zh: '木叶' })).rejects.toThrow(/already/);
    await expect(svc.updateTerm(novelId, 'nope', { en: 'x' })).rejects.toThrow(NotFoundError);
  });

  it('deletes terms, blocks them, and the term search does not re-add them', async () => {
    const { svc, novelId, mis, leaf } = await withTerms();
    expect(await svc.deleteTerms(novelId, [mis.id, 'missing'])).toBe(1);
    expect((await svc.listTerms(novelId)).map((t) => t.zh)).toEqual(['木叶']);
    expect(await svc.listBlocked(novelId)).toEqual(['面麻站']);

    const added = await svc.addKeptTerms(
      novelId,
      [
        { zh: '面麻站', en: 'Menma Station', category: 'place' },
        { zh: '宇智波', en: 'Uchiha', category: 'organization' },
      ],
      4,
    );
    expect(added.map((t) => t.zh)).toEqual(['宇智波']);
    expect(await svc.deleteTerms(novelId, [])).toBe(0);
    await svc.unblock(novelId, '面麻站');
    expect(await svc.listBlocked(novelId)).toEqual([]);
    expect(leaf.source).toBe('search');
  });
});
