import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  generateJson,
  LlmFormatError,
  LlmHttpError,
  LlmTimeoutError,
  setLlmTracer,
  type LlmTraceEvent,
} from './llm';
import { listOpenAiModels, unsupportedOption } from './openai-compat';
import {
  checkProviderSettings,
  providerBaseUrl,
  providerEndpoint,
  type ProviderSettings,
} from './providers';

const endpoint = { kind: 'openai' as const, baseUrl: 'https://llm.test/v1/', name: 'Test' };

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/** Answer each fetch with the next reply; record what was sent. */
function stubReplies(
  replies: Array<{
    status?: number;
    json?: unknown;
    text?: string;
    headers?: Record<string, string>;
  }>,
) {
  const sent: Sent[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      sent.push({
        url,
        headers: init.headers as Record<string, string>,
        body: init.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : {},
      });
      const r = replies.shift()!;
      const body = r.text ?? JSON.stringify(r.json);
      return new Response(body, { status: r.status ?? 200, headers: r.headers ?? {} });
    }),
  );
  return sent;
}

function chat(content: string) {
  return {
    choices: [{ message: { content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 12, completion_tokens: 5 },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  setLlmTracer(null);
});

describe('OpenAI-compatible calls', () => {
  it('posts a chat completion in JSON mode and reads the reply', async () => {
    const sent = stubReplies([{ json: chat('{"ok": true}') }]);
    const r = await generateJson({
      apiKey: 'sk-test',
      model: 'm1',
      prompt: 'Return JSON',
      temperature: 0.2,
      endpoint,
    });
    expect(r.json).toEqual({ ok: true });
    expect(r.usage).toEqual({ inTokens: 12, outTokens: 5 });
    expect(sent[0]!.url).toBe('https://llm.test/v1/chat/completions');
    expect(sent[0]!.headers.Authorization).toBe('Bearer sk-test');
    expect(sent[0]!.body).toMatchObject({
      model: 'm1',
      temperature: 0.2,
      response_format: { type: 'json_object' },
    });
  });

  it('sends no Authorization header without a key (local servers)', async () => {
    const sent = stubReplies([{ json: chat('{}') }]);
    await generateJson({ apiKey: '', model: 'llama', prompt: 'p', temperature: 0, endpoint });
    expect(sent[0]!.headers.Authorization).toBeUndefined();
  });

  it('reads JSON wrapped in a code fence', async () => {
    stubReplies([{ json: chat('Here you go:\n```json\n{"paragraphs": ["a"]}\n```') }]);
    const r = await generateJson({
      apiKey: 'k',
      model: 'm',
      prompt: 'p',
      temperature: 0,
      endpoint,
    });
    expect(r.json).toEqual({ paragraphs: ['a'] });
  });

  it('retries without options the server refuses', async () => {
    const sent = stubReplies([
      { status: 400, text: '{"error":{"message":"response_format is not supported"}}' },
      { status: 400, text: "Unsupported value: 'temperature' does not support 0.2" },
      { json: chat('{"ok": 1}') },
    ]);
    const r = await generateJson({
      apiKey: 'k',
      model: 'm',
      prompt: 'p',
      temperature: 0.2,
      endpoint,
    });
    expect(r.json).toEqual({ ok: 1 });
    expect(sent).toHaveLength(3);
    expect(sent[2]!.body).not.toHaveProperty('response_format');
    expect(sent[2]!.body).not.toHaveProperty('temperature');
  });

  it('throws LlmHttpError with the retry delay on 429, and LlmFormatError on prose', async () => {
    stubReplies([{ status: 429, text: 'slow down', headers: { 'retry-after': '7' } }]);
    const err = await generateJson({
      apiKey: 'k',
      model: 'm',
      prompt: 'p',
      temperature: 0,
      endpoint,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmHttpError);
    expect(err).toMatchObject({
      status: 429,
      retryAfterMs: 7000,
      message: expect.stringMatching(/^Test error 429/),
    });

    stubReplies([{ json: chat('I cannot help with that.') }]);
    await expect(
      generateJson({ apiKey: 'k', model: 'm', prompt: 'p', temperature: 0, endpoint }),
    ).rejects.toBeInstanceOf(LlmFormatError);
  });

  it('reports an error OpenRouter sends inside a 200 reply', async () => {
    stubReplies([{ json: { error: { message: 'Provider returned error', code: 502 } } }]);
    await expect(
      generateJson({ apiKey: 'k', model: 'm', prompt: 'p', temperature: 0, endpoint }),
    ).rejects.toMatchObject({ status: 502, message: 'Test error 502: Provider returned error' });
  });

  it('turns a timeout into LlmTimeoutError that says how long it waited', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new DOMException('The operation timed out.', 'TimeoutError');
      }),
    );
    const err = await generateJson({
      apiKey: 'k',
      model: 'm',
      prompt: 'p',
      temperature: 0,
      endpoint,
      timeoutMs: 90_000,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmTimeoutError);
    expect((err as Error).message).toBe('Test did not answer within 90 seconds.');
  });

  it('traces each call for the debug log', async () => {
    const events: LlmTraceEvent[] = [];
    setLlmTracer((e) => events.push(e));
    stubReplies([
      { status: 400, text: 'response_format is not supported' },
      { json: chat('{"ok": true}') },
      { json: chat('not json at all') },
    ]);
    const call = { apiKey: 'k', model: 'm', prompt: 'abc', temperature: 0, endpoint };
    await generateJson({ ...call, step: 'gate' });
    await generateJson(call).catch(() => {});

    expect(events.map((e) => e.phase)).toEqual(['start', 'retry', 'ok', 'start', 'error']);
    expect(events[0]).toMatchObject({ step: 'gate', provider: 'Test', model: 'm', promptChars: 3 });
    expect(events[1]!.message).toMatch(/refused response_format/);
    expect(events[2]).toMatchObject({ raw: '{"ok": true}', usage: { inTokens: 12, outTokens: 5 } });
    expect(events[4]).toMatchObject({ step: null, raw: 'not json at all' });
    expect(events[3]!.callId).toBe(events[4]!.callId);
    expect(events[0]!.callId).not.toBe(events[3]!.callId);
  });

  it('never lets a broken tracer break a call', async () => {
    setLlmTracer(() => {
      throw new Error('log full');
    });
    stubReplies([{ json: chat('{"ok": 1}') }]);
    const r = await generateJson({
      apiKey: 'k',
      model: 'm',
      prompt: 'p',
      temperature: 0,
      endpoint,
    });
    expect(r.json).toEqual({ ok: 1 });
  });

  it('names options only for errors that mention them', () => {
    expect(unsupportedOption('json_object is not supported by this model')).toBe('response_format');
    expect(unsupportedOption('temperature must be 1')).toBe('temperature');
    expect(unsupportedOption('Unknown parameter: stream_options')).toBe('stream_options');
    expect(unsupportedOption('must be verified to stream this model')).toBe('stream');
    expect(unsupportedOption('model not found')).toBeNull();
  });
});

describe('listOpenAiModels', () => {
  it('returns sorted unique ids, and [] when the server has no list', async () => {
    stubReplies([
      { json: { data: [{ id: 'b' }, { id: 'a' }, { id: 'b' }] } },
      { status: 404, text: '' },
    ]);
    const args = { baseUrl: 'https://llm.test/v1', name: 'Test', apiKey: 'k' };
    expect(await listOpenAiModels(args)).toEqual(['a', 'b']);
    expect(await listOpenAiModels(args)).toEqual([]);
  });

  it('throws when the key is rejected', async () => {
    stubReplies([{ status: 401, text: 'bad key' }]);
    await expect(
      listOpenAiModels({ baseUrl: 'https://llm.test/v1', name: 'Test', apiKey: 'x' }),
    ).rejects.toThrow(/Key rejected \(HTTP 401\)/);
  });
});

describe('providers', () => {
  const s = (over: Partial<ProviderSettings> = {}): ProviderSettings => ({
    apiKey: 'k',
    model: 'm',
    ...over,
  });

  it('maps presets to endpoints', () => {
    expect(providerEndpoint('gemini', s())).toEqual({ kind: 'gemini' });
    expect(providerEndpoint('ollama', s())).toEqual({
      kind: 'openai',
      baseUrl: 'http://localhost:11434/v1',
      name: 'Ollama (on this computer)',
    });
    expect(providerBaseUrl('custom', { baseUrl: ' http://box:1234/v1/ ' })).toBe(
      'http://box:1234/v1',
    );
  });

  it('says what is missing', () => {
    expect(checkProviderSettings('openai', s())).toBeNull();
    expect(checkProviderSettings('openai', s({ apiKey: ' ' }))).toBe('Enter your OpenAI API key.');
    expect(checkProviderSettings('ollama', s({ apiKey: '' }))).toBeNull();
    expect(checkProviderSettings('ollama', s({ model: '' }))).toBe('Choose a model.');
    expect(checkProviderSettings('custom', s())).toBe('Enter the server address.');
    expect(checkProviderSettings('custom', s({ baseUrl: 'box:1234' }))).toMatch(
      /must start with http/,
    );
  });
});
