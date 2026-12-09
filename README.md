# Xianxia Translator

A Python framework for translating long Chinese web novels into English using LLMs, with persistent state management across thousands of chapters — plus a Chrome extension for real-time in-browser reading.

---

## Components

| Component | Directory | Status |
|---|---|---|
| **Batch Translator** | `src/translation_project/core/` | Production (1,428 chapters translated) |
| **Chrome Extension** | `extension-v2/` | UI complete, needs V1.0 standalone refactor |
| **API Server** | `src/translation_project/server_v2/` | Functional, known bugs being fixed |
| **Python Adapters** | `src/translation_project/adapters/` | Partially built (69shuba + generic) |
| **Web Dashboard** | `dashboard/` | Scaffold only |
| **V1 Extension** | `extension/` | **Deprecated** — delete candidate |

See `docs/REPO-REPORT.md` for a full audit of every file.

---

## Batch Translation (Python)

### Project structure

```
src/translation_project/
├── core/
│   ├── engine.py          # Main pipeline (batch translation, state updates)
│   ├── prompts.py         # Prompt templates (translation, state, glossary)
│   └── state.py           # StateManager (JSON I/O, context assembly)
├── providers/             # 8 LLM adapters (Gemini, Claude, OpenCode, etc.)
├── server_v2/             # FastAPI server for extension
│   ├── server.py
│   ├── novel_store.py
│   ├── translate.py
│   └── provider.py
├── adapters/              # Site-specific chapter downloaders
│   ├── _base.py
│   ├── registry.py
│   ├── shuba.py
│   └── fetchers/
├── features/              # Ancillary features
│   ├── epub/              # EPUB conversion
│   ├── eval/              # Translation evaluation
│   ├── glossary/          # Glossary bootstrapping and audit
│   ├── export/            # Markdown → EPUB export
│   └── style/             # Style learning from samples
└── utils/                 # Chinese text, config, env, JSON extraction

extension-v2/              # Chrome extension (Vite + Lit + TypeScript)
├── src/background/        # Service worker (message router)
├── src/content/           # Content script (extraction, toolbar, cache)
├── src/popup/             # Popup UI (Lit web components)
└── src/lib/               # Shared (API client, messages, site rules)

dashboard/                 # React + Tailwind web dashboard (scaffold)
```

### Quick Start

**1. Install**
```bash
pip install -r requirements.txt
pip install -e .          # Install in editable mode
```

**2. Set up a novel**
```bash
cp -r novels/sample-novel novels/my-novel
```
Edit `novels/my-novel/config.json`. Add API keys to root `.env`.

**3. Convert EPUB to chapters**
```bash
python scripts/convert-epub.py
```
Move output into `novels/my-novel/raw-chapters/`.

**4. Bootstrap glossary (optional)**
```bash
python scripts/bootstrap-glossary.py --novel my-novel --wiki https://example.fandom.com
```

**5. Translate**
```bash
python scripts/translate.py --novel my-novel --provider opencode
python scripts/translate.py --novel my-novel --loop    # Run overnight
```

**6. Export to EPUB**
```bash
python scripts/export-epub.py --novel my-novel
```

Providers: `gemini`, `claude`, `opencode`, `openrouter`, `groq`, `mistral`, `cerebras`, `auto` (rotates all).

### Translation Freedom

| Level | Name | Behavior |
|---|---|---|
| 1 | Literal | Match source sentence structure closely |
| 2 | Conservative | Reword for clarity, preserve structure |
| 3 | Balanced | Natural translation, light rephrasing |
| 4 | Flowing | Restructure sentences, trim padding |
| 5 | Liberal | Full prose adaptation |

---

## Chrome Extension

### Setup
```bash
cd extension-v2
npm install
npm run build
```
Load `dist/` as unpacked extension in Chrome.

### Start the server
```bash
python scripts/serve-v2.py    # Starts at localhost:8010
```

The extension currently depends on the server. V1.0 will add standalone LLM API calls directly from the background SW.

---

## Engineering Highlights

- **Tiered context injection** — key terms always injected; everything else only when detected in current batch. Keeps context under ~56K chars at 1,000+ chapters.
- **JSON-delta state management** — incremental updates, not full rewrites. Crash-resistant.
- **8 LLM providers** — single interface: Gemini, Claude, OpenCode, OpenRouter, Groq, Mistral, Cerebras, Ollama.
- **Chained glossary extraction** — multi-turn LLM follow-up while context is warm, captures CJK source fields reliably.
- **Concurrent extension workers** — 4-6 workers translate paragraphs in parallel with ordered delivery.
- **IndexedDB paragraph cache** — SHA-256 hashing, 5,000-entry LRU eviction.

---

## Research Context

This project is the testbed for an academic paper on state-managed long-document machine translation. See `docs/SP.md` for the proposal.

---

## Docs Index

| File | Purpose |
|---|---|
| `docs/v1.0-scope.md` | V1.0 shipping target |
| `docs/v2-roadmap.md` | Full V2 feature spec |
| `docs/BUILD-TODO.md` | Concrete implementation plan |
| `docs/REPO-REPORT.md` | Full codebase audit (July 2026) |
| `docs/architecture/` | Design docs (batching, extension, server, pipeline) |
| `docs/eval-plan.md` | Evaluation infrastructure |
| `docs/research/` | Commercial analysis, extension architecture research |
