import { isGlossaryEligible, type Term } from './terms';

interface TrieNode {
  children: Map<string, TrieNode>;
  term: Term | null;
}

function buildTrie(terms: Term[]): TrieNode {
  const root: TrieNode = { children: new Map(), term: null };
  for (const t of terms) {
    if (!isGlossaryEligible(t.zh)) continue;
    let node = root;
    for (const ch of t.zh) {
      let next = node.children.get(ch);
      if (!next) {
        next = { children: new Map(), term: null };
        node.children.set(ch, next);
      }
      node = next;
    }
    // Same zh twice is a data error upstream; first one wins, deterministically.
    node.term ??= t;
  }
  return root;
}

export interface Occurrence {
  term: Term;
  /** Code-point offsets into the scanned text, end exclusive. */
  start: number;
  end: number;
}

/**
 * Leftmost-longest, non-overlapping substring matching (Ch. 3 System).
 * Scanning left to right, at each position take the longest glossary term
 * that matches there and skip past it, so a shorter term nested inside a
 * longer match is not matched again. One-character terms never match.
 * Chinese has no word boundaries, so a term matches anywhere it occurs.
 */
export function findOccurrences(text: string, terms: Term[]): Occurrence[] {
  if (!text || terms.length === 0) return [];
  const root = buildTrie(terms);
  const chars = [...text];
  const out: Occurrence[] = [];
  let i = 0;
  while (i < chars.length) {
    let node = root;
    let best: { term: Term; end: number } | null = null;
    for (let j = i; j < chars.length; j++) {
      const next = node.children.get(chars[j]!);
      if (!next) break;
      node = next;
      if (node.term) best = { term: node.term, end: j + 1 };
    }
    if (best) {
      out.push({ term: best.term, start: i, end: best.end });
      i = best.end;
    } else {
      i++;
    }
  }
  return out;
}

/** Distinct matched terms in order of first occurrence: the matched-only injection set. */
export function findMatches(text: string, terms: Term[]): Term[] {
  const seen = new Map<string, Term>();
  for (const o of findOccurrences(text, terms))
    if (!seen.has(o.term.id)) seen.set(o.term.id, o.term);
  return [...seen.values()];
}
