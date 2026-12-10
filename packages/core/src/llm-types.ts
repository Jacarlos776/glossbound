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
  ) {
    super(message);
  }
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
  );
}
