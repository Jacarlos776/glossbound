/** Split pasted chapter text into paragraphs: one+ newlines, trimmed, no empties. */
export function splitParagraphs(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Chunk paragraphs into batches of at most `maxParagraphs` paragraphs and
 * `maxChars` characters, in order. When the text needs several requests the
 * batches come out similar in size (no full batch plus a tiny leftover). A
 * paragraph longer than `maxChars` gets a batch to itself; paragraphs are
 * never cut.
 */
export function packBatches(
  paragraphs: string[],
  maxParagraphs: number,
  maxChars: number,
): string[][] {
  if (maxParagraphs < 1) throw new Error('Batch size must be >= 1.');
  if (maxChars < 1) throw new Error('Batch character limit must be >= 1.');
  const total = paragraphs.reduce((n, p) => n + p.length, 0);
  // Aim for an even share of the text per request, never above the limit.
  const target = Math.ceil(total / Math.max(1, Math.ceil(total / maxChars)));
  const out: string[][] = [];
  let cur: string[] = [];
  let chars = 0;
  for (const p of paragraphs) {
    const full = cur.length >= maxParagraphs || chars >= target || chars + p.length > maxChars;
    if (cur.length > 0 && full) {
      out.push(cur);
      cur = [];
      chars = 0;
    }
    cur.push(p);
    chars += p.length;
  }
  if (cur.length > 0) out.push(cur);
  return out;
}

export interface NamedChapter {
  title: string;
  text: string;
}

const CHAPTER_MARKER = /^===\s*(.+?)\s*===$/;

/**
 * Split bulk input into titled chapters on `=== Title ===` marker lines.
 * Text before the first marker becomes `Chapter 1`, numbering follows
 * position. No markers at all → one chapter. Empty segments drop.
 */
export function splitChapters(input: string): NamedChapter[] {
  const chapters: NamedChapter[] = [];
  let title: string | null = null;
  let buf: string[] = [];
  const flush = () => {
    const text = buf.join('\n').trim();
    buf = [];
    if (!text) return;
    chapters.push({ title: title ?? `Chapter ${chapters.length + 1}`, text });
  };
  for (const line of input.split(/\r?\n/)) {
    const m = line.match(CHAPTER_MARKER);
    if (m) {
      flush();
      title = m[1]!.trim() || `Chapter ${chapters.length + 1}`;
    } else {
      buf.push(line);
    }
  }
  flush();
  return chapters;
}
