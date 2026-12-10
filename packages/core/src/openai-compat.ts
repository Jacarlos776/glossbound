/**
 * OpenAI-compatible chat completions (`POST {baseUrl}/chat/completions`).
 * One client covers OpenAI, OpenRouter, DeepSeek, Ollama, LM Studio and any
 * other server that speaks the same API.
 */
import {
  LlmFormatError,
  LlmHttpError,
  parseModelJson,
  type JsonCallResult,
  type LlmUsage,
} from './llm-types';

interface ChatResponse {
  choices?: Array<{ message?: { content?: string | null }; finish_reason?: string | null }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/** `https://x/v1/` and `https://x/v1` mean the same server. */
export function trimBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

/** Retry delay from `retry-after-ms` or `retry-after` (seconds) headers. */
export function retryAfterMs(headers: Headers): number | null {
  const ms = Number(headers.get('retry-after-ms'));
  if (ms > 0) return Math.ceil(ms);
  const s = Number(headers.get('retry-after'));
  if (s > 0) return Math.ceil(s * 1000);
  return null;
}

/**
 * Some servers reject options they do not support with a 400: JSON mode on
 * models without it, or any temperature on reasoning models. Name the option
 * to drop, so the call can be retried once without it.
 */
export function unsupportedOption(body: string): 'response_format' | 'temperature' | null {
  if (/response_format|json_object|json mode/i.test(body)) return 'response_format';
  if (/temperature/i.test(body)) return 'temperature';
  return null;
}

function authHeaders(apiKey: string): Record<string, string> {
  return apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
}

export async function generateJsonOpenAi(params: {
  baseUrl: string;
  /** Shown in error messages, e.g. "OpenRouter". */
  name: string;
  apiKey: string;
  model: string;
  prompt: string;
  temperature: number;
  timeoutMs?: number;
}): Promise<JsonCallResult> {
  const url = `${trimBaseUrl(params.baseUrl)}/chat/completions`;
  const body: Record<string, unknown> = {
    model: params.model,
    messages: [{ role: 'user', content: params.prompt }],
    temperature: params.temperature,
    response_format: { type: 'json_object' },
  };
  const started = Date.now();
  let res: Response;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(params.apiKey) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(params.timeoutMs ?? 300_000),
      });
    } catch (err) {
      throw new Error(`Could not reach ${params.name}: ${(err as Error).message}`);
    }
    if (res.ok) break;
    const text = await res.text().catch(() => '');
    // Drop an option the server refused and try again (at most twice: one per option).
    const drop = res.status === 400 && attempt < 2 ? unsupportedOption(text) : null;
    if (drop && drop in body) {
      delete body[drop];
      continue;
    }
    throw new LlmHttpError(
      `${params.name} error ${res.status}: ${text.slice(0, 200)}`,
      res.status,
      text,
      res.status === 429 ? retryAfterMs(res.headers) : null,
      false,
    );
  }
  const latencyMs = Date.now() - started;
  const outer = (await res.json()) as ChatResponse;
  const usage: LlmUsage = {
    inTokens: outer.usage?.prompt_tokens ?? null,
    outTokens: outer.usage?.completion_tokens ?? null,
  };
  const choice = outer.choices?.[0];
  const raw = choice?.message?.content ?? '';
  if (!raw) throw new LlmFormatError('Empty response from model.', usage, latencyMs);
  return {
    json: parseModelJson(raw, usage, latencyMs),
    raw,
    usage,
    latencyMs,
    finishReason: choice?.finish_reason ?? null,
  };
}

/**
 * Model ids from `GET {baseUrl}/models`. A rejected key throws; a server
 * that does not list models returns an empty list (the reader can still
 * type a model id).
 */
export async function listOpenAiModels(params: {
  baseUrl: string;
  name: string;
  apiKey: string;
}): Promise<string[]> {
  let res: Response;
  try {
    res = await fetch(`${trimBaseUrl(params.baseUrl)}/models`, {
      headers: authHeaders(params.apiKey),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new Error(`Could not reach ${params.name}: ${(err as Error).message}`);
  }
  if (res.status === 401 || res.status === 403) {
    const text = await res.text().catch(() => '');
    throw new Error(`Key rejected (HTTP ${res.status}): ${text.slice(0, 160)}`);
  }
  if (!res.ok) return [];
  const json = (await res.json().catch(() => null)) as { data?: Array<{ id?: unknown }> } | null;
  const ids = (json?.data ?? [])
    .map((m) => m.id)
    .filter((id): id is string => typeof id === 'string');
  return [...new Set(ids)].sort();
}
