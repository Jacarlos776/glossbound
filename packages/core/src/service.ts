import type { GlossaryBackend } from './backend';
import {
  NotFoundError,
  ValidationError,
  isGlossaryEligible,
  slugify,
  type KeptTerm,
  type Novel,
  type Term,
  type TermCategory,
} from './terms';

export interface TermFilter {
  /** Matches zh (verbatim) or en (case-insensitive). */
  search?: string;
  category?: TermCategory | '';
}

/**
 * Glossary logic shared by every target. Terms are append-only: the gate
 * adds them, nothing edits or approves them (D39, D74). Experiment
 * inventories are edited as JSON files in the harness, not here.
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
      });
    }
    if (added.length === 0) return [];
    await this.backend.putTerms(added);
    novel.glossaryVersion += 1;
    await this.backend.putNovel(novel);
    return added;
  }
}
