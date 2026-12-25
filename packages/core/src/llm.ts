/**
 * One JSON caller for every LLM step (gate, translate, extract, title),
 * sent to Gemini or an OpenAI-compatible server. The Gemini key travels in
 * the x-goog-api-key header, never in the URL, so it cannot leak into logs
 * or error text.
 *
 * Rate limiting is the caller's job: HTTP failures throw LlmHttpError with
 * the status and, for 429s, the server's retry delay and whether the daily
 * quota is the one exhausted.
 */

import { generateJsonOpenAi } from './openai-compat';
import { isEventStream, readEventStream } from './sse';
import {
  emitLlmTrace,
  LlmFormatError,
  LlmHttpError,
  parseModelJson,
  fetchFailure,
  type JsonCallResult,
  type LlmStep,
  type LlmUsage,
} from './llm-types';

export * from './llm-types';

/**
 * Where LLM calls go. Gemini uses its own API; everything else speaks the
 * OpenAI chat-completions API at `baseUrl`. Omitted means Gemini.
 */
export type LlmEndpoint =
  { kind: 'gemini' } | { kind: 'openai'; baseUrl: string; /** For error messages. */ name: string };

export const GEMINI_ENDPOINT: LlmEndpoint = { kind: 'gemini' };

export const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

interface GenerateContentResponse {
  /** A stream can fail after it started with HTTP 200. */
  error?: { code?: number; message?: string };
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

/** retryDelay and per-day flag from a Gemini 429 error body. */
export function parseRateLimit(body: string): { retryAfterMs: number | null; perDay: boolean } {
  let retryAfterMs: number | null = null;
  let perDay = false;
  try {
    const details = (JSON.parse(body) as { error?: { details?: unknown[] } }).error?.details ?? [];
    for (const d of details as Array<Record<string, unknown>>) {
      if (typeof d.retryDelay === 'string')
        retryAfterMs = Math.ceil(parseFloat(d.retryDelay) * 1000);
      const violations = Array.isArray(d.violations)
        ? (d.violations as Array<{ quotaId?: string }>)
        : [];
      if (violations.some((v) => /PerDay/i.test(v.quotaId ?? ''))) perDay = true;
    }
  } catch {
    /* not JSON */
  }
  return { retryAfterMs, perDay };
}

export interface GenerateJsonParams {
  apiKey: string;
  model: string;
  prompt: string;
  temperature: number;
  timeoutMs?: number;
  endpoint?: LlmEndpoint;
  /** Which step is calling, for the debug log. */
  step?: LlmStep;
  /**
   * Ask for a streamed reply and receive the whole text so far each time it
   * grows. Not called when the server answers in one piece.
   */
  onText?: (textSoFar: string) => void;
}

/** Whether calls to this endpoint need a key (local servers usually don't). */
export function endpointNeedsKey(endpoint: LlmEndpoint | undefined): boolean {
  return !endpoint || endpoint.kind === 'gemini';
}

let nextCallId = 0;

export async function generateJson(params: GenerateJsonParams): Promise<JsonCallResult> {
  const endpoint = params.endpoint ?? GEMINI_ENDPOINT;
  const base = {
    callId: `${Date.now().toString(36)}-${++nextCallId}`,
    step: params.step ?? null,
    provider: endpoint.kind === 'openai' ? endpoint.name : 'Google Gemini',
    model: params.model,
  };
  const at = () => new Date().toISOString();
  const started = Date.now();
  emitLlmTrace({ ...base, at: at(), phase: 'start', promptChars: params.prompt.length });
  try {
    const r =
      endpoint.kind === 'openai'
        ? await generateJsonOpenAi({
            ...params,
            baseUrl: endpoint.baseUrl,
            name: endpoint.name,
            onRetry: (message) => emitLlmTrace({ ...base, at: at(), phase: 'retry', message }),
          })
        : await generateJsonGemini(params);
    emitLlmTrace({
      ...base,
      at: at(),
      phase: 'ok',
      latencyMs: r.latencyMs,
      raw: r.raw.slice(0, 4000),
      finishReason: r.finishReason,
      usage: r.usage,
    });
    return r;
  } catch (err) {
    emitLlmTrace({
      ...base,
      at: at(),
      phase: 'error',
      latencyMs: Date.now() - started,
      message: (err as Error).message,
      ...(err instanceof LlmHttpError ? { status: err.status, raw: err.body.slice(0, 4000) } : {}),
      ...(err instanceof LlmFormatError ? { raw: err.raw.slice(0, 4000), usage: err.usage } : {}),
    });
    throw err;
  }
}

async function generateJsonGemini(params: GenerateJsonParams): Promise<JsonCallResult> {
  const { apiKey, model, prompt, temperature } = params;
  if (!apiKey) throw new Error('Enter an API key first.');
  const started = Date.now();
  let res: Response;
  try {
    const method = params.onText ? 'streamGenerateContent?alt=sse' : 'generateContent';
    res = await fetch(`${GEMINI_BASE}/${model}:${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(params.timeoutMs ?? 300_000),
    });
  } catch (err) {
    throw fetchFailure(err, 'Google Gemini', params.timeoutMs ?? 300_000);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const rate = res.status === 429 ? parseRateLimit(body) : { retryAfterMs: null, perDay: false };
    throw new LlmHttpError(
      `Gemini error ${res.status}: ${body.slice(0, 200)}`,
      res.status,
      body,
      rate.retryAfterMs,
      rate.perDay,
    );
  }
  let outer: GenerateContentResponse;
  try {
    outer = isEventStream(res)
      ? await readGeminiStream(res, params.onText)
      : ((await res.json()) as GenerateContentResponse);
  } catch (err) {
    if (err instanceof LlmHttpError) throw err;
    throw fetchFailure(err, 'Google Gemini', params.timeoutMs ?? 300_000);
  }
  const latencyMs = Date.now() - started;
  const usage: LlmUsage = {
    inTokens: outer.usageMetadata?.promptTokenCount ?? null,
    outTokens: outer.usageMetadata?.candidatesTokenCount ?? null,
  };
  const cand = outer.candidates?.[0];
  const raw = cand?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  if (!raw) throw new LlmFormatError('Empty response from model.', usage, latencyMs);
  return {
    json: parseModelJson(raw, usage, latencyMs),
    raw,
    usage,
    latencyMs,
    finishReason: cand?.finishReason ?? null,
  };
}

/** Collect a streamed reply into the shape of a normal one. */
async function readGeminiStream(
  res: Response,
  onText?: (textSoFar: string) => void,
): Promise<GenerateContentResponse> {
  let text = '';
  let finishReason: string | undefined;
  let usageMetadata: GenerateContentResponse['usageMetadata'];
  await readEventStream(res, (data) => {
    const chunk = data as GenerateContentResponse;
    if (chunk.error) {
      const code = chunk.error.code ?? 502;
      const body = JSON.stringify(chunk);
      const rate = code === 429 ? parseRateLimit(body) : { retryAfterMs: null, perDay: false };
      throw new LlmHttpError(
        `Gemini error ${code}: ${chunk.error.message ?? 'unknown error'}`,
        code,
        body,
        rate.retryAfterMs,
        rate.perDay,
      );
    }
    usageMetadata = chunk.usageMetadata ?? usageMetadata;
    const cand = chunk.candidates?.[0];
    finishReason = cand?.finishReason ?? finishReason;
    const added = cand?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!added) return;
    text += added;
    onText?.(text);
  });
  return {
    candidates: [{ content: { parts: [{ text }] }, ...(finishReason ? { finishReason } : {}) }],
    ...(usageMetadata ? { usageMetadata } : {}),
  };
}
