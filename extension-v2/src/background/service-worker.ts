import type { BgMessage, BgResponse } from '../lib/messages';
import type { AppState, LocalSettings } from '../types';
import { translateLocally, canUseLocalLLM } from '../lib/translator';
import {
  listLocalNovels,
  createLocalNovel,
  getLocalNovel,
  renameLocalNovel,
  deleteLocalNovel,
} from '../lib/local-novels';
import {
  getGlossary,
  updateTerm,
  deleteTerm,
  approveAll,
  deleteNovelGlossary,
  loadEntryCounts,
} from '../lib/glossary-store';

async function getState(): Promise<AppState> {
  const data = await chrome.storage.local.get(['currentNovel', 'autoTranslate', 'pageInfo']);
  return {
    currentNovel: data.currentNovel || null,
    autoTranslate: data.autoTranslate || false,
    pageInfo: data.pageInfo || null,
  };
}

async function getProviderSettings(): Promise<LocalSettings> {
  const data = await chrome.storage.local.get(['providerSettings']);
  return (
    data.providerSettings || {
      providers: {},
      activeProvider: 'opencode-go',
    }
  );
}

async function saveProviderSettings(settings: LocalSettings): Promise<void> {
  await chrome.storage.local.set({ providerSettings: settings });
}

// ─── Message router ───────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message as BgMessage, sender)
    .then(sendResponse)
    .catch((err: Error) => {
      sendResponse({ error: err.message || String(err) });
    });
  return true;
});

async function handleMessage(
  message: BgMessage,
  _sender: chrome.runtime.MessageSender,
): Promise<BgResponse> {
  switch (message.type) {
    case 'PAGE_LOADED': {
      await chrome.storage.local.set({ pageInfo: message.payload });
      return { ok: true };
    }

    case 'REQUEST_TRANSLATE': {
      const { novelTitle, chapterTitle, paragraphs, chapterUrl } = message.payload;
      const novelId = await resolveNovelId(novelTitle);
      if (!novelId) {
        return { error: 'No novel selected. Create or select a novel first.' };
      }

      const hasKeys = await canUseLocalLLM();
      if (!hasKeys) {
        return { error: 'No API key configured. Add a key in Settings.' };
      }

      try {
        const result = await translateLocally({
          novelId,
          novelTitle,
          chapterTitle,
          paragraphs,
          chapterUrl,
        });
        return {
          translatedParagraphs: result.translatedParagraphs,
          newTerms: result.newTerms,
          model: result.model,
        };
      } catch (err) {
        return { error: (err as Error).message };
      }
    }

    case 'TRANSLATE_PAGE': {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) return { error: 'No active tab' };
      if (!tab.id) return { error: 'Tab has no id' };

      const info = await sendToTab<{ paragraphs: string[]; novelTitle: string }>(
        tab.id,
        { type: 'GET_PAGE_INFO' },
        5000,
      );
      if (!info) {
        return { error: 'Could not reach the page. Make sure you are on a chapter page.' };
      }
      if (!info.paragraphs || info.paragraphs.length === 0) {
        return { error: 'No content found on this page.' };
      }

      const novelId = await resolveNovelId(info.novelTitle);
      if (!novelId) {
        return { error: 'No novel selected and could not detect one. Create a novel first.' };
      }

      chrome.tabs.sendMessage(tab.id, { type: 'START_TRANSLATE' });
      return { success: true };
    }

    case 'GET_NOVELS': {
      const novels = await listLocalNovels();
      const counts = await loadEntryCounts();
      for (const novel of novels) {
        const c = counts[novel.id];
        if (c) {
          novel.termCount = c.total;
          novel.pendingTerms = c.pending;
        }
      }
      return { novels };
    }

    case 'CREATE_NOVEL': {
      const novel = await createLocalNovel(message.title);
      await chrome.storage.local.set({ currentNovel: novel.id });
      return { novel };
    }

    case 'SET_NOVEL': {
      await chrome.storage.local.set({ currentNovel: message.novelId });
      return { ok: true };
    }

    case 'RENAME_NOVEL': {
      const novel = await renameLocalNovel(message.novelId, message.title);
      if (!novel) {
        return { error: `Novel not found: ${message.novelId}` };
      }
      return { novel };
    }

    case 'DELETE_NOVEL': {
      await Promise.all([deleteLocalNovel(message.novelId), deleteNovelGlossary(message.novelId)]);
      const stored = await chrome.storage.local.get(['currentNovel']);
      if (stored.currentNovel === message.novelId) {
        await chrome.storage.local.set({ currentNovel: null });
      }
      return { deleted: true };
    }

    case 'GET_GLOSSARY': {
      try {
        const data = await getGlossary(message.novelId, message.filters);
        return { entries: data.entries, total: data.total };
      } catch (err) {
        return { error: (err as Error).message };
      }
    }

    case 'UPDATE_TERM': {
      try {
        const entry = await updateTerm(
          message.novelId,
          message.termId,
          message.updates as Record<string, unknown>,
        );
        if (!entry) {
          return { error: `Term not found: ${message.termId}` };
        }
        return { entry };
      } catch (err) {
        return { error: (err as Error).message };
      }
    }

    case 'DELETE_TERM': {
      try {
        const ok = await deleteTerm(message.novelId, message.termId);
        return { deleted: ok };
      } catch (err) {
        return { error: (err as Error).message };
      }
    }

    case 'APPROVE_ALL': {
      try {
        const count = await approveAll(message.novelId);
        return { approved: count };
      } catch (err) {
        return { error: (err as Error).message };
      }
    }

    case 'GET_STATE': {
      const state = await getState();
      if (state.currentNovel) {
        const local = await getLocalNovel(state.currentNovel);
        if (local) {
          const counts = await loadEntryCounts();
          const c = counts[state.currentNovel];
          if (c) {
            local.termCount = c.total;
            local.pendingTerms = c.pending;
          }
          (state as unknown as Record<string, unknown>).novel = local;
        }
      }
      return state as BgResponse;
    }

    case 'TOGGLE_AUTO_TRANSLATE': {
      const data = await chrome.storage.local.get(['autoTranslate']);
      const next = !data.autoTranslate;
      await chrome.storage.local.set({ autoTranslate: next });
      return { autoTranslate: next };
    }

    case 'SET_MODEL': {
      await chrome.storage.local.set({ preferredModel: message.model || null });
      return { ok: true };
    }

    case 'GET_MODEL': {
      const data = await chrome.storage.local.get(['preferredModel']);
      return { model: data.preferredModel || null };
    }

    case 'GET_PROVIDER_SETTINGS': {
      const settings = await getProviderSettings();
      return { providerSettings: settings as unknown as Record<string, unknown> };
    }

    case 'SET_PROVIDER_CONFIG': {
      const settings = await getProviderSettings();
      if (!settings.providers[message.providerId]) {
        settings.providers[message.providerId] = {
          type: 'openai-compat',
          apiKey: '',
          model: '',
          baseUrl: '',
        };
      }
      Object.assign(settings.providers[message.providerId], message.config);
      await saveProviderSettings(settings);
      return { ok: true };
    }

    case 'SET_ACTIVE_PROVIDER': {
      const settings = await getProviderSettings();
      settings.activeProvider = message.providerId;
      await saveProviderSettings(settings);
      return { ok: true };
    }

    case 'CHECK_LOCAL_LLM_STATUS': {
      const hasKeys = await canUseLocalLLM();
      const settings = await getProviderSettings();
      return {
        localLLM: hasKeys,
        activeProvider: settings.activeProvider,
      };
    }

    default:
      return { error: 'Unknown message type' };
  }
}

// ─── Helpers ────────────────────────────────────────────────────

async function resolveNovelId(novelTitle: string): Promise<string | null> {
  if (!novelTitle) return null;

  const state = await getState();
  if (state.currentNovel) return state.currentNovel;

  const novels = await listLocalNovels();
  const match = novels.find((n) => n.title.toLowerCase() === novelTitle.toLowerCase());
  if (match) {
    await chrome.storage.local.set({ currentNovel: match.id });
    return match.id;
  }

  return null;
}

async function sendToTab<T>(tabId: number, message: unknown, timeoutMs = 5000): Promise<T | null> {
  try {
    const result = await Promise.race([
      chrome.tabs.sendMessage(tabId, message),
      new Promise((_, reject) => setTimeout(() => reject(new Error('TIMEOUT')), timeoutMs)),
    ]);
    return result as T;
  } catch {
    return null;
  }
}
