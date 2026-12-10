import { generateJson, type LlmEndpoint, type LlmUsage } from './llm';
import { findOccurrences } from './matcher';
import type { Term } from './terms';

/**
 * Rendering extraction for the consistency metrics (Ch. 3 Metrics, Appendix
 * A.3). Harness only. The call sees source, translation and the Chinese
 * terms, never the glossary's English targets, so it cannot favor the
 * glossary arms. Identical for every arm.
 *
 * One paragraph per call reproduces A.3 exactly. Several paragraphs per call
 * (one call per chapter) cut the call count ~80x on the free tier's 500
 * requests/day; that variant numbers the paragraphs and must be written into
 * Appendix A before it is used for reported results.
 */
export const EXTRACT_TEMPERATURE = 0;

export interface ExtractItem {
  source: string;
  translation: string;
}

/** One expected rendering slot: the k-th occurrence of a term in paragraph p. */
export interface Slot {
  /** Paragraph index within the call (0-based). */
  p: number;
  zh: string;
  /** 1-based occurrence within the paragraph (leftmost-longest matching). */
  occurrence: number;
}

export type RenderingStatus =
  /** Model copied words that appear in the translation. */
  | 'rendered'
  /** Model said the occurrence is not translated (null). */
  | 'untranslated'
  /** Model returned words that are not in the translation: needs a hand check. */
  | 'not-in-translation'
  /** Model gave no answer for this slot. */
  | 'missing';

export interface Rendering extends Slot {
  en: string | null;
  status: RenderingStatus;
}

/** The slots to fill: every occurrence of every glossary term, per paragraph. */
export function expectedSlots(items: ExtractItem[], terms: Term[]): Slot[] {
  const slots: Slot[] = [];
  items.forEach((item, p) => {
    const counts = new Map<string, number>();
    for (const o of findOccurrences(item.source, terms)) {
      const k = (counts.get(o.term.zh) ?? 0) + 1;
      counts.set(o.term.zh, k);
      slots.push({ p, zh: o.term.zh, occurrence: k });
    }
  });
  return slots;
}

function termList(slots: Slot[], p: number): string {
  const counts = new Map<string, number>();
  for (const s of slots)
    if (s.p === p) counts.set(s.zh, Math.max(counts.get(s.zh) ?? 0, s.occurrence));
  return [...counts].map(([zh, n]) => (n > 1 ? `${zh} (${n} occurrences)` : zh)).join(', ');
}

/**
 * Build the prompt for paragraphs that contain at least one slot. Returns
 * null when no paragraph has a glossary term (no call needed).
 */
export function buildExtractPrompt(items: ExtractItem[], slots: Slot[]): string | null {
  const used = [...new Set(slots.map((s) => s.p))].sort((a, b) => a - b);
  if (used.length === 0) return null;
  if (items.length === 1) {
    return [
      'Below are a Chinese paragraph, its English translation, and',
      'Chinese terms that occur in the paragraph.',
      '',
      'For each occurrence of each term, copy the exact English words',
      'in the translation that render it. If an occurrence is not',
      'translated, return null for it.',
      '',
      `Chinese: ${items[0]!.source}`,
      `English: ${items[0]!.translation}`,
      `Terms: ${termList(slots, 0)}`,
      '',
      'Return only JSON:',
      '{"renderings": [{"zh": "...", "occurrence": 1, "en": "..."}]}',
    ].join('\n');
  }
  return [
    'Below are numbered Chinese paragraphs, their English translations,',
    'and the Chinese terms that occur in each paragraph.',
    '',
    'For each occurrence of each term, copy the exact English words',
    'in the translation that render it. If an occurrence is not',
    'translated, return null for it. Occurrences are counted from the',
    'start of each paragraph.',
    '',
    ...used.flatMap((p) => [
      `[${p}]`,
      `Chinese: ${items[p]!.source}`,
      `English: ${items[p]!.translation}`,
      `Terms: ${termList(slots, p)}`,
      '',
    ]),
    'Return only JSON:',
    '{"renderings": [{"p": 0, "zh": "...", "occurrence": 1, "en": "..."}]}',
  ].join('\n');
}

/**
 * Align the model's answers to the expected slots. Answers for unknown
 * slots are ignored; slots without an answer are 'missing'. An answer is
 * 'rendered' only if the copied words occur in that paragraph's translation
 * (case-insensitive), so the hand audit can target the rest.
 */
export function parseExtractResponse(
  json: unknown,
  items: ExtractItem[],
  slots: Slot[],
): { renderings: Rendering[]; warnings: string[] } {
  const warnings: string[] = [];
  const single = items.length === 1;
  const answers = new Map<string, string | null>();
  const rows =
    json && typeof json === 'object' && Array.isArray((json as { renderings?: unknown }).renderings)
      ? ((json as { renderings: unknown[] }).renderings as Array<Record<string, unknown>>)
      : null;
  if (!rows) warnings.push('response has no "renderings" array');
  for (const r of rows ?? []) {
    if (!r || typeof r !== 'object') continue;
    const p = single ? 0 : Number(r.p);
    const occurrence = Number(r.occurrence);
    const zh = typeof r.zh === 'string' ? r.zh.trim() : '';
    if (!Number.isInteger(p) || !Number.isInteger(occurrence) || !zh) continue;
    const en = typeof r.en === 'string' && r.en.trim() ? r.en.trim() : null;
    answers.set(`${p}|${zh}|${occurrence}`, en);
  }
  const renderings = slots.map((s): Rendering => {
    const key = `${s.p}|${s.zh}|${s.occurrence}`;
    if (!answers.has(key)) return { ...s, en: null, status: 'missing' };
    const en = answers.get(key)!;
    if (en === null) return { ...s, en, status: 'untranslated' };
    const inText = items[s.p]!.translation.toLowerCase().includes(en.toLowerCase());
    return { ...s, en, status: inText ? 'rendered' : 'not-in-translation' };
  });
  const missing = renderings.filter((r) => r.status === 'missing').length;
  if (missing) warnings.push(`${missing} slot(s) unanswered`);
  return { renderings, warnings };
}

export interface ExtractResult {
  renderings: Rendering[];
  warnings: string[];
  /** null when no paragraph held a glossary term (no call made). */
  usage: LlmUsage | null;
  latencyMs: number;
}

export async function extractRenderings(params: {
  apiKey: string;
  model: string;
  endpoint?: LlmEndpoint;
  items: ExtractItem[];
  terms: Term[];
}): Promise<ExtractResult> {
  const slots = expectedSlots(params.items, params.terms);
  const prompt = buildExtractPrompt(params.items, slots);
  if (!prompt) return { renderings: [], warnings: [], usage: null, latencyMs: 0 };
  const r = await generateJson({
    apiKey: params.apiKey,
    model: params.model,
    ...(params.endpoint ? { endpoint: params.endpoint } : {}),
    prompt,
    temperature: EXTRACT_TEMPERATURE,
    step: 'extract',
  });
  return {
    ...parseExtractResponse(r.json, params.items, slots),
    usage: r.usage,
    latencyMs: r.latencyMs,
  };
}
