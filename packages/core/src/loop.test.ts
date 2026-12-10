import { cut } from 'jieba-wasm';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InMemoryBackend } from './backend';
import { InMemoryBatchCache } from './cache';
import { processChapter, type LoopDeps } from './loop';
import { InMemoryRunLog } from './runs';
import { GlossaryService } from './service';
import type { IdfTable } from './tfidf';

const IDF: IdfTable = { docs: 1000, df: { 世界: 900, 英雄: 300, 少年: 500 } };
const CH1 = [
  '石小白站在沙坑上。',
  '石小白说：我是拯救世界的英雄！',
  '灾魔出现了，石小白举起右手。',
];
const CH2 = ['第二天，石小白又遇到了灾魔。'];

/** Fake Gemini: the gate keeps 石小白 and 灾魔; translation echoes count and lists the glossary block. */
function stubGemini(prompts: string[]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const prompt = JSON.parse(init.body as string).contents[0].parts[0].text as string;
      prompts.push(prompt);
      let inner: unknown;
      if (prompt.startsWith('You are building a terminology glossary')) {
        const cands = prompt
          .split('Candidates:\n')[1]!
          .split('\n\nReturn only JSON')[0]!
          .split('\n');
        inner = {
          terms: cands.map((zh) =>
            zh === '石小白'
              ? { zh, keep: true, en: 'Shi Xiaobai', category: 'person' }
              : zh === '灾魔'
                ? { zh, keep: true, en: 'Calamity Demon', category: 'setting' }
                : { zh, keep: false },
          ),
        };
      } else {
        const n = (prompt.match(/<p\d+>/g) ?? []).length;
        inner = { paragraphs: Array.from({ length: n }, (_, i) => `EN-${i}`) };
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify(inner) }] } }],
          usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10 },
        }),
        { status: 200 },
      );
    }),
  );
}

async function setup(extra: Partial<LoopDeps> = {}) {
  let n = 0;
  const glossary = new GlossaryService(new InMemoryBackend(), { newId: () => `id-${++n}` });
  const novel = await glossary.createNovel('绝对选项');
  const log = new InMemoryRunLog();
  let r = 0;
  const deps: LoopDeps = {
    glossary,
    log,
    apiKey: 'k',
    model: 'm',
    cut,
    idf: IDF,
    newRunId: () => `run-${++r}`,
    ...extra,
  };
  return { glossary, log, deps, novelId: novel.id };
}

afterEach(() => vi.unstubAllGlobals());

/** Fake Gemini whose gate reply is `gateText` (raw model text); translation works normally. */
function stubGeminiGate(gateText: string, prompts: string[]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const prompt = JSON.parse(init.body as string).contents[0].parts[0].text as string;
      prompts.push(prompt);
      const n = (prompt.match(/<p\d+>/g) ?? []).length;
      const text = prompt.startsWith('You are building a terminology glossary')
        ? gateText
        : JSON.stringify({ paragraphs: Array.from({ length: n }, (_, i) => `EN-${i}`) });
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text }] } }],
          usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10 },
        }),
        { status: 200 },
      );
    }),
  );
}

describe('processChapter', () => {
  it('mines first, saves kept terms, then injects only matched terms', async () => {
    const prompts: string[] = [];
    stubGemini(prompts);
    const { glossary, log, deps, novelId } = await setup({ batchSize: 'chapter' });
    const out = await processChapter(deps, {
      novelId,
      chapterKey: 'c1',
      chapterNumber: 1,
      chapterTitle: '第一章',
      paragraphs: CH1,
    });

    expect(prompts).toHaveLength(2);
    expect(prompts[0]).toMatch(/^You are building a terminology glossary/);
    expect(out.mining!.candidates.map((c) => c.zh)).toContain('石小白');
    expect(out.mining!.added.map((t) => [t.zh, t.addedAtChapter])).toEqual(
      expect.arrayContaining([
        ['石小白', 1],
        ['灾魔', 1],
      ]),
    );
    expect(prompts[1]).toContain('GLOSSARY. Use these exact English translations:');
    expect(prompts[1]).toContain('- Shi Xiaobai (石小白) [person]');
    expect(out.injected.map((t) => t.zh).sort()).toEqual(['灾魔', '石小白'].sort());
    expect(out.texts).toHaveLength(3);
    expect(out.usage).toEqual({ inTokens: 100, outTokens: 10 }); // translation only
    expect(out.mining!.usage).toEqual({ inTokens: 100, outTokens: 10 });

    const calls = await log.listCalls(out.run.runId);
    expect(calls.map((c) => c.kind)).toEqual(['gate', 'translate']);
    expect(await glossary.isChapterMined(novelId, 'c1')).toBe(true);
  });

  it('leaves the chapter unmined when the gate reply has no answers, and still translates', async () => {
    const prompts: string[] = [];
    stubGeminiGate(JSON.stringify({ result: 'nothing useful' }), prompts);
    const { glossary, log, deps, novelId } = await setup({ batchSize: 'chapter' });
    const ch1 = { novelId, chapterKey: 'c1', chapterNumber: 1, chapterTitle: '', paragraphs: CH1 };
    const out = await processChapter(deps, ch1);

    expect(out.mining!.complete).toBe(false);
    expect(out.mining!.added).toEqual([]);
    expect(out.texts).toHaveLength(3);
    expect(await glossary.isChapterMined(novelId, 'c1')).toBe(false);
    const gateCall = (await log.listCalls(out.run.runId)).find((c) => c.kind === 'gate');
    expect(gateCall?.note).toMatch(/unusable reply/);

    // The next translation asks the gate again.
    prompts.length = 0;
    await processChapter(deps, ch1);
    expect(prompts[0]).toMatch(/^You are building a terminology glossary/);
  });

  it('translates anyway when the gate reply is not JSON', async () => {
    const prompts: string[] = [];
    stubGeminiGate('Sorry, here are the terms: 石小白', prompts);
    const { glossary, deps, novelId } = await setup({ batchSize: 'chapter' });
    const out = await processChapter(deps, {
      novelId,
      chapterKey: 'c1',
      chapterNumber: 1,
      chapterTitle: '',
      paragraphs: CH1,
    });

    expect(out.mining!.complete).toBe(false);
    expect(out.mining!.usage).toEqual({ inTokens: 100, outTokens: 10 });
    expect(out.texts).toHaveLength(3);
    expect(await glossary.isChapterMined(novelId, 'c1')).toBe(false);
  });

  it('translates anyway when the gate times out', async () => {
    const prompts: string[] = [];
    stubGeminiGate('', prompts);
    const answer = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        const prompt = JSON.parse(init.body as string).contents[0].parts[0].text as string;
        if (prompt.startsWith('You are building a terminology glossary')) {
          throw new DOMException('The operation timed out.', 'TimeoutError');
        }
        return answer(url, init);
      }),
    );
    const { glossary, log, deps, novelId } = await setup({ batchSize: 'chapter' });
    const out = await processChapter(deps, {
      novelId,
      chapterKey: 'c1',
      chapterNumber: 1,
      chapterTitle: '',
      paragraphs: CH1,
    });

    expect(out.texts).toHaveLength(3);
    expect(out.mining!.complete).toBe(false);
    expect(out.mining!.warnings[0]).toMatch(/did not answer within 120 seconds/);
    expect(await glossary.isChapterMined(novelId, 'c1')).toBe(false);
    const gateCall = (await log.listCalls(out.run.runId)).find((c) => c.kind === 'gate');
    expect(gateCall?.note).toMatch(/unusable reply/);
  });

  it('never offers deleted terms to the gate', async () => {
    const prompts: string[] = [];
    stubGemini(prompts);
    const { glossary, deps, novelId } = await setup({ batchSize: 'chapter' });
    const first = await processChapter(deps, {
      novelId,
      chapterKey: 'c1',
      chapterNumber: 1,
      chapterTitle: '',
      paragraphs: CH1,
    });
    const demon = first.mining!.added.find((t) => t.zh === '灾魔')!;
    await glossary.deleteTerms(novelId, [demon.id]);

    prompts.length = 0;
    const next = await processChapter(deps, {
      novelId,
      chapterKey: 'c2',
      chapterNumber: 2,
      chapterTitle: '',
      paragraphs: CH2,
    });
    expect(next.mining!.candidates.map((c) => c.zh)).not.toContain('灾魔');
    expect((await glossary.listTerms(novelId)).map((t) => t.zh)).not.toContain('灾魔');
    expect(prompts.at(-1)).not.toContain('Calamity Demon');
  });

  it('skips the gate when re-translating a mined chapter and for known terms', async () => {
    const prompts: string[] = [];
    stubGemini(prompts);
    const { deps, novelId } = await setup({ batchSize: 'chapter' });
    const ch1 = {
      novelId,
      chapterKey: 'c1',
      chapterNumber: 1,
      chapterTitle: '第一章',
      paragraphs: CH1,
    };
    await processChapter(deps, ch1);
    prompts.length = 0;

    const again = await processChapter(deps, ch1);
    expect(again.mining).toBeNull();
    expect(prompts).toHaveLength(1); // translation only

    prompts.length = 0;
    const ch2 = await processChapter(deps, {
      ...ch1,
      chapterKey: 'c2',
      chapterNumber: 2,
      paragraphs: CH2,
    });
    // 石小白 / 灾魔 are already in the glossary, so they are not candidates again.
    expect(ch2.mining!.candidates.map((c) => c.zh)).not.toContain('石小白');
    expect(ch2.mining!.added).toEqual([]);
    expect(prompts.at(-1)).toContain('- Calamity Demon (灾魔) [setting]');
  });

  it('serves an unchanged prompt from cache', async () => {
    const prompts: string[] = [];
    stubGemini(prompts);
    const { deps, novelId } = await setup({
      batchSize: 'chapter',
      cache: new InMemoryBatchCache(),
    });
    const ch1 = {
      novelId,
      chapterKey: 'c1',
      chapterNumber: 1,
      chapterTitle: '第一章',
      paragraphs: CH1,
    };
    await processChapter(deps, ch1);
    prompts.length = 0;
    const again = await processChapter(deps, ch1);
    expect(prompts).toHaveLength(0);
    expect(again.translateCalls).toBe(0);
    expect(again.texts).toHaveLength(3);
  });

  it('runs translation only with mine:false (Experiment A frozen inventory)', async () => {
    const prompts: string[] = [];
    stubGemini(prompts);
    const { glossary, deps, novelId } = await setup({ batchSize: 2 });
    await glossary.addKeptTerms(
      novelId,
      [{ zh: '石小白', en: 'Shi Xiaobai', category: 'person' }],
      null,
    );
    const out = await processChapter(
      deps,
      { novelId, chapterKey: 'c1', chapterNumber: 1, chapterTitle: '第一章', paragraphs: CH1 },
      { arm: 'whole', mine: false },
    );
    expect(out.mining).toBeNull();
    expect(prompts).toHaveLength(2); // 3 paragraphs in batches of 2
    expect(prompts.every((p) => p.includes('- Shi Xiaobai (石小白) [person]'))).toBe(true);
    expect(await glossary.isChapterMined(novelId, 'c1')).toBe(false);
  });
});
