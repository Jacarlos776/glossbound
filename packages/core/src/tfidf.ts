/**
 * TF-IDF candidate ranking.
 *
 * TF: raw count of the token in the chapter. IDF: from a table of document
 * frequencies over Chinese Wikipedia and jieba's dictionary, built offline by
 * tools/build-idf.mjs. Tokens absent from the table get df = 0 (rarest).
 */
export interface IdfTable {
  /** Number of documents the table was built from. */
  docs: number;
  /** Document frequency per token (tokens with low df may be pruned). */
  df: Record<string, number>;
  source?: string;
  license?: string;
  segmenter?: string;
  minDf?: number;
}

export interface Candidate {
  zh: string;
  /** Occurrences in the chapter. */
  tf: number;
  score: number;
}

export const DEFAULT_TOP_K = 30;

export function idf(table: IdfTable, token: string): number {
  return Math.log((table.docs + 1) / ((table.df[token] ?? 0) + 1)) + 1;
}

/**
 * Rank a chapter's tokens (already segmented and filtered) and return the
 * top K not already in the glossary. Ties break on the token itself so the
 * order is deterministic.
 */
export function rankCandidates(
  tokens: string[],
  table: IdfTable,
  opts: { topK?: number; exclude?: ReadonlySet<string> } = {},
): Candidate[] {
  const topK = opts.topK ?? DEFAULT_TOP_K;
  const tf = new Map<string, number>();
  for (const t of tokens) {
    if (opts.exclude?.has(t)) continue;
    tf.set(t, (tf.get(t) ?? 0) + 1);
  }
  return [...tf]
    .map(([zh, n]) => ({ zh, tf: n, score: n * idf(table, zh) }))
    .sort((a, b) => b.score - a.score || (a.zh < b.zh ? -1 : a.zh > b.zh ? 1 : 0))
    .slice(0, topK);
}
