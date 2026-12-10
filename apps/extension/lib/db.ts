import Dexie, { type Table } from 'dexie';
import {
  GlossaryService,
  type BatchCache,
  type CallRecord,
  type GlossaryBackend,
  type Novel,
  type RunLog,
  type RunRecord,
  type Term,
} from '@glossbound/core';

export interface CacheEntry {
  key: string;
  texts: string[];
  createdAt: string;
}

/** What the popup's "Last run" card and the glossary's NEW badges show. */
export interface RunSummary {
  runId: string;
  novelId: string;
  chapterKey: string;
  chapterTitle: string;
  chapterNumber: number | null;
  /** Glossary terms injected into this chapter's prompts. */
  termsUsed: number;
  /** Terms the gate added while mining this chapter. */
  addedIds: string[];
  /**
   * What the term search did on this run. null: skipped because the chapter
   * was searched before. Absent on summaries saved by older builds.
   */
  mining?: { candidates: number; kept: number; complete: boolean } | null;
  /** All tokens this chapter cost: title + gate + translation (in + out). */
  tokens: number | null;
  calls: number;
  createdAt: string;
}

/** Unknown sites: which novel a book's URL prefix belongs to (user's choice). */
export interface Binding {
  key: string;
  novelId: string;
}

const CACHE_CAP = 500;

/**
 * Fresh database for the redesign (D74). The pre-redesign 'sp-glossary'
 * database (pending terms, old categories) is deleted on install; there
 * were no real users yet.
 */
class GlossaryDb extends Dexie {
  novels!: Table<Novel, string>;
  terms!: Table<Term, string>;
  runs!: Table<RunRecord, string>;
  calls!: Table<CallRecord & { id?: number }, number>;
  cache!: Table<CacheEntry, string>;
  summaries!: Table<RunSummary, string>;
  bindings!: Table<Binding, string>;

  constructor() {
    super('glossary-translator');
    this.version(1).stores({
      novels: 'id',
      terms: 'id, novelId',
      runs: 'runId, novelId, createdAt',
      // Auto-increment key: retry and bisect rows share (runId, batchIdx).
      calls: '++id, runId',
      cache: 'key, createdAt',
      summaries: 'runId, novelId, [novelId+chapterKey], createdAt',
      bindings: 'key',
    });
  }
}

export const db = new GlossaryDb();

export async function deleteLegacyDatabase(): Promise<void> {
  await Dexie.delete('sp-glossary');
}

export class DexieBackend implements GlossaryBackend {
  async listNovels(): Promise<Novel[]> {
    return db.novels.toArray();
  }

  async getNovel(id: string): Promise<Novel | undefined> {
    return db.novels.get(id);
  }

  async putNovel(novel: Novel): Promise<void> {
    await db.novels.put(novel);
  }

  async removeNovel(id: string): Promise<void> {
    await db.novels.delete(id);
  }

  async listTerms(novelId: string): Promise<Term[]> {
    return db.terms.where('novelId').equals(novelId).toArray();
  }

  async putTerms(terms: Term[]): Promise<void> {
    await db.terms.bulkPut(terms);
  }

  async removeTerms(ids: string[]): Promise<void> {
    await db.terms.bulkDelete(ids);
  }

  async removeTermsByNovel(novelId: string): Promise<void> {
    await db.terms.where('novelId').equals(novelId).delete();
  }
}

export class DexieRunLog implements RunLog {
  async putRun(run: RunRecord): Promise<void> {
    await db.runs.put(run);
  }

  async putCall(call: CallRecord): Promise<void> {
    await db.calls.add({ ...call });
  }

  async listRuns(novelId?: string): Promise<RunRecord[]> {
    const rows = novelId
      ? await db.runs.where('novelId').equals(novelId).toArray()
      : await db.runs.toArray();
    return rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  async listCalls(runId: string): Promise<CallRecord[]> {
    // Auto-increment ids keep insertion order.
    return (await db.calls.where('runId').equals(runId).sortBy('id')).map(({ id: _id, ...c }) => c);
  }
}

export class DexieBatchCache implements BatchCache {
  async get(key: string): Promise<string[] | undefined> {
    const hit = await db.cache.get(key);
    return hit ? [...hit.texts] : undefined;
  }

  async put(key: string, texts: string[]): Promise<void> {
    await db.cache.put({ key, texts: [...texts], createdAt: new Date().toISOString() });
    const count = await db.cache.count();
    if (count > CACHE_CAP) {
      const oldest = await db.cache
        .orderBy('createdAt')
        .limit(count - CACHE_CAP)
        .primaryKeys();
      await db.cache.bulkDelete(oldest);
    }
  }
}

export async function latestSummary(
  novelId: string,
  chapterKey?: string,
): Promise<RunSummary | null> {
  const rows = chapterKey
    ? await db.summaries.where('[novelId+chapterKey]').equals([novelId, chapterKey]).toArray()
    : await db.summaries.where('novelId').equals(novelId).toArray();
  rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return rows[0] ?? null;
}

/** Shared instances: the same logic classes the core tests cover. */
export const glossary = new GlossaryService(new DexieBackend());
export const runLog = new DexieRunLog();
export const batchCache = new DexieBatchCache();
