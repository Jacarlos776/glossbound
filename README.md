# Glossbound

<!-- TODO: rename the repo folder and GitHub repo to glossbound. -->

Read Chinese webnovels in English, right on the page, with names and terms that stay the
same from chapter 1 to chapter 1,000.

Machine translation of webnovels falls apart over long series: 石小白 is "Shi Xiaobai" in
one chapter and "Stone Little White" in the next, a sect changes its name every few
chapters, and cultivation realms drift between three different English renderings. This
extension translates a chapter in place and builds a glossary for each novel as you read,
so every later chapter uses the same English for the same term.

> **Status:** pre-release. Not on the Chrome Web Store yet. TODO: screenshot / GIF here.

---

## Features

- **In-place translation.** Click Translate in the popup; the chapter text is replaced with
  English in the site's own layout. Toggle back to the original at any time.
- **A glossary that builds itself.** On each new chapter the extension finds likely
  names and terms, asks the model which ones are real terms and
  how to render them, and saves them to that novel's glossary.
- **You stay in control of it.** Fix a term's English or category, add terms by hand, or
  delete wrong ones; deleted terms are never added back automatically. Glossaries export
  and import as JSON, so you can back them up or share them.
- **See what was applied.** Glossary terms in the translation are underlined; hover to see
  the Chinese source. The popup shows how many terms were used and which were new.
- **Bring your own API key.** Calls go straight from your browser to the model provider.
  No server, no account, nothing stored anywhere but your browser.

### Supported sites

| Site                                         | Support                                                     |
| -------------------------------------------- | ----------------------------------------------------------- |
| 69shuba (69shu.com, 69shuba.com, 69shuba.tw) | Built-in rule, book detected from URL                       |
| WuxiaWorld                                   | Built-in rule                                               |
| NovelUpdates forum                           | Built-in rule                                               |
| Any other site                               | Generic content detection on click; you name the novel once |

---

## Install

### From source

```powershell
git clone <repo-url>
cd glossbound
npm install
npm run build
```

Then in Chrome: `chrome://extensions` → enable **Developer mode** → **Load unpacked** →
select `apps/extension/.output/chrome-mv3`.

### Set up

1. Open the extension popup → gear icon.
2. Pick a translation service, paste its API key and choose a model (**Load models** lists
   them). Supported: Google Gemini (free key from Google AI Studio), OpenAI, OpenRouter,
   DeepSeek, Ollama on your own computer, or any other OpenAI-compatible server.
   For Ollama, start it with `OLLAMA_ORIGINS=chrome-extension://*` so the extension may
   call it. Chrome asks once for permission to reach a service's server.
3. Open a chapter on a supported site and click **Translate chapter**.

---

## How it works

```
chapter text
   │
   ├─► segment (jieba) ─► TF-IDF top candidates ─► LLM gate: keep / discard + English
   │                                                     │
   │                                     new terms saved to the novel's glossary
   │                                                     │
   └─► match glossary terms in the chapter (longest match wins) ─┘
                │
                ▼
     translate with only the matched terms in the prompt ─► render in page
```

- **Term discovery:** chapters are segmented with `jieba-wasm` in the service worker and
  scored against a bundled word-frequency (IDF) table, so recurring names rank high and common words rank
  low. Only candidates not already in the glossary go to the model.
- **Matching:** leftmost-longest, non-overlapping substring match; one-character terms are
  ignored.
- **Storage:** glossaries and settings live in IndexedDB (Dexie) and `chrome.storage.local`.

---

## Development

```
packages/core/     pipeline: segment, tfidf, gate, matcher, prompts, translate, loop
apps/extension/    WXT + React MV3 extension (popup, content script, service worker)
tools/             build-idf script
```

```powershell
npm run dev          # WXT dev build with reload
npm run build        # production build
npm run test         # vitest (core + extension)
npm run typecheck
npm run lint
```

Commits follow Conventional Commits (enforced by commitlint).

---

## Roadmap

Things the extension needs to be something people use every day. TODO: trim/reorder.

- [x] Provider choice and model picker (Gemini, OpenAI-compatible, Ollama)
- [x] Edit, delete and add glossary terms by hand; import/export glossary JSON
- [x] Streaming, so the first paragraphs show while the rest translate
- [x] Translation cache, so re-opening a chapter costs nothing
- [ ] Auto-translate next chapter / translate on page load
- [ ] More site rules (e.g. other Chinese raw sites)
- [ ] Chrome Web Store listing

### Long-term goals

- [ ] **Mobile app:** an app version of the extension for reading on a phone, starting with
      Android
- [ ] **Context notes:** underline cultural terms, slang, idioms and history that English
      readers may miss (996, 内卷); hover or tap a word to read the context behind it. Can be
      turned off in Settings
- [ ] **Text formatting:** keep the bold and italics of the original page, and optionally use
      italics where English novels do (inner thoughts, emphasis)
- [ ] **Character cards:** tap a name to see who they are, their sect and their relationships,
      using only the chapters read so far, so there are no spoilers
- [ ] **Story so far:** a short recap when coming back to a novel after a break
- [ ] **Sync between devices:** glossaries and reading progress follow the reader from desktop
      to phone. Open question: how to do this while keeping "no server, no account"
- [ ] **Shared glossaries:** start a novel with a glossary another reader has already cleaned up
- [ ] **Explain this passage:** select a confusing paragraph and get a deeper explanation
- [ ] **Side-by-side view:** Chinese and English together, for language learners and for
      checking translations
- [ ] **Korean and Japanese novels:** needs new term discovery, which is Chinese-only today

---

## Related work

- **Batch translator (Python):** an earlier command-line pipeline that translated 1,428
  chapters of _The Mirror Legacy_ with persistent glossary and plot state. It now lives in
  its own repo, `xianxia-batch-translator`. TODO: link once it is on GitHub.

## Privacy

Chapter text goes only to the translation service you choose. See [PRIVACY.md](PRIVACY.md).

## License

The code is MIT. See [LICENSE](LICENSE).

The word-frequency table (`apps/extension/public/idf-zhwiki-jieba-v1.json`) is separate. It is
derived from [Chinese Wikipedia](https://zh.wikipedia.org/) articles by their contributors
(December 2026 dump; counted, converted to Simplified Chinese and filtered) and from the
dictionary of [jieba](https://github.com/fxsjy/jieba) (MIT, © Sun Junyi), and is shared under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
