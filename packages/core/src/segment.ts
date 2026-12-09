/**
 * Word segmentation for TF-IDF mining (Ch. 3 Per-Chapter Loop, D78).
 *
 * The segmenter itself is injected: jieba-wasm needs async WASM init in the
 * browser (`init()` from 'jieba-wasm/web') but is synchronous in Node, so each
 * app passes its own ready `cut` function. Every caller must use the same
 * jieba-wasm build that produced the IDF table (tools/build-idf.mjs).
 */
export type CutFn = (text: string, hmm?: boolean) => string[];

/**
 * Candidate filter, identical to tools/build-idf.mjs keepToken():
 * at least two characters, no digits / punctuation / symbols / whitespace,
 * and at least one Han character.
 */
export function keepToken(w: string): boolean {
  return [...w].length >= 2 && !/[\d０-９\p{P}\p{S}\s]/u.test(w) && /\p{Script=Han}/u.test(w);
}

/** Segment text with HMM on and keep only candidate-shaped tokens (with repeats, in order). */
export function segment(text: string, cut: CutFn): string[] {
  return cut(text, true).filter(keepToken);
}
