import { getPageInfo } from './extractor';
import {
  createToolbar,
  showToolbar,
  hideToolbar,
  updateProgress,
  setTranslated,
  setShowingOriginal,
  setError,
} from './toolbar';
import {
  applyBatch,
  toggleTranslation as doToggle,
  undoTranslation as doUndo,
  resetTranslationState,
  setOriginalParagraphs,
  appendToTranslationCache,
  isShowingOriginal,
  getBatchSize,
} from './translator';
import { evictOldEntries } from './cache';

// ─── Chapter cache (chrome.storage.local) ─────────────────────

function storageKey(): string {
  const url = new URL(window.location.href);
  return url.pathname.replace(/\/+$/, '').split('/').pop() || url.pathname;
}

function novelStorageKey(novelTitle: string): string {
  return novelTitle.toLowerCase().replace(/\s+/g, '-');
}

function markTranslated(novelTitle: string): void {
  const key = storageKey();
  chrome.storage.local.get(['translatedChapters'], (data) => {
    const chapters: Record<string, string[]> = data.translatedChapters || {};
    const novelKey = novelStorageKey(novelTitle);
    const list = chapters[novelKey] || [];
    if (!list.includes(key)) {
      list.push(key);
      if (list.length > 100) list.shift();
      chapters[novelKey] = list;
      chrome.storage.local.set({ translatedChapters: chapters });
    }
  });
}

function clearTranslatedMark(novelTitle: string): void {
  const key = storageKey();
  chrome.storage.local.get(['translatedChapters'], (data) => {
    const chapters: Record<string, string[]> = data.translatedChapters || {};
    const novelKey = novelStorageKey(novelTitle);
    const list = chapters[novelKey] || [];
    const idx = list.indexOf(key);
    if (idx !== -1) {
      list.splice(idx, 1);
      chapters[novelKey] = list;
      chrome.storage.local.set({ translatedChapters: chapters });
    }
  });
}

function isChapterTranslated(): Promise<boolean> {
  return new Promise((resolve) => {
    const key = storageKey();
    chrome.storage.local.get(['translatedChapters'], (data) => {
      const chapters: Record<string, string[]> = data.translatedChapters || {};
      resolve(Object.values(chapters).some((list) => list.includes(key)));
    });
  });
}

// ─── Auto-translate check ─────────────────────────────────────

async function checkAutoTranslate(): Promise<void> {
  const info = getPageInfo();
  if (info.paragraphs.length < 3) return;

  chrome.runtime.sendMessage({
    type: 'PAGE_LOADED',
    payload: {
      novelTitle: info.novelTitle,
      chapterTitle: info.chapterTitle,
      chapterUrl: info.chapterUrl,
    },
  });

  const data = await chrome.storage.local.get(['autoTranslate', 'currentNovel']);
  if (!data.autoTranslate) return;

  const already = await isChapterTranslated();
  if (already) return;

  await translateInBatches(info);
}

// ─── Batch translation ────────────────────────────────────────

async function translateInBatches(info: ReturnType<typeof getPageInfo>): Promise<void> {
  const total = info.paragraphs.length;
  setOriginalParagraphs(info.paragraphs);
  resetTranslationState();
  createToolbar();

  const autoData = await chrome.storage.local.get(['autoTranslate']);
  showToolbar(
    {
      onToggle: handleToggle,
      onUndo: handleUndo,
      onRetry: () => translateInBatches(getPageInfo()),
      onAutoChange: (checked) => chrome.storage.local.set({ autoTranslate: checked }),
    },
    !!autoData.autoTranslate,
  );

  updateProgress(0, total);

  let i = 0;
  let batchIndex = 0;

  while (i < total) {
    const size = getBatchSize(batchIndex);
    const batch = info.paragraphs.slice(i, i + size);

    updateProgress(i, total);

    let response;
    try {
      response = await chrome.runtime.sendMessage({
        type: 'REQUEST_TRANSLATE',
        payload: {
          novelTitle: info.novelTitle,
          chapterTitle: info.chapterTitle,
          paragraphs: batch,
          chapterUrl: info.chapterUrl,
        },
      });
    } catch {
      setError('Connection lost to server', () => translateInBatches(getPageInfo()));
      return;
    }

    if (!response || response.error) {
      setError(response?.error || 'Translation failed', () => translateInBatches(getPageInfo()));
      return;
    }

    appendToTranslationCache(response.translatedParagraphs || []);
    applyBatch(response.translatedParagraphs || [], i === 0);
    i += size;
    batchIndex++;
  }

  setTranslated();
  markTranslated(info.novelTitle);
  evictOldEntries();
}

function handleToggle(): void {
  doToggle();
  if (isShowingOriginal()) {
    setShowingOriginal();
  } else {
    setTranslated();
  }
}

function handleUndo(): void {
  doUndo();
  hideToolbar();
  clearTranslatedMark(getPageInfo().novelTitle);
  resetTranslationState();
}

// ─── Message handler ──────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'GET_PAGE_INFO') {
    sendResponse(getPageInfo());
    return true;
  }

  if (message.type === 'START_TRANSLATE') {
    translateInBatches(getPageInfo());
    sendResponse({ ok: true });
    return true;
  }

  if (message.type === 'APPLY_TRANSLATION') {
    const info = getPageInfo();
    setOriginalParagraphs(info.paragraphs);
    appendToTranslationCache(message.paragraphs);
    applyBatch(message.paragraphs, true);
    setTranslated();
    sendResponse({ success: true });
    return true;
  }

  if (message.type === 'UNDO_TRANSLATION') {
    handleUndo();
    sendResponse({ success: true });
    return true;
  }
});

// ─── Init ─────────────────────────────────────────────────────

if (document.readyState === 'complete' || document.readyState === 'interactive') {
  checkAutoTranslate();
} else {
  document.addEventListener('DOMContentLoaded', checkAutoTranslate);
}
