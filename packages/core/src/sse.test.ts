import { afterEach, describe, expect, it, vi } from 'vitest';

import { InMemoryBackend } from './backend';
import { InMemoryBatchCache } from './cache';
import { generateJson, LlmFormatError, LlmHttpError, LlmTimeoutError } from './llm';
import { InMemoryRunLog, runChapter } from './runs';
import { GlossaryService } from './service';
import { readEventStream } from './sse';

const endpoint = { kind: 'openai' as const, baseUrl: 'https://llm.test/v1', name: 'Test' };

/** A streamed reply delivered in pieces of `size` bytes; `fail` breaks it at the end. */
function stream(text: string, size = 7, fail?: Error): Response {
  const bytes = new TextEncoder().encode(text);
  let at = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (at < bytes.length) c.enqueue(bytes.slice(at, (at += size)));
      else if (fail) c.error(fail);
      else c.close();
    },
  });
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
}
const events = (items: unknown[]) =>
  items.map((i) => `data: ${JSON.stringify(i)}\r\n\r\n`).join('');
const delta = (content: string) => ({ choices: [{ delta: { content } }] });
const gemini = (text: string) => ({ candidates: [{ content: { parts: [{ text }] } }] });

function stub(...replies: Response[]) {
  const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(init.body as string) as Record<string, unknown> });
      return replies.shift()!;
    }),
  );
  return sent;
}

const call = (openai: boolean, seen: string[] = []) =>
  generateJson({
    apiKey: 'k',
    model: 'm',
    prompt: 'p',
    temperature: 0,
    ...(openai ? { endpoint } : {}),
    onText: (t) => seen.push(t),
  });

afterEach(() => vi.unstubAllGlobals());

describe('readEventStream', () => {
  it('joins split characters and lines, and skips comments and [DONE]', async () => {
    const got: unknown[] = [];
    const text = ': waiting\n\ndata: {"a":"石小白"}\n\nevent: x\ndata: [DONE]\n\ndata: {"b":1}';
    await readEventStream(stream(text, 1), (d) => got.push(d));
    expect(got).toEqual([{ a: '石小白' }, { b: 1 }]);
  });
});

describe('streamed replies', () => {
  it('OpenAI-style: reports the text so far, then the reply with its usage', async () => {
    const sent = stub(
      stream(
        events([
          delta('{"ok":'),
          delta(' true}'),
          { choices: [{ delta: {}, finish_reason: 'stop' }] },
          { choices: [], usage: { prompt_tokens: 12, completion_tokens: 5 } },
        ]),
      ),
    );
    const seen: string[] = [];
    const r = await call(true, seen);
    expect(sent[0]!.body).toMatchObject({ stream: true, stream_options: { include_usage: true } });
    expect(seen).toEqual(['{"ok":', '{"ok": true}']);
    expect(r).toMatchObject({
      json: { ok: true },
      usage: { inTokens: 12, outTokens: 5 },
      finishReason: 'stop',
    });
  });

  it('Gemini: uses the streaming address and reads the reply', async () => {
    const usageMetadata = { promptTokenCount: 3, candidatesTokenCount: 4 };
    const sent = stub(stream(events([gemini('{"ok":'), { ...gemini(' true}'), usageMetadata }])));
    const seen: string[] = [];
    const r = await call(false, seen);
    expect(sent[0]!.url).toMatch(/m:streamGenerateContent\?alt=sse$/);
    expect(seen).toHaveLength(2);
    expect(r).toMatchObject({ json: { ok: true }, usage: { inTokens: 3, outTokens: 4 } });
  });

  it('sends again without streaming when the server refuses it', async () => {
    const sent = stub(
      new Response('must be verified to stream this model', { status: 400 }),
      new Response(JSON.stringify({ choices: [{ message: { content: '{"ok": true}' } }] })),
    );
    expect((await call(true)).json).toEqual({ ok: true });
    expect(sent[1]!.body).not.toHaveProperty('stream');
    expect(sent[1]!.body).not.toHaveProperty('stream_options');
  });

  it('reports errors sent inside the stream', async () => {
    stub(
      stream(events([delta('{'), { error: { code: 429, message: 'slow down' } }])),
      stream(events([gemini('{'), { error: { code: 503, message: 'overloaded' } }])),
    );
    await expect(call(true)).rejects.toMatchObject({ status: 429 });
    const err: unknown = await call(false).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmHttpError);
    expect(err).toMatchObject({ status: 503 });
  });

  it('reports a cut-off reply and a timeout partway', async () => {
    const late = new DOMException('late', 'TimeoutError');
    stub(
      stream(events([delta('{"paragraphs": ["A"')])),
      stream(events([delta('{')]), 7, late),
      stream(events([gemini('{')]), 7, late),
    );
    await expect(call(true)).rejects.toBeInstanceOf(LlmFormatError);
    await expect(call(true)).rejects.toBeInstanceOf(LlmTimeoutError);
    await expect(call(false)).rejects.toBeInstanceOf(LlmTimeoutError);
  });
});

describe('runChapter onPartial', () => {
  async function setup() {
    const glossary = new GlossaryService(new InMemoryBackend());
    const novel = await glossary.createNovel('N');
    return {
      glossary,
      log: new InMemoryRunLog(),
      cache: new InMemoryBatchCache(),
      apiKey: 'k',
      model: 'm',
      endpoint,
      novelId: novel.id,
      arm: 'none' as const,
      chapterTitle: 'Ch 1',
      paragraphs: ['一。', '二。', '三。'],
      batchSize: 2,
    };
  }
  const reply = (...parts: string[]) => stream(events(parts.map(delta)));

  it('gives every paragraph from the chapter start, across requests and retries', async () => {
    stub(
      reply('{"paragraphs": ["A",', ' "B", "extra"]}'), // wrong count: retried
      reply('{"paragraphs": ["A2",', ' "B2"]}'),
      reply('{"paragraphs": ["C"]}'),
    );
    const seen: string[][] = [];
    const deps = await setup();
    const r = await runChapter({ ...deps, onPartial: (t) => seen.push(t) });
    expect(r.texts).toEqual(['A2', 'B2', 'C']);
    expect(seen).toContainEqual(['A']);
    expect(seen).toContainEqual(['A2']);
    expect(seen).toContainEqual(['A2', 'B2']);
    expect(seen.at(-1)).toEqual(['A2', 'B2', 'C']);
  });

  it('finishes even when showing progress throws', async () => {
    stub(reply('{"paragraphs": ["A", "B"]}'), reply('{"paragraphs": ["C"]}'));
    const r = await runChapter({
      ...(await setup()),
      onPartial: () => {
        throw new Error('page closed');
      },
    });
    expect(r.texts).toEqual(['A', 'B', 'C']);
  });
});
