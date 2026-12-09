// Copy jieba-wasm's browser WASM into public/ so the service worker can load
// it by URL (chrome.runtime.getURL('jieba.wasm')). Runs before dev/build.
// The IDF table (public/idf-guofeng-v1.json) is committed; rebuild it with
// tools/build-idf.mjs and copy it here if the segmenter changes.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// The package exports only its entry points; the .wasm sits next to the web one.
const webDir = dirname(fileURLToPath(import.meta.resolve('jieba-wasm/web')));
const out = join(here, '..', 'public');
mkdirSync(out, { recursive: true });
copyFileSync(join(webDir, 'jieba_rs_wasm_bg.wasm'), join(out, 'jieba.wasm'));
console.log('copied jieba.wasm -> public/');
