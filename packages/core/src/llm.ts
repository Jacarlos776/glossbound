/**
 * One Gemini generateContent caller for every LLM step (gate, translate,
 * extract, title). JSON output only. The key travels in the x-goog-api-key
 * header, never in the URL, so it cannot leak into logs or error text.
 *
 * Rate limiting is the caller's job: HTTP failures throw LlmHttpError with
 * the status and, for 429s, the server's retry delay and whether the daily
 * quota is the one exhausted.
 */

export interface LlmUsage {
  /** From API usageMetadata. null only when the API omits it; never estimated. */
  inTokens: number | null;
  outTokens: number | null;
}

export interface JsonCallResult {
  json: unknown;
  /** Raw model text (kept for error messages and audits). */
  raw: string;
  usage: LlmUsage;
  latencyMs: number;
  finishReason: string | null;
}

export class LlmHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: string,
    readonly retryAfterMs: number | null,
    readonly perDay: boolean,
  ) {
    super(message);
  }
}

/**
 * Model returned text that is not JSON. Distinct from HTTP failures so
 * callers can retry. Carries the call's usage: the tokens were still billed.
 */
export class LlmFormatError extends Error {
  constructor(
    message: string,
    readonly usage: LlmUsage,
    readonly latencyMs: number,
  ) {
    super(message);
  }
}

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

export async function generateJson(params: {
  apiKey: string;
  model: string;
  prompt: string;
  temperature: number;
  timeoutMs?: number;
}): Promise<JsonCallResult> {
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
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new LlmFormatError(
      `Model did not return valid JSON: ${raw.slice(0, 200)}`,
      usage,
      latencyMs,
    );
  }
  return {
    json,
    raw,
    usage,
    latencyMs,
    finishReason: cand?.finishReason ?? null,
  };
}
