import type { GlossaryService } from './service';
import { ValidationError, type TermInput } from './terms';

/** Marks a Glossbound glossary file, so other JSON is rejected early. */
export const GLOSSARY_FORMAT = 'glossbound-glossary';
export const GLOSSARY_FORMAT_VERSION = 1;

export interface GlossaryFile {
  format: typeof GLOSSARY_FORMAT;
  version: number;
  exportedAt: string;
  novel: { title: string; titleEn?: string };
  terms: TermInput[];
  /** Chinese text the reader deleted, so it stays out of the term search after import. */
  blocked: string[];
}

/** One novel's glossary as a portable file, terms in the order they were added. */
export async function exportGlossary(
  svc: GlossaryService,
  novelId: string,
  now: () => string = () => new Date().toISOString(),
): Promise<GlossaryFile> {
  const novel = await svc.requireNovel(novelId);
  const terms = await svc.listTerms(novelId);
  return {
    format: GLOSSARY_FORMAT,
    version: GLOSSARY_FORMAT_VERSION,
    exportedAt: now(),
    novel: { title: novel.title, ...(novel.titleEn ? { titleEn: novel.titleEn } : {}) },
    terms: terms.map((t) => ({ zh: t.zh, en: t.en, category: t.category })),
    blocked: [...(novel.blocked ?? [])],
  };
}

/** Suggested download name: the novel's title, made safe for file systems. */
export function glossaryFileName(file: Pick<GlossaryFile, 'novel'>): string {
  const base = (file.novel.titleEn || file.novel.title)
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'glossary'}.glossary.json`;
}

/**
 * Check a parsed file's shape. Throws ValidationError with a message a
 * reader can act on. Individual term rows are checked later, on merge,
 * where bad rows are skipped and counted instead of failing the import.
 */
export function parseGlossaryFile(json: unknown): GlossaryFile {
  if (!json || typeof json !== 'object' || Array.isArray(json))
    throw new ValidationError('This file is not a Glossbound glossary.');
  const f = json as Record<string, unknown>;
  if (f.format !== GLOSSARY_FORMAT)
    throw new ValidationError('This file is not a Glossbound glossary.');
  if (typeof f.version !== 'number' || f.version > GLOSSARY_FORMAT_VERSION)
    throw new ValidationError(
      'This glossary was saved by a newer version of Glossbound. Update the extension first.',
    );
  if (!Array.isArray(f.terms)) throw new ValidationError('The glossary file has no term list.');
  const novel = (f.novel ?? {}) as Record<string, unknown>;
  return {
    format: GLOSSARY_FORMAT,
    version: f.version,
    exportedAt: typeof f.exportedAt === 'string' ? f.exportedAt : '',
    novel: {
      title: typeof novel.title === 'string' ? novel.title : '',
      ...(typeof novel.titleEn === 'string' ? { titleEn: novel.titleEn } : {}),
    },
    terms: f.terms.map((row) => {
      const r = (row ?? {}) as Record<string, unknown>;
      return {
        zh: typeof r.zh === 'string' ? r.zh : '',
        en: typeof r.en === 'string' ? r.en : '',
        category: r.category as TermInput['category'],
      };
    }),
    blocked: Array.isArray(f.blocked)
      ? f.blocked.filter((b): b is string => typeof b === 'string')
      : [],
  };
}

/** Parse file text. Throws ValidationError for text that is not JSON or not a glossary. */
export function parseGlossaryText(text: string): GlossaryFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ValidationError('This file is not valid JSON.');
  }
  return parseGlossaryFile(json);
}
