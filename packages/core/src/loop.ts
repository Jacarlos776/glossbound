import type { BatchCache } from './cache';
import { GATE_TIMEOUT_MS, runGate, type GateResult } from './gate';
import { LlmFormatError, LlmTimeoutError, type LlmEndpoint, type LlmUsage } from './llm';
import type { GlossaryArm } from './prompts';
import { runChapter, type BatchSize, type RunLog, type RunRecord } from './runs';
import { segment, type CutFn } from './segment';
import type { GlossaryService } from './service';
import { DEFAULT_TOP_K, rankCandidates, type Candidate, type IdfTable } from './tfidf';
import type { Term } from './terms';

export interface ChapterInput {
  novelId: string;
  /** Stable id for "already mined" tracking (chapter URL, GuoFeng chapter id). */
  chapterKey: string;
  /** Chapter number when known; stored on terms the chapter adds. */
  chapterNumber: number | null;
  chapterTitle: string;
  paragraphs: string[];
}

export interface LoopDeps {
  glossary: GlossaryService;
  log: RunLog;
  /** Omit to disable caching (benchmark runs). */
  cache?: BatchCache;
  apiKey: string;
  model: string;
  /** Where calls go; omitted means Gemini. */
  endpoint?: LlmEndpoint;
  /** Ready jieba-wasm cut function (see segment.ts). */
  cut: CutFn;
  idf: IdfTable;
  batchSize?: BatchSize;
  topK?: number;
  now?: () => string;
  newRunId?: () => string;
}

export interface MiningOutcome {
  candidates: Candidate[];
  added: Term[];
  /** Kept by the gate but already in the glossary or otherwise skipped on save. */
  keptCount: number;
  warnings: string[];
  /** null when no gate call was made (no new candidates). */
  usage: LlmUsage | null;
  /**
   * False when the gate's reply was unusable. The chapter is then left
   * unmined so the next translation tries the gate again.
   */
  complete: boolean;
}

export interface ChapterOutcome {
  run: RunRecord;
  texts: string[];
  /** null when the chapter had been mined before (or mining was off). */
  mining: MiningOutcome | null;
  /** Terms injected into this chapter's prompts, first-seen order. */
  injected: Term[];
  /** Translation usage only; gate usage is in mining.usage (reported separately, Ch. 3). */
  usage: LlmUsage;
  translateCalls: number;
}

/**
 * The per-chapter matched-glossary loop (Ch. 3, Fig. loop). Mining first:
 * TF-IDF ranks the chapter's candidates not yet in the glossary, the gate
 * keeps or discards them, and kept terms are saved at once. Translation
 * follows with the updated glossary. A chapter is mined once; translating it
 * again skips the gate. Experiment A runs translation only (mine: false)
 * against its frozen inventory.
 */
export async function processChapter(
  deps: LoopDeps,
  input: ChapterInput,
  opts: {
    arm?: GlossaryArm;
    mine?: boolean;
    /** Progress hook for UI banners; never affects the result. */
    onStage?: (stage: 'mining' | 'translating') => void;
    /** Streams the translation as it arrives; see runChapter's onPartial. */
    onPartial?: (texts: string[], injected: Term[]) => void;
  } = {},
): Promise<ChapterOutcome> {
  const arm = opts.arm ?? 'matched';
  const runId = deps.newRunId?.() ?? crypto.randomUUID();
  let mining: MiningOutcome | null = null;

  if (
    (opts.mine ?? true) &&
    !(await deps.glossary.isChapterMined(input.novelId, input.chapterKey))
  ) {
    opts.onStage?.('mining');
    // Terms already in the glossary, and text the reader deleted, are not candidates.
    const known = new Set([
      ...(await deps.glossary.listTerms(input.novelId)).map((t) => t.zh),
      ...(await deps.glossary.listBlocked(input.novelId)),
    ]);
    const chapterText = input.paragraphs.join('\n');
    const candidates = rankCandidates(segment(chapterText, deps.cut), deps.idf, {
      topK: deps.topK ?? DEFAULT_TOP_K,
      exclude: known,
    });
    mining = { candidates, added: [], keptCount: 0, warnings: [], usage: null, complete: true };
    if (candidates.length > 0) {
      let gate: GateResult;
      try {
        gate = await runGate({
          apiKey: deps.apiKey,
          model: deps.model,
          ...(deps.endpoint ? { endpoint: deps.endpoint } : {}),
          chapterText,
          candidates: candidates.map((c) => c.zh),
        });
      } catch (err) {
        // An unreadable or very late gate reply should not block reading the
        // chapter: log it, leave the chapter unmined, and translate anyway.
        if (!(err instanceof LlmFormatError) && !(err instanceof LlmTimeoutError)) throw err;
        const format = err instanceof LlmFormatError ? err : null;
        gate = {
          kept: [],
          discarded: [],
          warnings: [err.message.slice(0, 200)],
          answered: false,
          usage: format?.usage ?? { inTokens: null, outTokens: null },
          latencyMs: format?.latencyMs ?? GATE_TIMEOUT_MS,
        };
      }
      // Log the paid gate call before anything else can fail.
      const issues = gate.warnings.length ? `; ${gate.warnings.join('; ').slice(0, 300)}` : '';
      await deps.log.putCall({
        runId,
        kind: 'gate',
        batchIdx: null,
        injectedIds: [],
        inTokens: gate.usage.inTokens,
        outTokens: gate.usage.outTokens,
        latencyMs: gate.latencyMs,
        cached: false,
        note: gate.answered
          ? `${candidates.length} candidates, ${gate.kept.length} kept${issues}`
          : `${candidates.length} candidates, unusable reply${issues}`,
      });
      mining.added = await deps.glossary.addKeptTerms(
        input.novelId,
        gate.kept,
        input.chapterNumber,
      );
      mining.keptCount = gate.kept.length;
      mining.warnings = gate.warnings;
      mining.usage = gate.usage;
      mining.complete = gate.answered;
    }
    if (mining.complete) await deps.glossary.markChapterMined(input.novelId, input.chapterKey);
  }

  opts.onStage?.('translating');
  const terms = await deps.glossary.listTerms(input.novelId);
  const byId = new Map(terms.map((t) => [t.id, t]));
  const termsFor = (ids: string[]) => ids.map((id) => byId.get(id)).filter((t): t is Term => !!t);
  const { onPartial } = opts;
  const r = await runChapter({
    glossary: deps.glossary,
    log: deps.log,
    ...(deps.cache ? { cache: deps.cache } : {}),
    apiKey: deps.apiKey,
    model: deps.model,
    ...(deps.endpoint ? { endpoint: deps.endpoint } : {}),
    novelId: input.novelId,
    arm,
    chapterTitle: input.chapterTitle,
    chapterKey: input.chapterKey,
    chapterNumber: input.chapterNumber,
    paragraphs: input.paragraphs,
    terms,
    ...(deps.batchSize !== undefined ? { batchSize: deps.batchSize } : {}),
    ...(deps.now ? { now: deps.now } : {}),
    newRunId: () => runId,
    ...(onPartial
      ? { onPartial: (texts: string[], ids: string[]) => onPartial(texts, termsFor(ids)) }
      : {}),
  });
  return {
    run: r.run,
    texts: r.texts,
    mining,
    injected: termsFor(r.injectedIds),
    usage: r.usage,
    translateCalls: r.calls,
  };
}
