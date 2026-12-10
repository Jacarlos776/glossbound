import {
  NotFoundError,
  ValidationError,
  parseGlossaryText,
  type GlossaryService,
  type MergeMode,
  type MergeResult,
  type Term,
  type TermCategory,
} from '@glossbound/core';

/** What the glossary editor form holds. No id means a new term. */
export interface TermDraft {
  id?: string;
  zh: string;
  en: string;
  category: TermCategory;
}

export type EditOutcome = { ok: true; term: Term } | { ok: false; error: string };

/** Errors the reader can fix get their own message; anything else is unexpected. */
function readable(err: unknown): string {
  if (err instanceof ValidationError) return err.message;
  if (err instanceof NotFoundError) return 'This term no longer exists. Reload the glossary.';
  return `Could not save: ${(err as Error).message}`;
}

/** Save the editor form: add when it has no id, update otherwise. Never throws. */
export async function saveDraft(
  svc: GlossaryService,
  novelId: string,
  draft: TermDraft,
): Promise<EditOutcome> {
  try {
    const input = { zh: draft.zh, en: draft.en, category: draft.category };
    const term = draft.id
      ? await svc.updateTerm(novelId, draft.id, input)
      : await svc.addTerm(novelId, input);
    return { ok: true, term };
  } catch (err) {
    return { ok: false, error: readable(err) };
  }
}

/** One line for the reader after an import. */
export function importSummary(r: MergeResult): string {
  const parts = [`${r.added} added`];
  if (r.updated) parts.push(`${r.updated} updated`);
  if (r.unchanged) parts.push(`${r.unchanged} already there`);
  if (r.skipped) parts.push(`${r.skipped} skipped (invalid or repeated)`);
  return `Imported: ${parts.join(', ')}.`;
}

/** Read a glossary file's text into a novel. Never throws; returns a message either way. */
export async function importGlossary(
  svc: GlossaryService,
  novelId: string,
  text: string,
  mode: MergeMode,
): Promise<{ ok: boolean; message: string }> {
  try {
    const file = parseGlossaryText(text);
    const r = await svc.mergeTerms(novelId, file.terms, { mode, blocked: file.blocked });
    return { ok: true, message: importSummary(r) };
  } catch (err) {
    return { ok: false, message: readable(err) };
  }
}
