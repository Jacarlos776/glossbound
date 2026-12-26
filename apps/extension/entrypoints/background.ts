import init, { cut } from 'jieba-wasm/web';
import {
  LlmHttpError,
  processChapter,
  setLlmTracer,
  sumUsage,
  translateTitle,
  type IdfTable,
  type LlmTraceEvent,
  type LlmUsage,
  type Novel,
  type Term,
} from '@glossbound/core';

import {
  batchCache,
  db,
  deleteLegacyDatabase,
  glossary,
  latestSummary,
  runLog,
  type RunSummary,
} from '../lib/db';
import { chapterKeyFor, chapterNumberFromTitle, identifyNovel } from '../lib/identity';
import type {
  NovelChoice,
  OkResponse,
  PageInfo,
  PageMessage,
  PageResponse,
  PopupMessage,
  StateResponse,
  TabState,
  TranslateResponse,
} from '../lib/messages';
import { requireConsent } from '../lib/consent';
import { appendDebug, type DebugEntry } from '../lib/debug-log';
import type { ActiveLlm } from '../lib/llm-settings';
import {
  batchSizeItem,
  consentItem,
  debugItem,
  debugLogItem,
  getActiveLlm,
  runningTabsItem,
} from '../lib/settings';

// NOTE: defineBackground is a WXT auto-import (never import from 'wxt').
export default defineBackground(() => {
  setLlmTracer(onLlmEvent);
  void debugItem.getValue().then((on) => (debugOn = on));
  debugItem.watch((on) => (debugOn = on ?? false));
  chrome.runtime.onInstalled.addListener(() => {
    void deleteLegacyDatabase().catch(() => undefined);
  });
  chrome.runtime.onMessage.addListener((raw, _sender, sendResponse) => {
    const msg = raw as PopupMessage;
    const handlers: Record<PopupMessage['type'], () => Promise<unknown>> = {
      GET_TAB_STATE: () => getTabState((msg as { tabId: number }).tabId),
      TRANSLATE_TAB: () => translateTab((msg as { tabId: number }).tabId),
      SET_MODE: () => setMode(msg as Extract<PopupMessage, { type: 'SET_MODE' }>),
      BIND_NOVEL: () => bindNovel(msg as Extract<PopupMessage, { type: 'BIND_NOVEL' }>),
      UNBIND_NOVEL: () => unbindNovel((msg as { tabId: number }).tabId),
    };
    const handler = handlers[msg?.type];
    if (!handler) return false;
    void handler()
      .catch((err: unknown) => ({ ok: false, error: (err as Error).message }))
      .then(sendResponse);
    return true;
  });
});

// ─── Debug mode ──────────────────────────────────────────────

let debugOn = false;
/** The call being waited on right now, for the banner. */
let waitingFor: LlmTraceEvent | null = null;
let debugWrites: Promise<void> = Promise.resolve();

function recordDebug(entry: DebugEntry): void {
  if (!debugOn) return;
  console.debug('[Glossbound]', entry);
  // One write at a time, so concurrent events never overwrite each other.
  debugWrites = debugWrites
    .then(async () => debugLogItem.setValue(appendDebug(await debugLogItem.getValue(), entry)))
    .catch(() => undefined);
}

function onLlmEvent(e: LlmTraceEvent): void {
  if (e.phase === 'start' || e.phase === 'retry') waitingFor = e;
  else if (waitingFor?.callId === e.callId) waitingFor = null;
  recordDebug(e);
}

// ─── Segmenter + IDF (lazy; the service worker may restart at any time) ──

let ready: Promise<IdfTable> | null = null;

function ensureMiningAssets(): Promise<IdfTable> {
  ready ??= (async () => {
    await init({ module_or_path: chrome.runtime.getURL('/jieba.wasm') });
    const res = await fetch(chrome.runtime.getURL('/idf-zhwiki-jieba-v1.json'));
    if (!res.ok) throw new Error('IDF table missing from the extension build.');
    return (await res.json()) as IdfTable;
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

// ─── Talking to the page ─────────────────────────────────────

async function sendToTab<T extends PageResponse>(
  tabId: number,
  message: PageMessage,
  timeoutMs = 15_000,
): Promise<T> {
  return (await Promise.race([
    chrome.tabs.sendMessage(tabId, message),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Page did not respond in time.')), timeoutMs),
    ),
  ])) as T;
}

/**
 * Known sites get the content script from the manifest. Anywhere else the
 * popup click grants activeTab, so inject the same script on demand.
 */
async function ensureContentScript(tabId: number): Promise<void> {
  try {
    const pong = await sendToTab(tabId, { type: 'PAGE_PING' }, 1_500);
    if (pong.ok) return;
  } catch {
    /* not injected yet */
  }
  await chrome.scripting.executeScript({ target: { tabId }, files: ['/content-scripts/novel.js'] });
}

async function readPage(tabId: number): Promise<PageInfo> {
  await ensureContentScript(tabId);
  const res = await sendToTab(tabId, { type: 'PAGE_INFO' });
  if (!res.ok) throw new Error(res.error);
  if (!res.page) throw new Error('No page info.');
  return res.page;
}

async function banner(tabId: number, text: string | null, error = false): Promise<void> {
  await sendToTab(tabId, { type: 'PAGE_STATUS', text, error }).catch(() => undefined);
}

// ─── Novel resolution ────────────────────────────────────────

/** The page's novel, creating it on known sites. null = unknown site not bound yet. */
async function resolveNovel(page: PageInfo): Promise<Novel | null> {
  const id = identifyNovel(page.url);
  if (id.kind === 'known') {
    const existing = await db.novels.get(id.novelId);
    if (existing) return existing;
    return glossary.createNovel(page.novelTitle || id.novelId, { id: id.novelId });
  }
  const binding = await db.bindings.get(id.bindingKey);
  return binding ? ((await db.novels.get(binding.novelId)) ?? null) : null;
}

function choice(n: Novel): NovelChoice {
  return { id: n.id, title: n.title, ...(n.titleEn ? { titleEn: n.titleEn } : {}) };
}

// ─── Handlers ────────────────────────────────────────────────

async function getTabState(tabId: number): Promise<StateResponse> {
  const setup = (await getActiveLlm()).missing;
  let page: PageInfo;
  try {
    page = await readPage(tabId);
  } catch {
    const state: TabState = {
      status: 'unsupported',
      reason: 'This page cannot be translated.',
      setup,
    };
    return { ok: true, state };
  }
  if (page.paragraphs.length === 0) {
    return {
      ok: true,
      state: { status: 'unsupported', reason: 'No chapter text found on this page.', setup },
    };
  }
  const novel = await resolveNovel(page);
  const mode = await sendToTab(tabId, { type: 'PAGE_GET_MODE' })
    .then((r) => (r.ok ? (r.mode ?? null) : null))
    .catch(() => null);
  const state: TabState = {
    status: 'ready',
    setup,
    page: {
      novelTitle: page.novelTitle,
      chapterTitle: page.chapterTitle,
      chapterNumber: chapterNumberFromTitle(page.chapterTitle),
      paragraphCount: page.paragraphs.length,
    },
    novel: novel ? { ...choice(novel), termCount: await glossary.countTerms(novel.id) } : null,
    bound: !!novel && identifyNovel(page.url).kind === 'binding',
    novels: novel ? [] : (await glossary.listNovels()).map(choice),
    lastRun: novel
      ? ((await latestSummary(novel.id, chapterKeyFor(page.url))) ??
        (await latestSummary(novel.id)))
      : null,
    mode,
    running: (await runningTabsItem.getValue()).includes(tabId),
  };
  return { ok: true, state };
}

async function bindNovel(msg: {
  tabId: number;
  novelId?: string;
  newTitle?: string;
}): Promise<StateResponse> {
  const page = await readPage(msg.tabId);
  const id = identifyNovel(page.url);
  if (id.kind !== 'binding') throw new Error('This site picks its novel automatically.');
  let novelId = msg.novelId;
  if (!novelId) {
    const title = msg.newTitle?.trim();
    if (!title) throw new Error('Enter a novel title.');
    novelId = (await glossary.createNovel(title)).id;
  } else {
    await glossary.requireNovel(novelId);
  }
  await db.bindings.put({ key: id.bindingKey, novelId });
  return getTabState(msg.tabId);
}

/** Undo a wrong pick: the novel and its glossary stay, only this book's link is removed. */
async function unbindNovel(tabId: number): Promise<StateResponse> {
  const page = await readPage(tabId);
  const id = identifyNovel(page.url);
  if (id.kind !== 'binding') throw new Error('This site picks its novel automatically.');
  await db.bindings.delete(id.bindingKey);
  return getTabState(tabId);
}

async function setMode(msg: {
  tabId: number;
  mode: 'translated' | 'original';
}): Promise<OkResponse> {
  const r = await sendToTab(msg.tabId, { type: 'PAGE_SET_MODE', mode: msg.mode });
  return r.ok ? { ok: true } : r;
}

/** Same text ignoring whitespace (titles vs. first lines). `\s` also covers full-width U+3000. */
function sameText(a: string | undefined, b: string): boolean {
  const norm = (s: string) => s.replace(/\s/g, '');
  return a !== undefined && norm(a) === norm(b);
}

const total = (u: LlmUsage | null) => (u ? (u.inTokens ?? 0) + (u.outTokens ?? 0) : 0);

/** Rate limits and key problems in words a reader can act on. */
function friendlyError(err: unknown, llm: ActiveLlm | null): string {
  const name = llm?.name ?? 'The translation service';
  if (err instanceof LlmHttpError) {
    if (err.status === 429) {
      if (err.perDay) return `Today's free ${name} quota is used up. Try again tomorrow.`;
      const s = err.retryAfterMs ? Math.ceil(err.retryAfterMs / 1000) : 60;
      return `${name} rate limit reached. Wait about ${s} seconds and try again; the glossary work so far is saved.`;
    }
    // Gemini answers a bad key with 400; OpenAI-style servers use 400 for bad requests.
    const keyStatus = llm?.provider === 'gemini' ? [400, 401, 403] : [401, 403];
    if (keyStatus.includes(err.status))
      return `${name} rejected the API key. Check it in Settings.`;
    if (err.status === 404)
      return `${name} does not know the model "${llm?.model ?? ''}". Pick another in Settings.`;
    if (err.status >= 500) return `${name} is busy right now. Try again in a minute.`;
  }
  return (err as Error).message;
}

async function translateTab(tabId: number): Promise<TranslateResponse> {
  requireConsent(await consentItem.getValue());
  const running = await runningTabsItem.getValue();
  if (running.includes(tabId)) throw new Error('This tab is already translating.');
  await runningTabsItem.setValue([...running, tabId]);
  let llm: ActiveLlm | null = null;
  debugOn = await debugItem.getValue();
  // The banner counts the seconds, so a slow model never looks frozen.
  let stage = 'Preparing…';
  let stageStart = Date.now();
  const status = () => {
    const s = Math.round((Date.now() - stageStart) / 1000);
    const wait =
      debugOn && waitingFor ? ` · waiting for ${waitingFor.model} (${waitingFor.provider})` : '';
    return s >= 3 ? `${stage} ${s}s${wait}` : stage;
  };
  const setStage = (text: string) => {
    stage = text;
    stageStart = Date.now();
    void banner(tabId, status());
  };
  const ticker = setInterval(() => void banner(tabId, status()), 1000);
  try {
    llm = await getActiveLlm();
    if (llm.missing) throw new Error(`${llm.missing} (Settings)`);
    const { apiKey, model, endpoint } = llm;
    const page = await readPage(tabId);
    if (page.paragraphs.length === 0) throw new Error('No chapter text found on this page.');
    const novel = await resolveNovel(page);
    if (!novel) throw new Error('Choose which novel this page belongs to first.');

    setStage('Preparing…');
    const [idf, batchSize] = await Promise.all([ensureMiningAssets(), batchSizeItem.getValue()]);
    const runId = crypto.randomUUID();
    const extraUsage: LlmUsage[] = [];
    let extraCalls = 0;

    // English title once per novel (D76). Failure is cosmetic: carry on.
    if (!novel.titleEn) {
      try {
        const t = await translateTitle({ apiKey, model, endpoint, title: novel.title });
        extraUsage.push(t.usage);
        extraCalls++;
        await runLog.putCall({
          runId,
          kind: 'title',
          batchIdx: null,
          injectedIds: [],
          inTokens: t.usage.inTokens,
          outTokens: t.usage.outTokens,
          latencyMs: t.latencyMs,
          cached: false,
        });
        if (t.title) await glossary.setTitleEn(novel.id, t.title);
      } catch {
        /* keep going without an English title */
      }
    }

    // The chapter title rides along as paragraph 0, as in GuoFeng's chapters.
    // Many sites already repeat it as the first line of the text: then it is
    // paragraph 0 as-is, not added a second time.
    const title = page.chapterTitle.trim();
    const paragraphs =
      title && !sameText(page.paragraphs[0], title) ? [title, ...page.paragraphs] : page.paragraphs;
    const chapterKey = chapterKeyFor(page.url);
    const chapterNumber = chapterNumberFromTitle(title);

    const render = (texts: string[], terms: Term[], partial: boolean) =>
      sendToTab(tabId, {
        type: 'PAGE_RENDER',
        title: title ? (texts[0] ?? null) : null,
        paragraphs: title ? texts.slice(1) : texts,
        terms: terms.map((t) => ({ zh: t.zh, en: t.en, category: t.category })),
        partial,
      });

    const out = await processChapter(
      {
        glossary,
        log: runLog,
        cache: batchCache,
        apiKey,
        model,
        endpoint,
        cut,
        idf,
        batchSize,
        newRunId: () => runId,
      },
      { novelId: novel.id, chapterKey, chapterNumber, chapterTitle: title, paragraphs },
      {
        onStage: (s) =>
          setStage(s === 'mining' ? 'Finding glossary terms…' : 'Translating chapter…'),
        onPartial: (texts, injected) => {
          stage = `Translating chapter (${texts.length} of ${paragraphs.length} paragraphs)…`;
          // Only a preview: the full render below reports any page problem.
          void render(texts, injected, true).catch(() => undefined);
        },
      },
    );
    clearInterval(ticker);

    await render(out.texts, out.injected, false);

    const usage = sumUsage([
      out.usage,
      ...(out.mining?.usage ? [out.mining.usage] : []),
      ...extraUsage,
    ]);
    const summary: RunSummary = {
      runId,
      novelId: novel.id,
      chapterKey,
      chapterTitle: title,
      chapterNumber,
      termsUsed: out.injected.length,
      addedIds: out.mining?.added.map((t) => t.id) ?? [],
      mining: out.mining
        ? {
            candidates: out.mining.candidates.length,
            kept: out.mining.keptCount,
            complete: out.mining.complete,
          }
        : null,
      tokens: usage.inTokens === null && usage.outTokens === null ? null : total(usage),
      calls: out.translateCalls + (out.mining?.usage ? 1 : 0) + extraCalls,
      createdAt: new Date().toISOString(),
    };
    await db.summaries.put(summary);
    return { ok: true, summary };
  } catch (err) {
    clearInterval(ticker);
    const message = friendlyError(err, llm);
    recordDebug({
      at: new Date().toISOString(),
      callId: `run-${Date.now()}`,
      phase: 'error',
      step: 'run',
      // The reader's message, then the raw error and where it came from.
      message: [...new Set([message, (err as Error).message, (err as Error).stack ?? ''])]
        .filter(Boolean)
        .join('\n'),
    });
    await banner(tabId, `Translation failed: ${message.slice(0, 160)}`, true);
    throw new Error(message);
  } finally {
    clearInterval(ticker);
    waitingFor = null;
    await runningTabsItem.setValue((await runningTabsItem.getValue()).filter((t) => t !== tabId));
  }
}
