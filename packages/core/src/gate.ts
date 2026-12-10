import { generateJson, type LlmEndpoint, type LlmUsage } from './llm';
import { isGlossaryEligible, isTermCategory, type KeptTerm, type TermCategory } from './terms';

/** Appendix A.1: keep/discard gate at temperature 0.2. */
export const GATE_TEMPERATURE = 0.2;

export function buildGatePrompt(chapterText: string, candidates: string[]): string {
  return [
    'You are building a terminology glossary for a Chinese webnovel.',
    'Below are a chapter and a list of candidate terms from it.',
    '',
    'Keep a candidate only if it is one of:',
    '- a named entity: person, place, sect or organization;',
    '- a recurring title, rank, or form of address;',
    "- a coined term unique to the novel's world.",
    'Discard common words (verbs, adjectives, function words) and',
    'anything that is not a term.',
    '',
    'If a candidate is only part of a longer name in the chapter',
    '(for example, the chapter says 星辰学院 and the candidate is',
    '学院), return the full name exactly as it appears in the chapter',
    'as "zh" instead.',
    '',
    'For each kept term, give the English rendering to use in every',
    'chapter, and a category: person, place, organization, title,',
    'or setting.',
    '',
    'Chapter:',
    chapterText,
    '',
    'Candidates:',
    candidates.join('\n'),
    '',
    'Return only JSON:',
    '{"terms": [{"zh": "...", "keep": true, "en": "...",',
    '            "category": "..."}]}',
  ].join('\n');
}

export interface GateDecision {
  kept: KeptTerm[];
  /** Candidates explicitly discarded or left out by the model. */
  discarded: string[];
  /** Entries that were dropped or repaired, for the run log. */
  warnings: string[];
  /** False when the response had no usable list of answers (the gate should be retried). */
  answered: boolean;
}

/** Longest full name the gate may return; longer strings are phrases, not names. */
export const MAX_FULL_NAME_CHARS = 12;

/**
 * Whether `zh` is an acceptable full name for one of the candidates (D83):
 * it occurs verbatim in the chapter, contains a candidate, is at most
 * MAX_FULL_NAME_CHARS long, and has no punctuation or spaces other than the
 * middle dot used in transliterated names (希恩·麦格).
 */
function fullNameOf(zh: string, candidates: string[], chapterText: string): string | null {
  if ([...zh].length > MAX_FULL_NAME_CHARS) return null;
  if (/[\s\d０-９]/u.test(zh) || /[\p{P}\p{S}]/u.test(zh.replace(/[·・•]/g, ''))) return null;
  if (!chapterText.includes(zh)) return null;
  return candidates.find((c) => zh.includes(c)) ?? null;
}

/**
 * Tolerant parse. The gate decides membership, so the parser never adds a
 * term on its own: only answers the model marked keep:true with a non-empty
 * English rendering survive, and each must be a candidate or a full name
 * that contains a candidate and occurs verbatim in the chapter (D83).
 * Anything else is dropped with a warning; an unknown category becomes
 * "setting".
 */
export function parseGateResponse(
  json: unknown,
  candidates: string[],
  chapterText = '',
): GateDecision {
  const warnings: string[] = [];
  const allowed = new Set(candidates);
  const kept = new Map<string, KeptTerm>();
  const seen = new Set<string>();
  /** Candidates covered by a kept full name. */
  const coveredBy = new Map<string, string>();
  // Models sometimes drop the wrapper object and return the bare array.
  const rows = Array.isArray(json)
    ? (json as unknown[])
    : json && typeof json === 'object' && Array.isArray((json as { terms?: unknown }).terms)
      ? ((json as { terms: unknown[] }).terms as unknown[])
      : null;
  if (!rows) warnings.push('response has no "terms" array');
  for (const row of rows ?? []) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const zh = typeof r.zh === 'string' ? r.zh.trim() : '';
    if (!zh) continue;
    // Accept "true" as a string too; anything else counts as discard.
    const keep = r.keep === true || r.keep === 'true';
    let base: string | null = allowed.has(zh) ? zh : null;
    if (!base) {
      base = keep ? fullNameOf(zh, candidates, chapterText) : null;
      if (!base) {
        warnings.push(`not a candidate or a full name in the chapter: ${zh}`);
        continue;
      }
    }
    seen.add(base);
    if (!keep) continue;
    const en = typeof r.en === 'string' ? r.en.trim() : '';
    if (!en) {
      warnings.push(`kept without English: ${zh}`);
      continue;
    }
    if (!isGlossaryEligible(zh)) continue;
    const rawCat = typeof r.category === 'string' ? r.category.trim().toLowerCase() : '';
    let category: TermCategory = 'setting';
    if (isTermCategory(rawCat)) category = rawCat;
    else warnings.push(`unknown category "${rawCat}" for ${zh}; using setting`);
    if (!kept.has(zh)) kept.set(zh, { zh, en, category });
    if (zh !== base) {
      // Every candidate inside the full name is answered by it (红衣 and 大主教 in 红衣大主教).
      for (const c of candidates) {
        if (!zh.includes(c)) continue;
        coveredBy.set(c, zh);
        seen.add(c);
      }
    }
  }
  const discarded = candidates.filter((c) => !kept.has(c) && !coveredBy.has(c));
  const missing = candidates.filter((c) => !seen.has(c)).length;
  if (rows && missing > 0) warnings.push(`${missing} candidate(s) not answered`);
  return { kept: [...kept.values()], discarded, warnings, answered: rows !== null };
}

export interface GateResult extends GateDecision {
  usage: LlmUsage;
  latencyMs: number;
}

/** Longest wait for a term-search reply. */
export const GATE_TIMEOUT_MS = 120_000;

export async function runGate(params: {
  apiKey: string;
  model: string;
  endpoint?: LlmEndpoint;
  chapterText: string;
  candidates: string[];
}): Promise<GateResult> {
  const r = await generateJson({
    apiKey: params.apiKey,
    model: params.model,
    ...(params.endpoint ? { endpoint: params.endpoint } : {}),
    prompt: buildGatePrompt(params.chapterText, params.candidates),
    temperature: GATE_TEMPERATURE,
    step: 'gate',
    // The reply is a short list; a model this slow is stuck, not working.
    timeoutMs: GATE_TIMEOUT_MS,
  });
  return {
    ...parseGateResponse(r.json, params.candidates, params.chapterText),
    usage: r.usage,
    latencyMs: r.latencyMs,
  };
}
