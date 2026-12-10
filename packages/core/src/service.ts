import type { GlossaryBackend } from './backend';
import {
  NotFoundError,
  ValidationError,
  isGlossaryEligible,
  isTermCategory,
  slugify,
  type KeptTerm,
  type Novel,
  type Term,
  type TermCategory,
  type TermInput,
} from './terms';

export type MergeMode = 'keep-mine' | 'use-file';

export interface MergeResult {
  added: number;
  updated: number;
  unchanged: number;
  /** Rows that were invalid or repeated a Chinese term earlier in the input. */
  skipped: number;
}

export interface TermFilter {
  /** Matches zh (verbatim) or en (case-insensitive). */
  search?: string;
  category?: TermCategory | '';
}

/**
 * Glossary logic shared by every target. The term search adds terms
 * (addKeptTerms) and never changes an existing one; the reader can add,
 * edit and delete them. Deleting blocks the Chinese text so the term
 * search skips it from then on.
 */
export class GlossaryService {
  constructor(
    private backend: GlossaryBackend,
    private opts?: { newId?: () => string; now?: () => string },
  ) {}

  private newId(): string {
    return this.opts?.newId?.() ?? crypto.randomUUID();
  }

  private now(): string {
    return this.opts?.now?.() ?? new Date().toISOString();
  }

  // ─── Novels ────────────────────────────────────────────────

  async listNovels(): Promise<Novel[]> {
    return this.backend.listNovels();
  }

  async requireNovel(id: string): Promise<Novel> {
    const novel = await this.backend.getNovel(id);
    if (!novel) throw new NotFoundError(`Novel not found: ${id}`);
    novel.blocked ??= [];
    return novel;
  }

  /**
   * Create a novel. Pass `id` to key it yourself (the extension uses a
   * site + book key so the same book always maps to one glossary);
   * otherwise the id is a unique slug of the title.
   */
  async createNovel(title: string, opts: { id?: string; titleEn?: string } = {}): Promise<Novel> {
    const clean = title.trim();
    if (!clean) throw new ValidationError('Novel title is required.');
    let id = opts.id?.trim();
    if (id) {
      if (await this.backend.getNovel(id)) throw new ValidationError(`Novel already exists: ${id}`);
    } else {
      const base = slugify(clean);
      id = base;
      for (let n = 2; await this.backend.getNovel(id); n++) id = `${base}-${n}`;
    }
    const novel: Novel = {
      id,
      title: clean,
      ...(opts.titleEn?.trim() ? { titleEn: opts.titleEn.trim() } : {}),
      glossaryVersion: 1,
      minedChapters: [],
      blocked: [],
      createdAt: this.now(),
    };
    await this.backend.putNovel(novel);
    return novel;
  }

  async setTitleEn(id: string, titleEn: string): Promise<Novel> {
    const novel = await this.requireNovel(id);
    novel.titleEn = titleEn.trim() || undefined;
    await this.backend.putNovel(novel);
    return novel;
  }

  async deleteNovel(id: string): Promise<void> {
    await this.requireNovel(id);
    await this.backend.removeTermsByNovel(id);
    await this.backend.removeNovel(id);
  }

  async isChapterMined(novelId: string, chapterKey: string): Promise<boolean> {
    return (await this.requireNovel(novelId)).minedChapters.includes(chapterKey);
  }

  async markChapterMined(novelId: string, chapterKey: string): Promise<void> {
    const novel = await this.requireNovel(novelId);
    if (novel.minedChapters.includes(chapterKey)) return;
    novel.minedChapters.push(chapterKey);
    await this.backend.putNovel(novel);
  }

  // ─── Terms ─────────────────────────────────────────────────

  async listTerms(novelId: string, filter?: TermFilter): Promise<Term[]> {
    await this.requireNovel(novelId);
    let terms = await this.backend.listTerms(novelId);
    if (filter?.category) terms = terms.filter((t) => t.category === filter.category);
    const raw = filter?.search?.trim() ?? '';
    if (raw) {
      const q = raw.toLowerCase();
      terms = terms.filter((t) => t.zh.includes(raw) || t.en.toLowerCase().includes(q));
    }
    return terms.sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt) || a.zh.localeCompare(b.zh, 'zh'),
    );
  }

  async countTerms(novelId: string): Promise<number> {
    return (await this.backend.listTerms(novelId)).length;
  }

  /**
   * Store gate-kept terms. Terms whose zh is already in the glossary, that
   * repeat within the batch, or that are one character long are skipped (the
   * first rendering stays; the glossary never changes a term's target).
   * Bumps the version once if anything was added. Returns the added terms.
   */
  async addKeptTerms(
    novelId: string,
    kept: KeptTerm[],
    addedAtChapter: number | null,
  ): Promise<Term[]> {
    const novel = await this.requireNovel(novelId);
    const known = new Set((await this.backend.listTerms(novelId)).map((t) => t.zh));
    // Deleted by the reader: never re-added by the term search.
    for (const zh of novel.blocked ?? []) known.add(zh);
    const ts = this.now();
    const added: Term[] = [];
    for (const k of kept) {
      const zh = k.zh.trim();
      const en = k.en.trim();
      if (!zh || !en || !isGlossaryEligible(zh) || known.has(zh)) continue;
      known.add(zh);
      added.push({
        id: this.newId(),
        novelId,
        zh,
        en,
        category: k.category,
        addedAtChapter,
        createdAt: ts,
        source: 'search',
      });
    }
    if (added.length === 0) return [];
    await this.backend.putTerms(added);
    novel.glossaryVersion += 1;
    await this.backend.putNovel(novel);
    return added;
  }

  // ─── Reader edits ──────────────────────────────────────────

  /** Chinese text the term search will not add again. */
  async listBlocked(novelId: string): Promise<string[]> {
    return [...((await this.requireNovel(novelId)).blocked ?? [])];
  }

  /**
   * Add a term by hand. Unblocks its Chinese text if it had been deleted.
   * Throws ValidationError for a bad or duplicate term.
   */
  async addTerm(novelId: string, input: TermInput): Promise<Term> {
    const novel = await this.requireNovel(novelId);
    const terms = await this.backend.listTerms(novelId);
    const clean = checkTermInput(input);
    if (terms.some((t) => t.zh === clean.zh))
      throw new ValidationError(`${clean.zh} is already in the glossary.`);
    const ts = this.now();
    const term: Term = {
      id: this.newId(),
      novelId,
      ...clean,
      addedAtChapter: null,
      createdAt: ts,
      source: 'user',
      updatedAt: ts,
    };
    await this.backend.putTerms([term]);
    novel.blocked = (novel.blocked ?? []).filter((zh) => zh !== clean.zh);
    novel.glossaryVersion += 1;
    await this.backend.putNovel(novel);
    return term;
  }

  /**
   * Change a term's Chinese, English or category. A changed Chinese text
   * blocks the old one, so the term search does not bring back the
   * mis-cut version (面麻站 fixed to 面麻 keeps 面麻站 out).
   */
  async updateTerm(novelId: string, termId: string, patch: Partial<TermInput>): Promise<Term> {
    const novel = await this.requireNovel(novelId);
    const terms = await this.backend.listTerms(novelId);
    const term = terms.find((t) => t.id === termId);
    if (!term) throw new NotFoundError(`Term not found: ${termId}`);
    const clean = checkTermInput({ ...term, ...patch });
    if (clean.zh !== term.zh && terms.some((t) => t.id !== termId && t.zh === clean.zh))
      throw new ValidationError(`${clean.zh} is already in the glossary.`);
    const updated: Term = { ...term, ...clean, updatedAt: this.now() };
    await this.backend.putTerms([updated]);
    const blocked = new Set(novel.blocked ?? []);
    if (clean.zh !== term.zh) blocked.add(term.zh);
    blocked.delete(clean.zh);
    novel.blocked = [...blocked];
    novel.glossaryVersion += 1;
    await this.backend.putNovel(novel);
    return updated;
  }

  /** Delete terms and block their Chinese text. Unknown ids are ignored. Returns the number deleted. */
  async deleteTerms(novelId: string, termIds: string[]): Promise<number> {
    const novel = await this.requireNovel(novelId);
    const wanted = new Set(termIds);
    const doomed = (await this.backend.listTerms(novelId)).filter((t) => wanted.has(t.id));
    if (doomed.length === 0) return 0;
    await this.backend.removeTerms(doomed.map((t) => t.id));
    novel.blocked = [...new Set([...(novel.blocked ?? []), ...doomed.map((t) => t.zh)])];
    novel.glossaryVersion += 1;
    await this.backend.putNovel(novel);
    return doomed.length;
  }

  /**
   * Merge many terms at once (glossary import). Terms are matched by their
   * Chinese text. 'keep-mine' only adds terms the glossary lacks;
   * 'use-file' also overwrites the English and category of existing ones.
   * Blocked text from the file is blocked here too unless the result
   * contains that term. Invalid rows are counted in `skipped`, not thrown.
   */
  async mergeTerms(
    novelId: string,
    inputs: TermInput[],
    opts: { mode: MergeMode; blocked?: string[] },
  ): Promise<MergeResult> {
    const novel = await this.requireNovel(novelId);
    const byZh = new Map((await this.backend.listTerms(novelId)).map((t) => [t.zh, t]));
    const ts = this.now();
    const result: MergeResult = { added: 0, updated: 0, unchanged: 0, skipped: 0 };
    const writes: Term[] = [];
    const seen = new Set<string>();
    for (const raw of inputs) {
      let clean: TermInput;
      try {
        clean = checkTermInput(raw);
      } catch {
        result.skipped++;
        continue;
      }
      if (seen.has(clean.zh)) {
        result.skipped++;
        continue;
      }
      seen.add(clean.zh);
      const existing = byZh.get(clean.zh);
      if (!existing) {
        const term: Term = {
          id: this.newId(),
          novelId,
          ...clean,
          addedAtChapter: null,
          createdAt: ts,
          source: 'user',
          updatedAt: ts,
        };
        writes.push(term);
        byZh.set(term.zh, term);
        result.added++;
      } else if (
        opts.mode === 'use-file' &&
        (existing.en !== clean.en || existing.category !== clean.category)
      ) {
        writes.push({ ...existing, en: clean.en, category: clean.category, updatedAt: ts });
        result.updated++;
      } else {
        result.unchanged++;
      }
    }
    const blocked = new Set([...(novel.blocked ?? []), ...(opts.blocked ?? [])]);
    for (const zh of byZh.keys()) blocked.delete(zh);
    const before = new Set(novel.blocked ?? []);
    const blockedChanged =
      blocked.size !== before.size || [...blocked].some((zh) => !before.has(zh));
    if (writes.length === 0 && !blockedChanged) return result;
    if (writes.length) await this.backend.putTerms(writes);
    novel.blocked = [...blocked];
    if (writes.length) novel.glossaryVersion += 1;
    await this.backend.putNovel(novel);
    return result;
  }

  /** Let the term search find this Chinese text again. */
  async unblock(novelId: string, zh: string): Promise<void> {
    const novel = await this.requireNovel(novelId);
    const before = novel.blocked ?? [];
    novel.blocked = before.filter((b) => b !== zh);
    if (novel.blocked.length !== before.length) await this.backend.putNovel(novel);
  }
}

/** Trim and validate a term the reader typed. Throws ValidationError. */
export function checkTermInput(input: TermInput): TermInput {
  const zh = (input.zh ?? '').trim();
  const en = (input.en ?? '').trim();
  if (!zh) throw new ValidationError('Enter the Chinese term.');
  if (!isGlossaryEligible(zh))
    throw new ValidationError('Chinese terms need at least two characters.');
  if (!en) throw new ValidationError('Enter the English translation.');
  if (!isTermCategory(input.category)) throw new ValidationError('Pick a category.');
  return { zh, en, category: input.category };
}
