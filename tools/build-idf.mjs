// Build the word-frequency (IDF) table that term discovery scores chapters against.
//
// Two openly licensed sources:
// - Chinese Wikipedia articles (CC BY-SA 4.0), for how rare a word is in general
// - the dictionary inside jieba-wasm (MIT), whose word counts cover the everyday
//   narrative words (知道, 什么) that encyclopedia articles rarely use
//
// Uses the same jieba-wasm build and token filter as the extension, so both
// split words identically.
//
// Get zhwiki-<date>-pages-articles1.xml-p1p<n>.bz2 from https://dumps.wikimedia.org/zhwiki/
// and run (needs bzip2, which Git for Windows includes; takes a few minutes):
//   bzip2 -dc <dump.bz2> | node tools/build-idf.mjs <dump date> <out.json>
//
// Output: {"source","license","segmenter","docs","minDf","df":{word:count}}
// IDF is computed at load time as ln((docs + 1) / (df + 1)) + 1; words absent
// from the table get df = 0.

import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';

const [, , dumpDate, outPath] = process.argv;
if (!dumpDate || !outPath) {
  console.error('Usage: bzip2 -dc <dump.bz2> | node tools/build-idf.mjs <dump date> <out.json>');
  process.exit(1);
}

/** Articles are cut to about a chapter's length, so document counts are comparable. */
const MAX_CHARS = 3000;
const MIN_HAN = 300;
const WORDS_PER_CHAPTER = 1500;
const MIN_DF = 5;

/** Same filter as packages/core segment.ts: >= 2 chars, no digits/punctuation/space, has Han. */
const keepToken = (w) =>
  [...w].length >= 2 && !/[\d０-９\p{P}\p{S}\s]/u.test(w) && /\p{Script=Han}/u.test(w);

// ─── jieba and its dictionary ────────────────────────────────

/**
 * jieba-wasm has no way to list its dictionary, but unpacks it as plain text
 * ("word count tag" lines) in WASM memory, so read it from there.
 */
function loadJieba() {
  const RealInstance = WebAssembly.Instance;
  let memory;
  WebAssembly.Instance = new Proxy(RealInstance, {
    construct(Target, args) {
      const instance = new Target(...args);
      memory = instance.exports.memory;
      return instance;
    },
  });
  const fromCore = createRequire(new URL('../packages/core/package.json', import.meta.url));
  const { cut } = fromCore('jieba-wasm');
  WebAssembly.Instance = RealInstance;
  cut('知道', true); // unpacks the dictionary

  const bytes = Buffer.from(memory.buffer);
  let text = '';
  for (let at = -1; (at = bytes.indexOf('\n知道 ', at + 1)) >= 0;) {
    const end = bytes.indexOf(0, at);
    const found = bytes.toString('utf8', bytes.lastIndexOf(0, at) + 1, end < 0 ? undefined : end);
    if (found.length > text.length) text = found;
  }
  const counts = new Map();
  for (const line of text.split('\n')) {
    const m = line.match(/^(\S+) (\d+)( \w+)?$/);
    if (m) counts.set(m[1], Number(m[2]));
  }
  if (counts.size < 300_000) throw new Error(`jieba dictionary not found (${counts.size} words)`);
  return { cut, counts };
}

// ─── Wikipedia text ──────────────────────────────────────────

const map = JSON.parse(readFileSync(new URL('traditional-to-simplified.json', import.meta.url)));
const toChars = [...map.to];
const simplifiedOf = new Map([...map.from].map((c, i) => [c, toChars[i]]));
/** Chinese Wikipedia mixes both scripts; the novels are in Simplified. */
const simplify = (s) => s.replace(/\p{Script=Han}/gu, (c) => simplifiedOf.get(c) ?? c);

/** `-{zh-hans:x;zh-hant:y}-` marks regional variants: keep the Simplified one. */
function pickVariant(_, body) {
  const rule = body.slice(body.indexOf('|') + 1);
  const hans = rule.match(/zh-(?:hans|cn):([^;]*)/);
  if (hans) return hans[1];
  return rule.includes(':') ? '' : rule;
}

/** Wikitext -> prose lines. Rough on purpose: only word counts are taken from it. */
function plainText(wikitext) {
  let t = wikitext
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(
      /<!--.*?-->|<ref[^>/]*\/>|<ref.*?<\/ref>|<(math|gallery|table|pre|code|timeline)[^>]*>.*?<\/\1>/gs,
      '',
    );
  // Templates and tables nest, so peel them from the inside out.
  for (let i = 0; i < 6; i++) {
    const next = t.replace(/\{\{[^{}]*\}\}|\{\|(?:(?!\{\|).)*?\|\}/gs, '');
    if (next === t) break;
    t = next;
  }
  return t
    .replace(/-\{(.*?)\}-/gs, pickVariant)
    .replace(
      /\[\[(?:File|Image|Category|文件|檔案|档案|图像|圖像|分类|分類)[^[\]]*(?:\[\[[^\]]*\]\][^[\]]*)*\]\]/gi,
      '',
    )
    .replace(/\[\[(?:[^[\]|]*\|)?([^[\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/\S+ ?([^\]]*)\]/g, '$1')
    .replace(/<[^>]+>|https?:\/\/\S+|'{2,}|__\w+__/g, '')
    .split('\n')
    .map((l) => l.replace(/^[*#:; ]+|[*#:; ]+$/g, ''))
    .filter((l) => l.length >= 15 && !/^[=|{!]/.test(l))
    .join('\n');
}

/** The wikitext of every article (no redirects, talk pages or templates). */
async function* articles(input) {
  let isArticle = false;
  let buf = null;
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    const s = line.trimStart();
    if (s.startsWith('<page>')) isArticle = false;
    else if (s.startsWith('<ns>')) isArticle = s.startsWith('<ns>0<');
    else if (s.startsWith('<redirect')) isArticle = false;
    else if (s.startsWith('<text') && isArticle) buf = [s.slice(s.indexOf('>') + 1)];
    else if (buf) buf.push(line);
    if (buf && line.includes('</text>')) {
      yield buf.join('\n').split('</text>')[0];
      buf = null;
    }
  }
}

// ─── Count ───────────────────────────────────────────────────

const started = Date.now();
const { cut, counts } = loadJieba();
const df = new Map();
let docs = 0;
for await (const wikitext of articles(process.stdin)) {
  const text = plainText(wikitext).slice(0, MAX_CHARS);
  if ((text.match(/[\u4e00-\u9fff]/g) ?? []).length < MIN_HAN) continue;
  for (const w of new Set(cut(simplify(text), true).filter(keepToken))) {
    df.set(w, (df.get(w) ?? 0) + 1);
  }
  docs++;
  if (docs % 5000 === 0) console.error(`  ${docs} articles, ${df.size} words`);
}
if (docs === 0) throw new Error('No articles found on stdin.');

// A word is as common as whichever source says it is more common. The
// dictionary's count becomes the chance of seeing the word in one chapter.
const dictTotal = [...counts.values()].reduce((a, b) => a + b, 0);
for (const [w, n] of counts) {
  if (!keepToken(w)) continue;
  const inChapter = 1 - Math.exp((-n / dictTotal) * WORDS_PER_CHAPTER);
  df.set(w, Math.max(df.get(w) ?? 0, Math.round(docs * inChapter)));
}

const kept = [...df]
  .filter(([, n]) => n >= MIN_DF)
  .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
const json = JSON.stringify({
  source: `Chinese Wikipedia ${dumpDate} (dumps.wikimedia.org); jieba dictionary (MIT)`,
  license: 'CC BY-SA 4.0',
  segmenter: 'jieba-wasm 2.4.0, cut(text, hmm=true)',
  docs,
  minDf: MIN_DF,
  df: Object.fromEntries(kept),
});
writeFileSync(outPath, json);
console.error(
  `done: ${docs} articles, ${kept.length} words, ${(Buffer.byteLength(json) / 1e6).toFixed(1)} MB, ` +
    `${((Date.now() - started) / 1000).toFixed(0)} s`,
);
