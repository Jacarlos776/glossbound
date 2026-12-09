import type { Novel, Term } from './terms';

/**
 * Dumb persistence port. All validation, dedupe and version-bump logic
 * lives in GlossaryService so every target (Dexie in the extension,
 * in-memory or files in the harness) behaves identically.
 */
export interface GlossaryBackend {
  listNovels(): Promise<Novel[]>;
  getNovel(id: string): Promise<Novel | undefined>;
  putNovel(novel: Novel): Promise<void>;
  removeNovel(id: string): Promise<void>;
  listTerms(novelId: string): Promise<Term[]>;
  putTerms(terms: Term[]): Promise<void>;
  removeTermsByNovel(novelId: string): Promise<void>;
}

/** Test + harness backend. Mirrors the Dexie adapter's contract. */
export class InMemoryBackend implements GlossaryBackend {
  private novelsById = new Map<string, Novel>();
  private termsById = new Map<string, Term>();

  async listNovels(): Promise<Novel[]> {
    return [...this.novelsById.values()].map((n) => ({
      ...n,
      minedChapters: [...n.minedChapters],
    }));
  }

  async getNovel(id: string): Promise<Novel | undefined> {
    const n = this.novelsById.get(id);
    return n ? { ...n, minedChapters: [...n.minedChapters] } : undefined;
  }

  async putNovel(novel: Novel): Promise<void> {
    this.novelsById.set(novel.id, { ...novel, minedChapters: [...novel.minedChapters] });
  }

  async removeNovel(id: string): Promise<void> {
    this.novelsById.delete(id);
  }

  async listTerms(novelId: string): Promise<Term[]> {
    return [...this.termsById.values()].filter((t) => t.novelId === novelId).map((t) => ({ ...t }));
  }

  async putTerms(terms: Term[]): Promise<void> {
    for (const t of terms) this.termsById.set(t.id, { ...t });
  }

  async removeTermsByNovel(novelId: string): Promise<void> {
    for (const [id, term] of this.termsById) {
      if (term.novelId === novelId) this.termsById.delete(id);
    }
  }
}
