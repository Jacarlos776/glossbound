/** Split pasted chapter text into paragraphs: one+ newlines, trimmed, no empties. */
export function splitParagraphs(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Chunk paragraphs into fixed-size batches for one-LLM-call-per-batch. */
export function splitBatches(paragraphs: string[], size: number): string[][] {
  if (size < 1) throw new Error('Batch size must be >= 1.');
  const out: string[][] = [];
  for (let i = 0; i < paragraphs.length; i += size) {
    out.push(paragraphs.slice(i, i + size));
  }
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
