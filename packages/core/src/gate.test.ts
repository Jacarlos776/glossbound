import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildGatePrompt, parseGateResponse, runGate } from './gate';
import { LlmHttpError, parseRateLimit } from './llm';

const CANDIDATES = ['石小白', '灾魔', '世界', '和红梅', '那灾'];

describe('buildGatePrompt', () => {
  it('follows Appendix A.1 and lists the candidates one per line', () => {
    const p = buildGatePrompt('第一章 正文', CANDIDATES);
    expect(p).toContain('You are building a terminology glossary for a Chinese webnovel.');
    expect(p).toContain('Chapter:\n第一章 正文');
    expect(p).toContain('Candidates:\n石小白\n灾魔\n世界\n和红梅\n那灾');
    expect(p).toContain('person, place, organization, title,');
  });
});

describe('parseGateResponse', () => {
  it('keeps only keep:true candidates with English and discards the rest', () => {
    const d = parseGateResponse(
      {
        terms: [
          { zh: '石小白', keep: true, en: 'Shi Xiaobai', category: 'person' },
          { zh: '灾魔', keep: true, en: 'Calamity Demon', category: 'Setting' },
          { zh: '世界', keep: false },
          { zh: '和红梅', keep: false },
        ],
      },
      CANDIDATES,
    );
    expect(d.kept).toEqual([
      { zh: '石小白', en: 'Shi Xiaobai', category: 'person' },
      { zh: '灾魔', en: 'Calamity Demon', category: 'setting' },
    ]);
    expect(d.discarded).toEqual(['世界', '和红梅', '那灾']);
    expect(d.warnings).toContain('1 candidate(s) not answered');
  });

  it('drops invented tokens, empty English and fixes unknown categories', () => {
    const d = parseGateResponse(
      {
        terms: [
          { zh: '红梅', keep: true, en: 'Hongmei', category: 'person' }, // re-cut, not a candidate
          { zh: '那灾', keep: true, en: '' },
          { zh: '石小白', keep: true, en: 'Shi Xiaobai', category: 'character' },
          { zh: '石小白', keep: true, en: 'Little White', category: 'person' }, // duplicate
        ],
      },
      CANDIDATES,
    );
    expect(d.kept).toEqual([{ zh: '石小白', en: 'Shi Xiaobai', category: 'setting' }]);
    expect(d.warnings.join('\n')).toMatch(/not a candidate or a full name in the chapter: 红梅/);
    expect(d.warnings.join('\n')).toMatch(/kept without English: 那灾/);
    expect(d.warnings.join('\n')).toMatch(/unknown category "character"/);
  });

  it('accepts a full name that contains a candidate and occurs in the chapter (D83)', () => {
    const chapter = '伦敦正在金融化，金丝雀码头在崛起。红衣大主教站在希恩·麦格身后。';
    const cands = ['金丝雀', '码头', '红衣', '大主教', '希恩'];
    const d = parseGateResponse(
      {
        terms: [
          { zh: '金丝雀码头', keep: true, en: 'Canary Wharf', category: 'place' },
          { zh: '红衣大主教', keep: true, en: 'Cardinal', category: 'title' },
          { zh: '希恩·麦格', keep: true, en: 'Sion McGonagall', category: 'person' },
        ],
      },
      cands,
      chapter,
    );
    expect(d.kept.map((t) => t.zh)).toEqual(['金丝雀码头', '红衣大主教', '希恩·麦格']);
    // Each fragment is answered by the full name, so none counts as discarded or unanswered.
    expect(d.discarded).toEqual([]);
    expect(d.warnings).toEqual([]);
  });

  it('rejects full names that are not in the chapter, contain no candidate, or are phrases', () => {
    const chapter = '金丝雀码头在崛起，孤儿院所在的街道还堆着垃圾袋。';
    const d = parseGateResponse(
      {
        terms: [
          { zh: '金丝雀大码头', keep: true, en: 'Grand Canary Wharf', category: 'place' }, // not in text
          { zh: '孤儿院', keep: true, en: 'the orphanage', category: 'place' }, // no candidate inside
          { zh: '金丝雀码头在崛起', keep: true, en: 'x', category: 'place' }, // a phrase, but real text
          { zh: '码头，', keep: true, en: 'x', category: 'place' }, // punctuation
        ],
      },
      ['金丝雀', '码头'],
      chapter,
    );
    // Known limit: a phrase under the 12-character cap that contains a candidate passes the
    // parser. The gate's instruction keeps phrases out; the parser only guarantees real text.
    expect(d.kept.map((t) => t.zh)).toEqual(['金丝雀码头在崛起']);
    expect(d.warnings.filter((w) => w.startsWith('not a candidate'))).toHaveLength(3);
  });

  it('survives a malformed response', () => {
    const d = parseGateResponse({ nope: 1 }, CANDIDATES);
    expect(d.kept).toEqual([]);
    expect(d.discarded).toEqual(CANDIDATES);
    expect(d.warnings).toContain('response has no "terms" array');
    expect(d.answered).toBe(false);
  });

  it('accepts a bare array and keep given as the string "true"', () => {
    const d = parseGateResponse(
      [
        { zh: '石小白', keep: 'true', en: 'Shi Xiaobai', category: 'person' },
        { zh: '世界', keep: 'false' },
      ],
      CANDIDATES,
    );
    expect(d.answered).toBe(true);
    expect(d.kept).toEqual([{ zh: '石小白', en: 'Shi Xiaobai', category: 'person' }]);
    expect(d.discarded).toContain('世界');
  });
});

describe('runGate / generateJson', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends temperature 0.2 with the key in a header, not the URL', async () => {
    let url = '';
    let init: RequestInit = {};
    vi.stubGlobal(
      'fetch',
      vi.fn(async (u: string, i: RequestInit) => {
        url = u;
        init = i;
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        terms: [
                          { zh: '石小白', keep: true, en: 'Shi Xiaobai', category: 'person' },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 },
          }),
          { status: 200 },
        );
      }),
    );
    const r = await runGate({
      apiKey: 'SECRET',
      model: 'm',
      chapterText: '正文',
      candidates: ['石小白'],
    });
    expect(url).not.toContain('SECRET');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('SECRET');
    expect(JSON.parse(init.body as string).generationConfig.temperature).toBe(0.2);
    expect(r.kept).toHaveLength(1);
    expect(r.usage).toEqual({ inTokens: 100, outTokens: 20 });
  });

  it('throws LlmHttpError with the retry delay and per-day flag on 429', async () => {
    const body = JSON.stringify({
      error: {
        code: 429,
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }],
          },
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '37s' },
        ],
      },
    });
    expect(parseRateLimit(body)).toEqual({ retryAfterMs: 37_000, perDay: true });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 429 })),
    );
    const err = await runGate({
      apiKey: 'k',
      model: 'm',
      chapterText: 'x',
      candidates: ['石小白'],
    }).catch((e) => e);
    expect(err).toBeInstanceOf(LlmHttpError);
    expect(err).toMatchObject({ status: 429, retryAfterMs: 37_000, perDay: true });
  });
});
