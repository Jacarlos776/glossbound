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
import {
  LlmFormatError,
  LlmHttpError,
  parseModelJson,
  type JsonCallResult,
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
}

/** Whether calls to this endpoint need a key (local servers usually don't). */
export function endpointNeedsKey(endpoint: LlmEndpoint | undefined): boolean {
  return !endpoint || endpoint.kind === 'gemini';
}

export async function generateJson(params: GenerateJsonParams): Promise<JsonCallResult> {
  const endpoint = params.endpoint ?? GEMINI_ENDPOINT;
  if (endpoint.kind === 'openai') {
    return generateJsonOpenAi({ ...params, baseUrl: endpoint.baseUrl, name: endpoint.name });
  }
  return generateJsonGemini(params);
}

async function generateJsonGemini(params: GenerateJsonParams): Promise<JsonCallResult> {
  const { apiKey, model, prompt, temperature } = params;
  if (!apiKey) throw new Error('Enter an API key first.');
  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(`${GEMINI_BASE}/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(params.timeoutMs ?? 300_000),
    });
  } catch (err) {
    throw new Error(`Network error: ${(err as Error).message}`);
  }
  const latencyMs = Date.now() - started;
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
  const outer = (await res.json()) as GenerateContentResponse;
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
