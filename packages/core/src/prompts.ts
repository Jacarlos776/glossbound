import type { Term } from './terms';

/** Experiment arm. The preamble differs ONLY here; source text is never touched. */
export type GlossaryArm = 'none' | 'whole' | 'matched';

export interface AssembledPrompt {
  text: string;
  /** ids of the term rows injected into the prompt (for the call log). */
  injectedIds: string[];
}

/** One glossary line, Appendix A.2: `- {en} ({zh}) [{category}]`. */
export function formatTermRow(t: Term): string {
  return `- ${t.en} (${t.zh}) [${t.category}]`;
}

/**
 * Appendix A.2 translation prompt, one builder for all arms. `rows` are the
 * already-selected terms (every term for whole, matcher hits for matched,
 * [] for none). A glossary arm with no rows gets the no-glossary prompt.
 */
export function assemblePrompt(
  paragraphs: string[],
  arm: GlossaryArm,
  rows: Term[],
): AssembledPrompt {
  const n = paragraphs.length;
  const glossary =
    arm !== 'none' && rows.length > 0
      ? ['GLOSSARY. Use these exact English translations:', ...rows.map(formatTermRow), '']
      : [];
  const text = [
    'You are a professional Chinese-to-English translator',
    'specializing in webnovels.',
    '',
    'Translate the following paragraphs, keeping the style and tone',
    'of the original.',
    '',
    ...glossary,
    `Translate these ${n} paragraph(s):`,
    paragraphs.map((p, i) => `<p${i}>${p}</p${i}>`).join('\n'),
    '',
    'Return only JSON: {"paragraphs": ["...", ...]}',
    `The array must have exactly ${n} entries, in the same order.`,
  ].join('\n');
  return { text, injectedIds: arm === 'none' ? [] : rows.map((t) => t.id) };
}
