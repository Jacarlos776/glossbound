import { generateJson, LlmFormatError, type LlmEndpoint, type LlmUsage } from './llm';
import { findMatches } from './matcher';
import { assemblePrompt, type GlossaryArm } from './prompts';
import { ValidationError, type Term } from './terms';

/** Appendix A.2 temperature. */
export const TRANSLATE_TEMPERATURE = 0.3;

/** Kept for the run log's name; same shape as LlmUsage. */
export type BatchUsage = LlmUsage;

export interface TranslateBatchResult {
  texts: string[];
  usage: BatchUsage;
  injectedIds: string[];
  latencyMs: number;
}

export interface BuiltBatch {
  rows: Term[];
  prompt: string;
  injectedIds: string[];
}

/**
 * Pure arm selection + prompt assembly (no network). Matching runs over the
 * batch's own paragraphs, so in matched mode each batch injects only the
 * terms that occur in it (D71 / review A5 still open: per-batch vs
 * per-chapter matching; with a whole-chapter batch the two are the same).
 */
export function buildRunBatch(paragraphs: string[], arm: GlossaryArm, terms: Term[]): BuiltBatch {
  if (paragraphs.length === 0) throw new ValidationError('No paragraphs to translate.');
  const rows =
    arm === 'none' ? [] : arm === 'whole' ? terms : findMatches(paragraphs.join('\n'), terms);
  const { text, injectedIds } = assemblePrompt(paragraphs, arm, rows);
  return { rows, prompt: text, injectedIds };
}

/**
 * Thrown when the paragraph array is missing or the wrong length. The run
 * loop retries/bisects these. Carries the failed call's usage when the API
 * reported it, since a failed attempt is still a paid call.
 */
export class ParagraphCountError extends Error {
  usage: LlmUsage | null = null;
  latencyMs = 0;
}

/** Strict parse of {"paragraphs": [...]}. */
export function parseTranslationResponse(json: unknown, expected: number): string[] {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new ParagraphCountError('Model returned non-object JSON.');
  }
  const { paragraphs } = json as { paragraphs?: unknown };
  if (!Array.isArray(paragraphs) || paragraphs.some((p) => typeof p !== 'string')) {
    throw new ParagraphCountError('Model response is missing the string "paragraphs" array.');
  }
  if (paragraphs.length !== expected) {
    throw new ParagraphCountError(
      `Paragraph count mismatch: expected ${expected}, got ${paragraphs.length}.`,
    );
  }
  return paragraphs as string[];
}

/**
 * The finished paragraphs in a reply that is still arriving, e.g.
 * `{"paragraphs": ["One.", "Tw` gives ["One."].
 */
export function parsePartialTranslation(raw: string): string[] {
  const open = /"paragraphs"\s*:\s*\[/.exec(raw);
  if (!open) return [];
  const out: string[] = [];
  const item = /\s*,?\s*("(?:[^"\\]|\\.)*")/sy;
  item.lastIndex = open.index + open[0].length;
  for (let m = item.exec(raw); m; m = item.exec(raw)) {
    try {
      out.push(JSON.parse(m[1]!) as string);
    } catch {
      break;
    }
  }
  return out;
}

/** One LLM call for one paragraph batch. */
export async function translateBatch(params: {
  apiKey: string;
  model: string;
  endpoint?: LlmEndpoint;
  paragraphs: string[];
  arm: GlossaryArm;
  terms: Term[];
  /** Streams the reply: the finished paragraphs so far, each time there are more. */
  onPartial?: (texts: string[]) => void;
}): Promise<TranslateBatchResult> {
  const batch = buildRunBatch(params.paragraphs, params.arm, params.terms);
  const { onPartial } = params;
  let shown = 0;
  let r;
  try {
    r = await generateJson({
      apiKey: params.apiKey,
      model: params.model,
      ...(params.endpoint ? { endpoint: params.endpoint } : {}),
      prompt: batch.prompt,
      temperature: TRANSLATE_TEMPERATURE,
      step: 'translate',
      ...(onPartial
        ? {
            onText: (raw: string) => {
              const texts = parsePartialTranslation(raw).slice(0, params.paragraphs.length);
              if (texts.length <= shown) return;
              shown = texts.length;
              onPartial(texts);
            },
          }
        : {}),
    });
  } catch (err) {
    // Unparseable output is the same failure class as a wrong count: retry/bisect.
    if (err instanceof LlmFormatError) {
      const e = new ParagraphCountError(err.message);
      e.usage = err.usage;
      e.latencyMs = err.latencyMs;
      throw e;
    }
    throw err;
  }
  let texts: string[];
  try {
    texts = parseTranslationResponse(r.json, params.paragraphs.length);
  } catch (err) {
    if (err instanceof ParagraphCountError) {
      err.usage = r.usage;
      err.latencyMs = r.latencyMs;
    }
    throw err;
  }
  return {
    texts,
    usage: r.usage,
    injectedIds: batch.injectedIds,
    latencyMs: r.latencyMs,
  };
}
