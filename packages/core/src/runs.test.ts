import { afterEach, describe, expect, it, vi } from 'vitest';

import { InMemoryBackend } from './backend';
import { InMemoryBatchCache } from './cache';
import { InMemoryRunLog, runChapter } from './runs';
import { GlossaryService } from './service';
import { NotFoundError, ValidationError } from './terms';

function setup() {
  let n = 0;
  const glossary = new GlossaryService(new InMemoryBackend(), {
    newId: () => `id-${++n}`,
    now: () => '2026-10-11T00:00:00.000Z',
  });
  return { glossary, log: new InMemoryRunLog(), cache: new InMemoryBatchCache() };
}

describe('runChapter guards (no network touched)', () => {
  it('rejects an empty paragraph list before any fetch', async () => {
    const { glossary, log, cache } = setup();
    const novel = await glossary.createNovel('N');
    await expect(
      runChapter({
        glossary,
        log,
        cache,
        apiKey: 'key',
        model: 'm',
        novelId: novel.id,
        arm: 'none',
        chapterTitle: 'Ch 1',
        paragraphs: [],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await log.listRuns()).toEqual([]);
  });

  it('rejects a bad batch size', async () => {
    const { glossary, log, cache } = setup();
    const novel = await glossary.createNovel('N');
    await expect(
      runChapter({
        glossary,
        log,
        cache,
        apiKey: 'k',
        model: 'm',
        novelId: novel.id,
        arm: 'none',
        chapterTitle: 'c',
        paragraphs: ['甲。'],
        batchSize: 0,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects oversize chapters, a missing novel and a missing key', async () => {
    const { glossary, log, cache } = setup();
    const novel = await glossary.createNovel('N');
    const base = {
      glossary,
      log,
      cache,
      apiKey: 'key',
      model: 'm',
      novelId: novel.id,
      arm: 'none' as const,
      chapterTitle: 'Ch 1',
    };
    await expect(runChapter({ ...base, paragraphs: new Array(401).fill('x') })).rejects.toThrow(
      /too large/,
    );
    await expect(
      runChapter({ ...base, novelId: 'ghost', paragraphs: ['甲。'] }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(runChapter({ ...base, apiKey: '', paragraphs: ['甲。'] })).rejects.toThrow(
      /API key/,
    );
    expect(await log.listRuns()).toEqual([]);
  });
});

describe('InMemoryRunLog', () => {
  it('lists newest-first and scopes calls per run', async () => {
    const log = new InMemoryRunLog();
    const run = {
      novelId: 'n',
      model: 'm',
      glossaryVersion: 1,
      paragraphCount: 1,
      batchSize: 8 as const,
    };
    await log.putRun({
      ...run,
      runId: 'r1',
      arm: 'none',
      chapterTitle: 'A',
      createdAt: '2026-10-11T00:00:01.000Z',
    });
    await log.putRun({
      ...run,
      runId: 'r2',
      arm: 'whole',
      chapterTitle: 'B',
      createdAt: '2026-10-11T00:00:02.000Z',
    });
    expect((await log.listRuns()).map((r) => r.runId)).toEqual(['r2', 'r1']);
    const call = { injectedIds: [], inTokens: 10, outTokens: 20, latencyMs: 5, cached: false };
    await log.putCall({ ...call, runId: 'r2', kind: 'gate', batchIdx: null });
    await log.putCall({ ...call, runId: 'r2', kind: 'translate', batchIdx: 0, injectedIds: ['x'] });
    expect(await log.listCalls('r1')).toEqual([]);
    expect((await log.listCalls('r2')).map((c) => [c.kind, c.batchIdx])).toEqual([
      ['gate', null],
      ['translate', 0],
    ]);
  });
});

describe('runChapter batching + cache (stubbed fetch)', () => {
  function geminiResponse(paras: string[]) {
    const inner = JSON.stringify({ paragraphs: paras, new_terms: [] });
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: inner }] } }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }

  let fetchCalls = 0;

  function stubFetch() {
    fetchCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init: unknown) => {
        fetchCalls++;
        const body = JSON.parse((init as { body: string }).body) as {
          contents: Array<{ parts: Array<{ text: string }> }>;
        };
        const prompt = body.contents[0]!.parts[0]!.text;
        const count = (prompt.match(/<p\d+>/g) ?? []).length;
        return geminiResponse(Array.from({ length: count }, (_, i) => `EN-${i}`));
      }),
    );
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('splits into batches, then serves the rerun from cache with zero calls', async () => {
    const { glossary, log, cache } = setup();
    const novel = await glossary.createNovel('N');
    const paras = Array.from({ length: 10 }, (_, i) => `第${i}段。`);
    const deps = {
      glossary,
      log,
      cache,
      apiKey: 'key',
      model: 'm',
      novelId: novel.id,
      arm: 'none' as const,
      chapterTitle: 'Ch 1',
      batchSize: 4,
    };

    stubFetch();
    const first = await runChapter({ ...deps, paragraphs: paras });
    expect(fetchCalls).toBe(3);
    expect(first.texts).toHaveLength(10);
    expect(first.usage).toEqual({ inTokens: 30, outTokens: 15 });
    const calls1 = await log.listCalls(first.run.runId);
    expect(calls1.map((c) => c.batchIdx)).toEqual([0, 1, 2]);
    expect(calls1.every((c) => !c.cached)).toBe(true);

    fetchCalls = 0;
    const second = await runChapter({ ...deps, paragraphs: paras });
    expect(fetchCalls).toBe(0);
    expect(second.texts).toEqual(first.texts);
    expect(second.usage).toEqual({ inTokens: null, outTokens: null });
    const calls2 = await log.listCalls(second.run.runId);
    expect(calls2).toHaveLength(3);
    expect(calls2.every((c) => c.cached)).toBe(true);
  });

  it('retries a count-mismatched batch, then succeeds', async () => {
    const { glossary, log, cache } = setup();
    const novel = await glossary.createNovel('N');
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init: unknown) => {
        calls++;
        const body = JSON.parse((init as { body: string }).body) as {
          contents: Array<{ parts: Array<{ text: string }> }>;
        };
        const count = (body.contents[0]!.parts[0]!.text.match(/<p\d+>/g) ?? []).length;
        // First attempt returns one paragraph short; retry succeeds.
        const n = calls === 1 ? count - 1 : count;
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        paragraphs: Array.from({ length: n }, (_, i) => `EN-${i}`),
                        new_terms: [],
                      }),
                    },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );
    const r = await runChapter({
      glossary,
      log,
      cache,
      apiKey: 'key',
      model: 'm',
      novelId: novel.id,
      arm: 'none',
      chapterTitle: 'Ch 1',
      batchSize: 4,
      paragraphs: ['甲。', '乙。', '丙。', '丁。'],
    });
    expect(calls).toBe(2);
    expect(r.texts).toHaveLength(4);
    // The failed attempt was paid for: logged and counted in the usage.
    expect(r.calls).toBe(2);
    expect(r.usage).toEqual({ inTokens: 20, outTokens: 10 });
    const rows = await log.listCalls(r.run.runId);
    expect(rows.map((c) => c.note ?? 'ok')).toEqual([
      expect.stringMatching(/failed: Paragraph count mismatch/),
      'ok',
    ]);
  });

  it('runs one call for the whole chapter, and none for cache misses without a cache', async () => {
    const { glossary, log } = setup();
    const novel = await glossary.createNovel('N');
    stubFetch();
    const paras = Array.from({ length: 30 }, (_, i) => `第${i}段。`);
    const deps = {
      glossary,
      log,
      apiKey: 'key',
      model: 'm',
      novelId: novel.id,
      arm: 'none' as const,
      chapterTitle: 'Ch 1',
      paragraphs: paras,
    };
    const r = await runChapter({ ...deps, batchSize: 'chapter' });
    expect(fetchCalls).toBe(1);
    expect(r.run.batchSize).toBe('chapter');
    expect(r.texts).toHaveLength(30);
    // No cache passed (benchmark mode): the rerun pays again.
    await runChapter({ ...deps, batchSize: 'chapter' });
    expect(fetchCalls).toBe(2);
  });

  it('splits a whole chapter that is over the character cap into even requests', async () => {
    const { glossary, log } = setup();
    const novel = await glossary.createNovel('N');
    stubFetch();
    // 30 paragraphs of 10 characters = 300; a 120 cap needs 3 requests of ~100.
    const paras = Array.from(
      { length: 30 },
      (_, i) => `第${String(i).padStart(2, '0')}段落文字内容。`,
    );
    const r = await runChapter({
      glossary,
      log,
      apiKey: 'key',
      model: 'm',
      novelId: novel.id,
      arm: 'none' as const,
      chapterTitle: 'Ch 1',
      paragraphs: paras,
      batchSize: 'chapter',
      maxBatchChars: 120,
    });
    expect(fetchCalls).toBe(3);
    expect(r.texts).toHaveLength(30);
    expect(r.run.batchSize).toBe('chapter');
  });

  it('names the paragraph after bisecting to a hopeless single', async () => {
    const { glossary, log, cache } = setup();
    const novel = await glossary.createNovel('N');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const inner = JSON.stringify({ paragraphs: [], new_terms: [] });
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: inner }] } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );
    await expect(
      runChapter({
        glossary,
        log,
        cache,
        apiKey: 'key',
        model: 'm',
        novelId: novel.id,
        arm: 'none',
        chapterTitle: 'Ch 1',
        batchSize: 4,
        paragraphs: ['甲。', '乙。', '丙。', '丁。'],
      }),
    ).rejects.toThrow(/single paragraph untranslatable/);
  });

  it('bisects a persistently-merged batch and logs noted sub-rows', async () => {
    const { glossary, log, cache } = setup();
    const novel = await glossary.createNovel('N');
    // Merge-prone model: drops one paragraph whenever asked for more than 2.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init: unknown) => {
        const body = JSON.parse((init as { body: string }).body) as {
          contents: Array<{ parts: Array<{ text: string }> }>;
        };
        const count = (body.contents[0]!.parts[0]!.text.match(/<p\d+>/g) ?? []).length;
        const n = count > 2 ? count - 1 : count;
        const inner = JSON.stringify({
          paragraphs: Array.from({ length: n }, (_, i) => `EN-${i}`),
          new_terms: [],
        });
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: inner }] } }],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );
    const r = await runChapter({
      glossary,
      log,
      cache,
      apiKey: 'key',
      model: 'm',
      novelId: novel.id,
      arm: 'none',
      chapterTitle: 'Ch 1',
      batchSize: 4,
      paragraphs: ['甲。', '乙。', '丙。', '丁。'],
    });
    expect(r.texts).toHaveLength(4);
    const rows = await log.listCalls(r.run.runId);
    // Three failed full-batch attempts, then the two halves.
    expect(rows).toHaveLength(5);
    expect(rows.every((c) => c.kind === 'translate' && c.batchIdx === 0 && !c.cached)).toBe(true);
    expect(rows.slice(0, 3).every((c) => /failed/.test(c.note ?? ''))).toBe(true);
    expect(rows.slice(3).map((c) => c.note)).toEqual(['part 0-2 of 4', 'part 2-4 of 4']);
    expect(r.calls).toBe(5);
  });
});
