import type { Term } from './terms';

/** Which glossary terms go in the prompt: none, all, or those in the text. The extension uses 'matched'. */
export type GlossaryArm = 'none' | 'whole' | 'matched';

export interface AssembledPrompt {
  text: string;
  /** ids of the term rows injected into the prompt (for the call log). */
  injectedIds: string[];
}

/** One glossary line: `- {en} ({zh}) [{category}]`. */
export function formatTermRow(t: Term): string {
  return `- ${t.en} (${t.zh}) [${t.category}]`;
}

/**
 * The translation prompt. `rows` are the
 * already-selected terms (every term for whole, matcher hits for matched,
 * [] for none). With no rows, the glossary block is left out.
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
