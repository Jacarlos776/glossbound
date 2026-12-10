/** Types and errors shared by every LLM provider client. */

export interface LlmUsage {
  /** From the provider's usage report. null only when it omits it; never estimated. */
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
    /** The model's full reply, for the debug log. */
    readonly raw: string = '',
  ) {
    super(message);
  }
}

/** Which pipeline step made a call (for the debug log). */
export type LlmStep = 'gate' | 'translate' | 'title' | 'extract';

/** One moment in one LLM call, for the debug log. */
export interface LlmTraceEvent {
  at: string;
  /** Same for every event of one call. */
  callId: string;
  phase: 'start' | 'retry' | 'ok' | 'error';
  step: LlmStep | null;
  provider: string;
  model: string;
  promptChars?: number;
  latencyMs?: number;
  /** HTTP status of a failed call. */
  status?: number;
  message?: string;
  /** Start of the model's reply (ok) or of the error body (error). */
  raw?: string;
  finishReason?: string | null;
  usage?: LlmUsage;
}

let tracer: ((e: LlmTraceEvent) => void) | null = null;

/** Receive every LLM call event (the extension's debug mode); null stops it. */
export function setLlmTracer(fn: ((e: LlmTraceEvent) => void) | null): void {
  tracer = fn;
}

export function emitLlmTrace(e: LlmTraceEvent): void {
  try {
    tracer?.(e);
  } catch {
    /* a broken debug log must never break translation */
  }
}

/** The provider did not answer in time. */
export class LlmTimeoutError extends Error {}

/**
 * Turn a failed fetch into the error to throw: a timeout becomes an
 * LlmTimeoutError that says how long it waited, anything else a network error.
 */
export function fetchFailure(err: unknown, name: string, timeoutMs: number): Error {
  const e = err as { name?: string; message?: string };
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') {
    return new LlmTimeoutError(
      `${name} did not answer within ${Math.round(timeoutMs / 1000)} seconds.`,
    );
  }
  return new Error(`Could not reach ${name}: ${e?.message ?? String(err)}`);
}

/**
 * Parse a model's JSON reply. Models without a strict JSON mode (many local
 * ones) wrap it in a ```json fence or add a sentence around it: take the
 * outermost {...} or [...] in that case.
 */
export function parseModelJson(raw: string, usage: LlmUsage, latencyMs: number): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    /* try the embedded JSON below */
  }
  const start = raw.search(/[[{]/);
  const end = Math.max(raw.lastIndexOf('}'), raw.lastIndexOf(']'));
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(raw.slice(start, end + 1));
    } catch {
      /* fall through */
    }
  }
  throw new LlmFormatError(
    `Model did not return valid JSON: ${raw.slice(0, 200)}`,
    usage,
    latencyMs,
    raw,
  );
}
