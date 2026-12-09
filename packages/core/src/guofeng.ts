import { ValidationError } from './terms';

export interface GuoFengChapter {
  bookId: string;
  chapterId: string;
  /** Source lines (tags and blanks removed, order preserved). */
  source: string[];
  /** Reference lines aligned 1:1 with source. */
  ref: string[];
}

const BOOK_RE = /^<BOOK id="([^"]+)">$/;
const CHAPTER_RE = /^<CHAPTER id="([^"]+)">$/;

/**
 * Parse a GuoFeng V1 .zh/.en file pair. Files must be line-aligned;
 * chapters split on <CHAPTER id> tags; lines before the first tag drop.
 * Dataset files are never modified — this only reads.
 */
export function parseGuoFengPair(zhText: string, enText: string): GuoFengChapter[] {
  const zhLines = zhText.split(/\r?\n/);
  const enLines = enText.split(/\r?\n/);
  if (zhLines.length !== enLines.length) {
    throw new ValidationError(
      `Line-count mismatch: zh=${zhLines.length} en=${enLines.length}. Files must be parallel.`,
    );
  }
  const chapters: GuoFengChapter[] = [];
  let bookId = '';
  let cur: GuoFengChapter | null = null;
  for (let i = 0; i < zhLines.length; i++) {
    const z = zhLines[i]!.trim();
    const e = (enLines[i] ?? '').trim();
    const book = z.match(BOOK_RE);
    if (book) {
      bookId = book[1]!;
      continue;
    }
    const chap = z.match(CHAPTER_RE);
    if (chap) {
      cur = { bookId, chapterId: chap[1]!, source: [], ref: [] };
      chapters.push(cur);
      continue;
    }
    if (!z) continue;
    if (!cur) continue;
    cur.source.push(z);
    cur.ref.push(e);
  }
  return chapters.filter((c) => c.source.length > 0);
}
