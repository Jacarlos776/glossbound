import { findChapterContainer, getPageInfo } from '../lib/extract';
import type { PageMessage, PageResponse } from '../lib/messages';
import {
  clearBanner,
  getMode,
  markInterrupted,
  renderChapter,
  setMode,
  showBanner,
} from '../lib/render';

declare global {
  interface Window {
    __glossaryTranslatorLoaded?: boolean;
  }
}

// NOTE: defineContentScript is a WXT auto-import (never import from 'wxt').
// Runs automatically on known sites; on any other page the service worker
// injects this same file on demand after a popup click (activeTab).
export default defineContentScript({
  matches: [
    '*://*.69shu.com/*',
    '*://*.69shuba.com/*',
    '*://*.69shuba.tw/*',
    '*://*.wuxiaworld.com/*',
    '*://*.novelupdates.com/*',
  ],
  runAt: 'document_end',
  main() {
    // Injection on demand can land on a page that already has the listener.
    if (window.__glossaryTranslatorLoaded) return;
    window.__glossaryTranslatorLoaded = true;

    chrome.runtime.onMessage.addListener((raw, _sender, sendResponse) => {
      const message = raw as PageMessage;
      let res: PageResponse;
      try {
        switch (message.type) {
          case 'PAGE_PING':
            res = { ok: true };
            break;
          case 'PAGE_INFO':
            res = { ok: true, page: getPageInfo() };
            break;
          case 'PAGE_STATUS':
            if (message.text) showBanner(document, message.text, message.error === true);
            else clearBanner(document);
            if (message.error) markInterrupted(document);
            res = { ok: true };
            break;
          case 'PAGE_RENDER': {
            const container = findChapterContainer();
            if (!container) throw new Error('Chapter container not found on this page.');
            renderChapter(document, container, message);
            res = { ok: true };
            break;
          }
          case 'PAGE_SET_MODE':
            setMode(document, message.mode);
            res = { ok: true };
            break;
          case 'PAGE_GET_MODE':
            res = { ok: true, mode: getMode(document) };
            break;
          default:
            return false;
        }
      } catch (err) {
        res = { ok: false, error: (err as Error).message };
      }
      sendResponse(res);
      return false;
    });
  },
});
