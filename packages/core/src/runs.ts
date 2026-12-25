import { hashPrompt, type BatchCache } from './cache';
import { LlmHttpError, endpointNeedsKey, type LlmEndpoint, type LlmUsage } from './llm';
import type { GlossaryArm } from './prompts';
import type { GlossaryService } from './service';
import { packBatches } from './text';
import {
  buildRunBatch,
  ParagraphCountError,
  translateBatch,
  type TranslateBatchResult,
} from './translate';
import { ValidationError, type Term } from './terms';

export interface RunRecord {
  runId: string;
  novelId: string;
  arm: GlossaryArm;
  model: string;
  glossaryVersion: number;
  chapterTitle: string;
  /** Stable chapter id (URL, GuoFeng chapter id, ...) when known. */
  chapterKey?: string;
  chapterNumber?: number | null;
  paragraphCount: number;
  /** Paragraphs per translation call; 'chapter' = one call for the whole chapter. */
  batchSize: BatchSize;
  createdAt: string;
}

/**
 * What an LLM call was for. Ch. 3 reports gate (mining) calls on their own
 * line, never added to an arm's translation cost; extraction is scoring only.
 */
export type CallKind = 'gate' | 'translate' | 'extract' | 'title';

export interface CallRecord {
  runId: string;
  kind: CallKind;
  /** Translation batch index; null for non-translation calls. */
  batchIdx: number | null;
  injectedIds: string[];
  inTokens: number | null;
  outTokens: number | null;
  latencyMs: number;
  /** True when served from cache: zero LLM cost, zero tokens. */
  cached: boolean;
  /** Bisect sub-rows, gate warnings, etc. */
  note?: string;
}

/** Append-only run/call log. Dexie adapter in the extension, files in the harness. */
export interface RunLog {
  putRun(run: RunRecord): Promise<void>;
  /**
   * Append semantics REQUIRED: bisect sub-rows share (runId, batchIdx) and
   * every one must survive (each is a paid LLM call).
   */
  putCall(call: CallRecord): Promise<void>;
  /** Newest first. */
  listRuns(novelId?: string): Promise<RunRecord[]>;
  listCalls(runId: string): Promise<CallRecord[]>;
}

export class InMemoryRunLog implements RunLog {
  private runs: RunRecord[] = [];
  private calls: CallRecord[] = [];

  async putRun(run: RunRecord): Promise<void> {
    this.runs.push({ ...run });
  }

  async putCall(call: CallRecord): Promise<void> {
    this.calls.push({ ...call, injectedIds: [...call.injectedIds] });
  }

  async listRuns(novelId?: string): Promise<RunRecord[]> {
    const filtered = novelId ? this.runs.filter((r) => r.novelId === novelId) : [...this.runs];
    return filtered.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  /** In insertion order (calls are appended as they happen). */
  async listCalls(runId: string): Promise<CallRecord[]> {
    return this.calls.filter((c) => c.runId === runId);
  }
}

export interface RunChapterResult {
  run: RunRecord;
  texts: string[];
  /** Translation usage, failed retries included (cache hits count as zero). */
  usage: LlmUsage;
  /** Distinct term ids injected across all batches, first-seen order. */
  injectedIds: string[];
  calls: number;
}

/** Paragraphs per request, or the whole chapter in one request. */
export type BatchSize = number | 'chapter';
/** Default: the whole chapter in one request (capped by MAX_BATCH_CHARS). */
export const DEFAULT_BATCH_SIZE: BatchSize = 'chapter';
/**
 * Most Chinese characters sent in one request. Typical webnovel chapters
 * (2,000-4,000 characters) fit in one; longer ones are split into
 * similar-sized requests so the reply stays well inside the model's output
 * limit and a failed request costs less to retry.
 */
export const MAX_BATCH_CHARS = 6000;
/** Sanity guard only; the novel's longest chapter has 168 paragraphs. */
export const MAX_RUN_PARAGRAPHS = 400;
/**
 * The model sometimes merges or drops a paragraph and returns the wrong
 * count. Retry those batches, then bisect; other errors fail fast.
 */
export const MAX_BATCH_ATTEMPTS = 3;

export function sumUsage(rows: LlmUsage[]): LlmUsage {
  let inn: number | null = null;
  let out: number | null = null;
  for (const u of rows) {
    if (u.inTokens !== null) inn = (inn ?? 0) + u.inTokens;
    if (u.outTokens !== null) out = (out ?? 0) + u.outTokens;
  }
  return { inTokens: inn, outTokens: out };
}

/**
 * Translate one chapter: split into batches, then per batch
 * cache-read -> translate (retry, bisect on count mismatch) -> cache-write
 * -> call log. Terms are passed in; this step never changes the glossary.
 */
export async function runChapter(deps: {
  glossary: GlossaryService;
  log: RunLog;
  /** Omit to disable caching (benchmark runs). */
  cache?: BatchCache;
  apiKey: string;
  model: string;
  /** Where calls go; omitted means Gemini. */
  endpoint?: LlmEndpoint;
  novelId: string;
  arm: GlossaryArm;
  chapterTitle: string;
  chapterKey?: string;
  chapterNumber?: number | null;
  paragraphs: string[];
  /** Terms to select from; defaults to the novel's current glossary. */
  terms?: Term[];
  batchSize?: BatchSize;
  /** Character cap per request; defaults to MAX_BATCH_CHARS. */
  maxBatchChars?: number;
  maxParagraphs?: number;
  /**
   * Streams translations: every paragraph so far, from the start of the
   * chapter. A retried request may send a shorter or different list; only the
   * returned `texts` are final.
   */
  onPartial?: (texts: string[], injectedIds: string[]) => void;
  now?: () => string;
  newRunId?: () => string;
}): Promise<RunChapterResult> {
  const { glossary, log, cache, apiKey, model, novelId, arm, paragraphs } = deps;
  if (!apiKey && endpointNeedsKey(deps.endpoint)) throw new Error('Enter an API key first.');
  if (paragraphs.length === 0) throw new ValidationError('No paragraphs to translate.');
  const max = deps.maxParagraphs ?? MAX_RUN_PARAGRAPHS;
  if (paragraphs.length > max) {
    throw new ValidationError(`Chapter too large (${paragraphs.length} > ${max} paragraphs).`);
  }
  const novel = await glossary.requireNovel(novelId);
  const terms = deps.terms ?? (await glossary.listTerms(novelId));
  const batchSize = deps.batchSize ?? DEFAULT_BATCH_SIZE;
  if (batchSize !== 'chapter' && (!Number.isInteger(batchSize) || batchSize < 1)) {
    throw new ValidationError(`Batch size must be a positive integer or 'chapter'.`);
  }
  const batches = packBatches(
    paragraphs,
    batchSize === 'chapter' ? paragraphs.length : batchSize,
    deps.maxBatchChars ?? MAX_BATCH_CHARS,
  );

  const run: RunRecord = {
    runId: deps.newRunId?.() ?? crypto.randomUUID(),
    novelId,
    arm,
    model,
    glossaryVersion: novel.glossaryVersion,
    chapterTitle: deps.chapterTitle.trim() || 'Untitled',
    ...(deps.chapterKey !== undefined ? { chapterKey: deps.chapterKey } : {}),
    ...(deps.chapterNumber !== undefined ? { chapterNumber: deps.chapterNumber } : {}),
    paragraphCount: paragraphs.length,
    batchSize,
    createdAt: deps.now?.() ?? new Date().toISOString(),
  };
  await log.putRun(run);

  const texts: string[] = [];
  const usages: LlmUsage[] = [];
  const injected = new Set<string>();
  let calls = 0;
  const report = (partial: string[]) => {
    try {
      deps.onPartial?.([...texts, ...partial], [...injected]);
    } catch {
      /* showing progress must never break the translation */
    }
  };

  const runBatchTree = async (
    batchParas: string[],
    batchIdx: number,
    note?: string,
  ): Promise<void> => {
    const built = buildRunBatch(batchParas, arm, terms);
    built.injectedIds.forEach((id) => injected.add(id));
    const key = cache ? hashPrompt(model, built.prompt) : null;
    const hit = key ? await cache!.get(key) : undefined;
    if (hit && hit.length === batchParas.length) {
      await log.putCall({
        runId: run.runId,
        kind: 'translate',
        batchIdx,
        injectedIds: built.injectedIds,
        inTokens: null,
        outTokens: null,
        latencyMs: 0,
        cached: true,
        ...(note ? { note } : {}),
      });
      texts.push(...hit);
      report([]);
      return;
    }
    let t: TranslateBatchResult | null = null;
    try {
      t = await translateWithRetry(
        {
          apiKey,
          model,
          ...(deps.endpoint ? { endpoint: deps.endpoint } : {}),
          paragraphs: batchParas,
          arm,
          terms,
          ...(deps.onPartial ? { onPartial: report } : {}),
        },
        (fail) => {
          calls++;
          if (fail.usage) usages.push(fail.usage);
          return log.putCall({
            runId: run.runId,
            kind: 'translate',
            batchIdx,
            injectedIds: built.injectedIds,
            inTokens: fail.usage?.inTokens ?? null,
            outTokens: fail.usage?.outTokens ?? null,
            latencyMs: fail.latencyMs,
            cached: false,
            note: `${note ? `${note}; ` : ''}failed: ${fail.message.slice(0, 120)}`,
          });
        },
      );
    } catch (err) {
      // Rate limits keep their type so callers can wait and resume.
      if (err instanceof LlmHttpError) throw err;
      if (!(err instanceof ParagraphCountError))
        throw new Error(`Batch ${batchIdx} failed: ${(err as Error).message}`);
      if (batchParas.length <= 1) {
        throw new Error(
          `Batch ${batchIdx} failed: single paragraph untranslatable: "${batchParas[0]?.slice(0, 80) ?? ''}"`,
        );
      }
    }
    if (t) {
      calls++;
      if (key) await cache!.put(key, t.texts);
      await log.putCall({
        runId: run.runId,
        kind: 'translate',
        batchIdx,
        injectedIds: t.injectedIds,
        inTokens: t.usage.inTokens,
        outTokens: t.usage.outTokens,
        latencyMs: t.latencyMs,
        cached: false,
        ...(note ? { note } : {}),
      });
      texts.push(...t.texts);
      report([]);
      usages.push(t.usage);
      return;
    }
    // Persistent count mismatch on a multi-paragraph batch: bisect. Merges
    // and drops almost always resolve at smaller sizes, and a truly
    // untranslatable paragraph gets isolated and named.
    const mid = Math.ceil(batchParas.length / 2);
    const hi = batchParas.length;
    await runBatchTree(batchParas.slice(0, mid), batchIdx, `part 0-${mid} of ${hi}`);
    await runBatchTree(batchParas.slice(mid), batchIdx, `part ${mid}-${hi} of ${hi}`);
  };

  for (let batchIdx = 0; batchIdx < batches.length; batchIdx++) {
    await runBatchTree(batches[batchIdx]!, batchIdx);
  }

  return { run, texts, usage: sumUsage(usages), injectedIds: [...injected], calls };
}

/**
 * Retry only paragraph-count/format failures. Each failed attempt is still a
 * paid call, so it is reported to `onFailedAttempt` for the log (its token
 * counts are unknown here because the response was unusable).
 */
async function translateWithRetry(
  params: Parameters<typeof translateBatch>[0],
  onFailedAttempt: (err: ParagraphCountError) => Promise<void>,
): Promise<TranslateBatchResult> {
  let last: ParagraphCountError | null = null;
  for (let attempt = 1; attempt <= MAX_BATCH_ATTEMPTS; attempt++) {
    try {
      return await translateBatch(params);
    } catch (err) {
      if (!(err instanceof ParagraphCountError)) throw err;
      last = err;
      await onFailedAttempt(err);
    }
  }
  throw last ?? new ParagraphCountError('unknown');
}
