/**
 * OpenAI-compatible chat completions (`POST {baseUrl}/chat/completions`).
 * One client covers OpenAI, OpenRouter, DeepSeek, Ollama, LM Studio and any
 * other server that speaks the same API.
 */
import { isEventStream, readEventStream } from './sse';
import {
  LlmFormatError,
  LlmHttpError,
  parseModelJson,
  fetchFailure,
  type JsonCallResult,
  type LlmUsage,
} from './llm-types';

interface ChatResponse {
  /** OpenRouter can answer 200 with an error when the upstream model fails. */
  error?: { message?: string; code?: number | string };
  choices?: Array<{ message?: { content?: string | null }; finish_reason?: string | null }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
}

interface ChatChunk {
  error?: ChatResponse['error'];
  choices?: Array<{ delta?: { content?: string | null }; finish_reason?: string | null }>;
  usage?: ChatResponse['usage'];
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
 * models without it, any temperature on reasoning models, or streaming for
 * some accounts. Name the option to drop, so the call can be retried once
 * without it.
 */
export function unsupportedOption(
  body: string,
): 'response_format' | 'temperature' | 'stream_options' | 'stream' | null {
  if (/response_format|json_object|json mode/i.test(body)) return 'response_format';
  if (/temperature/i.test(body)) return 'temperature';
  if (/stream_options/i.test(body)) return 'stream_options';
  if (/\bstream(ing)?\b/i.test(body)) return 'stream';
  return null;
}

/** Whole chapters on slow models can take minutes; past this, report it. */
const DEFAULT_TIMEOUT_MS = 300_000;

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
  /** Told when a refused option is dropped and the call sent again. */
  onRetry?: (message: string) => void;
  /** Ask for a streamed reply; see GenerateJsonParams.onText. */
  onText?: (textSoFar: string) => void;
}): Promise<JsonCallResult> {
  const timeoutMs = params.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = `${trimBaseUrl(params.baseUrl)}/chat/completions`;
  const body: Record<string, unknown> = {
    model: params.model,
    messages: [{ role: 'user', content: params.prompt }],
    temperature: params.temperature,
    response_format: { type: 'json_object' },
    ...(params.onText ? { stream: true, stream_options: { include_usage: true } } : {}),
  };
  const started = Date.now();
  let res: Response;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(params.apiKey) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw fetchFailure(err, params.name, timeoutMs);
    }
    if (res.ok) break;
    const text = await res.text().catch(() => '');
    // Drop an option the server refused and try again (at most once per option).
    const drop = res.status === 400 && attempt < 4 ? unsupportedOption(text) : null;
    if (drop && drop in body) {
      delete body[drop];
      if (drop === 'stream') delete body.stream_options;
      params.onRetry?.(`${params.name} refused ${drop} (HTTP 400); sending again without it.`);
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
  let text: string;
  try {
    text = isEventStream(res)
      ? JSON.stringify(await readChatStream(res, params.onText))
      : await res.text();
  } catch (err) {
    throw fetchFailure(err, params.name, timeoutMs);
  }
  const latencyMs = Date.now() - started;
  let outer: ChatResponse;
  try {
    outer = JSON.parse(text) as ChatResponse;
  } catch {
    throw new LlmHttpError(
      `${params.name} sent a reply that is not JSON.`,
      res.status,
      text,
      null,
      false,
    );
  }
  if (outer.error) {
    const code = Number(outer.error.code) || 502;
    throw new LlmHttpError(
      `${params.name} error ${code}: ${outer.error.message ?? 'unknown error'}`,
      code,
      text,
      null,
      false,
    );
  }
  const usage: LlmUsage = {
    inTokens: outer.usage?.prompt_tokens ?? null,
    outTokens: outer.usage?.completion_tokens ?? null,
  };
  const choice = outer.choices?.[0];
  const raw = choice?.message?.content ?? '';
  if (!raw) {
    const why = choice?.finish_reason ? ` (finish reason: ${choice.finish_reason})` : '';
    throw new LlmFormatError(`Empty response from model${why}.`, usage, latencyMs, text);
  }
  return {
    json: parseModelJson(raw, usage, latencyMs),
    raw,
    usage,
    latencyMs,
    finishReason: choice?.finish_reason ?? null,
  };
}

/** Collect a streamed reply into the shape of a normal one. */
async function readChatStream(
  res: Response,
  onText?: (textSoFar: string) => void,
): Promise<ChatResponse> {
  let content = '';
  let finish_reason: string | null = null;
  let usage: ChatResponse['usage'];
  let error: ChatResponse['error'];
  await readEventStream(res, (data) => {
    const chunk = data as ChatChunk;
    error ??= chunk.error;
    usage = chunk.usage ?? usage;
    const choice = chunk.choices?.[0];
    finish_reason = choice?.finish_reason ?? finish_reason;
    if (!choice?.delta?.content) return;
    content += choice.delta.content;
    onText?.(content);
  });
  return { error, choices: [{ message: { content }, finish_reason }], usage };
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
