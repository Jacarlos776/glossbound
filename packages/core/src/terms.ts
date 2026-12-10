/**
 * Glossary data model. Most terms come from the term search (TF-IDF + the
 * LLM keep/discard gate) and are saved active immediately. The reader can
 * also add, edit and delete terms; deleting blocks the Chinese text so the
 * term search never adds it back.
 */

/** The gate's category set (Appendix A.1). */
export const TERM_CATEGORIES = ['person', 'place', 'organization', 'title', 'setting'] as const;
export type TermCategory = (typeof TERM_CATEGORIES)[number];

export function isTermCategory(v: unknown): v is TermCategory {
  return typeof v === 'string' && (TERM_CATEGORIES as readonly string[]).includes(v);
}

export interface Term {
  id: string;
  novelId: string;
  /** Chinese term as it appears in source text (substring-matched verbatim, >= 2 chars). */
  zh: string;
  /** English rendering proposed by the gate; used in every chapter. */
  en: string;
  category: TermCategory;
  /**
   * Chapter number whose mining added the term (null when unknown, e.g. a
   * hand-built inventory). Drives the NEW badge and Experiment B scoring
   * (only chapters translated after the term entered count).
   */
  addedAtChapter: number | null;
  createdAt: string;
  /** Who made the term. Absent on terms saved before editing existed: treat as 'search'. */
  source?: TermSource;
  /** Set when the reader last edited the term. */
  updatedAt?: string;
}

export type TermSource = 'search' | 'user';

/** A term as the reader types it, or as a glossary file carries it. */
export interface TermInput {
  zh: string;
  en: string;
  category: TermCategory;
}

export interface Novel {
  id: string;
  /** Title as shown on the source site (usually Chinese). */
  title: string;
  /** Plain English title, when known. */
  titleEn?: string;
  /**
   * Bumped whenever terms are added. Informational (logged per run); the
   * translation cache keys on the exact prompt instead.
   */
  glossaryVersion: number;
  /** Chapter keys already mined, so re-translating a chapter skips the gate. */
  minedChapters: string[];
  /**
   * Chinese text the reader deleted from the glossary. The term search skips
   * it, so a deleted term never comes back on its own. Absent on older data.
   */
  blocked?: string[];
  createdAt: string;
}

export class ValidationError extends Error {}
export class NotFoundError extends Error {}

/** A term the gate kept, before it is stored. */
export interface KeptTerm {
  zh: string;
  en: string;
  category: TermCategory;
}

/** One-character terms match inside unrelated words, so they never enter the glossary (Ch. 3). */
export function isGlossaryEligible(zh: string): boolean {
  return [...zh.trim()].length >= 2;
}

/** URL/DB-safe id base. Uniqueness suffixing lives in the service. */
export function slugify(title: string): string {
  const slug = title
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9一-鿿-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || 'untitled';
}
