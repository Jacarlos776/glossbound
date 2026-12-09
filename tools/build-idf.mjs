// Build the TF-IDF background table (Ch. 3, Per-Chapter Loop; D53, D78).
//
// Document unit: one chapter. Corpus: GuoFeng V1 TRAIN (train.zh), every book
// except the study novel. Segmenter: the same jieba-wasm build the extension
// and harness use, with the same token filter, so all three score candidates
// identically.
//
// Usage: node tools/build-idf.mjs <train.zh> <out.json> [excludeBookId=100-jdxx] [minDf=2]
// Output: {"source","excludedBook","segmenter","docs","minDf","df":{word:count}}
// IDF is computed at load time as ln((docs + 1) / (df + 1)) + 1; words absent
// from the table get df = 0.

import { createReadStream, writeFileSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { cut } from 'jieba-wasm';

const [, , inPath, outPath, excludeBook = '100-jdxx', minDfArg = '2'] = process.argv;
if (!inPath || !outPath) {
  console.error('Usage: node tools/build-idf.mjs <train.zh> <out.json> [excludeBookId] [minDf]');
  process.exit(1);
}
const minDf = Number(minDfArg);

/** Same filter as packages/core segment.ts: >= 2 chars, no digits/punctuation/space, has Han. */
export function keepToken(w) {
  return [...w].length >= 2 && !/[\d０-９\p{P}\p{S}\s]/u.test(w) && /\p{Script=Han}/u.test(w);
}

const df = new Map();
let docs = 0;
let books = 0;
let skippedBook = false;
let inExcluded = false;
let chapterLines = [];

function flushChapter() {
  if (inExcluded || chapterLines.length === 0) {
    chapterLines = [];
    return;
  }
  const seen = new Set();
  for (const w of cut(chapterLines.join('\n'), true)) if (keepToken(w)) seen.add(w);
  for (const w of seen) df.set(w, (df.get(w) ?? 0) + 1);
  docs++;
  chapterLines = [];
  if (docs % 2000 === 0) console.error(`  ${docs} chapters, ${df.size} types`);
}

const started = Date.now();
const rl = createInterface({ input: createReadStream(inPath, 'utf8'), crlfDelay: Infinity });
for await (const line of rl) {
  const book = line.match(/^<BOOK id="([^"]+)">/);
  if (book) {
    flushChapter();
    inExcluded = book[1] === excludeBook;
    if (inExcluded) skippedBook = true;
    else books++;
    continue;
  }
  if (/^<CHAPTER id="/.test(line)) {
    flushChapter();
    continue;
  }
  if (/^<\/(CHAPTER|BOOK)>/.test(line)) continue;
  chapterLines.push(line);
}
flushChapter();

if (!skippedBook) console.error(`WARNING: book ${excludeBook} not found; nothing excluded.`);
const kept = Object.fromEntries([...df].filter(([, n]) => n >= minDf).sort((a, b) => b[1] - a[1]));
const out = {
  source: 'GuoFeng V1 TRAIN train.zh',
  excludedBook: excludeBook,
  segmenter: 'jieba-wasm 2.4.0, cut(text, hmm=true)',
  docs,
  books,
  minDf,
  df: kept,
};
writeFileSync(outPath, JSON.stringify(out));
const mb = (statSync(outPath).size / 1e6).toFixed(1);
console.error(
  `done: ${books} books, ${docs} chapters, ${df.size} types (${Object.keys(kept).length} with df>=${minDf}), ` +
    `${mb} MB, ${((Date.now() - started) / 1000).toFixed(0)} s`,
);
