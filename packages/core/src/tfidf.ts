/**
 * TF-IDF candidate ranking (Ch. 3 Per-Chapter Loop; D53, D79).
 *
 * TF: raw count of the token in the chapter. IDF: from a table of chapter
 * document frequencies over the other GuoFeng V1 novels, built offline by
 * tools/build-idf.mjs. Tokens absent from the table get df = 0 (rarest).
 */
export interface IdfTable {
  /** Number of chapters (documents) the table was built from. */
  docs: number;
  /** Chapter document frequency per token (tokens with low df may be pruned). */
  df: Record<string, number>;
  source?: string;
  excludedBook?: string;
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

export interface PooledCandidate {
  zh: string;
  /** First chapter (1-based) whose top-K list held it. */
  firstChapter: number;
  /** Chapters (1-based) whose top-K list held it. */
  rankedIn: number[];
  /** Chapters (1-based) whose text contains the token at all. */
  occursIn: number;
}

/**
 * Experiment A pooling (D60): merge every chapter's top-K list, then drop
 * candidates whose token occurs in only one chapter's text. "Occurs" counts
 * chapter texts containing the token, not chapters whose top-K held it, so a
 * name ranked in one chapter but mentioned in many is kept.
 */
export function poolCandidates(
  perChapter: Candidate[][],
  chapterTokens: string[][],
  minChapters = 2,
): PooledCandidate[] {
  const occurs = new Map<string, number>();
  for (const tokens of chapterTokens) {
    for (const t of new Set(tokens)) occurs.set(t, (occurs.get(t) ?? 0) + 1);
  }
  const pooled = new Map<string, PooledCandidate>();
  perChapter.forEach((list, i) => {
    for (const c of list) {
      const p = pooled.get(c.zh);
      if (p) p.rankedIn.push(i + 1);
      else
        pooled.set(c.zh, {
          zh: c.zh,
          firstChapter: i + 1,
          rankedIn: [i + 1],
          occursIn: occurs.get(c.zh) ?? 0,
        });
    }
  });
  return [...pooled.values()].filter((p) => p.occursIn >= minChapters);
}
