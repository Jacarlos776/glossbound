import type {
  GlossaryEntry,
  Novel,
  PageInfo,
  ProviderConfig,
  StreamTranslateChunk,
  StreamTranslateDone,
  StreamTranslateError,
} from '../types';

export type BgMessage =
  | { type: 'PAGE_LOADED'; payload: PageInfo }
  | {
      type: 'REQUEST_TRANSLATE';
      payload: {
        novelTitle: string;
        chapterTitle: string;
        paragraphs: string[];
        chapterUrl: string;
      };
    }
  | { type: 'TRANSLATE_PAGE' }
  | { type: 'GET_NOVELS' }
  | { type: 'CREATE_NOVEL'; title: string }
  | { type: 'RENAME_NOVEL'; novelId: string; title: string }
  | { type: 'DELETE_NOVEL'; novelId: string }
  | { type: 'SET_NOVEL'; novelId: string }
  | { type: 'GET_GLOSSARY'; novelId: string; filters?: GlossaryFilters }
  | {
      type: 'UPDATE_TERM';
      novelId: string;
      termId: string;
      updates: TermUpdates;
    }
  | { type: 'DELETE_TERM'; novelId: string; termId: string }
  | { type: 'APPROVE_ALL'; novelId: string }
  | { type: 'GET_STATE' }
  | { type: 'TOGGLE_AUTO_TRANSLATE' }
  | { type: 'SET_MODEL'; model: string | null }
  | { type: 'GET_MODEL' }
  | { type: 'GET_PROVIDER_SETTINGS' }
  | {
      type: 'SET_PROVIDER_CONFIG';
      providerId: string;
      config: Partial<ProviderConfig>;
    }
  | { type: 'SET_ACTIVE_PROVIDER'; providerId: string }
  | { type: 'CHECK_LOCAL_LLM_STATUS' };

export type ContentMessage =
  | { type: 'GET_PAGE_INFO' }
  | { type: 'START_TRANSLATE' }
  | { type: 'APPLY_TRANSLATION'; paragraphs: string[] }
  | { type: 'UNDO_TRANSLATION' };

export type PortMessage =
  ContentMessage | StreamTranslateChunk | StreamTranslateDone | StreamTranslateError;

export interface GlossaryFilters {
  search?: string;
  status?: string;
  category?: string;
}

export interface TermUpdates {
  name?: string;
  description?: string;
  alternatives?: string[];
  category?: string;
  status?: string;
}

export interface BgResponse {
  ok?: boolean;
  error?: string;
  success?: boolean;
  novels?: Novel[];
  novel?: Novel;
  autoTranslate?: boolean;
  approved?: number;
  entries?: GlossaryEntry[];
  total?: number;
  entry?: GlossaryEntry;
  deleted?: boolean;
  model?: string | null;
  translatedParagraphs?: string[];
  newTerms?: GlossaryEntry[];
  currentNovel?: string | null;
  pageInfo?: PageInfo | null;
  state?: { currentNovel: string | null; autoTranslate: boolean };
  providerSettings?: Record<string, unknown>;
  localLLM?: boolean;
  activeProvider?: string;
}

export async function sendToBackground<T = BgResponse>(msg: BgMessage): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}
