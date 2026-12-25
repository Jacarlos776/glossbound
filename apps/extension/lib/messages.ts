import type { TermCategory } from '@glossbound/core';

import type { RunSummary } from './db';
import type { ReaderMode } from './render';

// ─── Content script ⇄ service worker ──────────────────────────

export interface PageInfo {
  url: string;
  novelTitle: string;
  chapterTitle: string;
  paragraphs: string[];
}

export interface RenderTerm {
  zh: string;
  en: string;
  category: TermCategory;
}

/** SW → content script (chrome.tabs.sendMessage). */
export type PageMessage =
  | { type: 'PAGE_PING' }
  | { type: 'PAGE_INFO' }
  | { type: 'PAGE_STATUS'; text: string | null; error?: boolean }
  | {
      type: 'PAGE_RENDER';
      title: string | null;
      paragraphs: string[];
      terms: RenderTerm[];
      /** More paragraphs are still on their way. */
      partial?: boolean;
    }
  | { type: 'PAGE_SET_MODE'; mode: ReaderMode }
  | { type: 'PAGE_GET_MODE' };

export type PageResponse =
  { ok: true; page?: PageInfo; mode?: ReaderMode | null } | { ok: false; error: string };

// ─── Popup → service worker ───────────────────────────────────

export interface NovelChoice {
  id: string;
  title: string;
  titleEn?: string;
}

export type TabState =
  /** setup: what Settings still needs before translating, or null when ready. */
  | { status: 'unsupported'; reason: string; setup: string | null }
  | {
      status: 'ready';
      setup: string | null;
      page: {
        novelTitle: string;
        chapterTitle: string;
        chapterNumber: number | null;
        paragraphCount: number;
      };
      /** null on an unknown site the user has not bound to a novel yet. */
      novel: (NovelChoice & { termCount: number }) | null;
      /** The novel came from the user's pick on an unknown site, so it can be changed. */
      bound: boolean;
      /** Novels to choose from when `novel` is null. */
      novels: NovelChoice[];
      /** This chapter's last run, else the novel's latest. */
      lastRun: RunSummary | null;
      mode: ReaderMode | null;
      running: boolean;
    };

export type PopupMessage =
  | { type: 'GET_TAB_STATE'; tabId: number }
  | { type: 'TRANSLATE_TAB'; tabId: number }
  | { type: 'SET_MODE'; tabId: number; mode: ReaderMode }
  /** Bind this tab's book to an existing novel, or create one by title. */
  | { type: 'BIND_NOVEL'; tabId: number; novelId?: string; newTitle?: string }
  /** Forget this tab's book binding so the user can pick a different novel. */
  | { type: 'UNBIND_NOVEL'; tabId: number };

export type StateResponse = { ok: true; state: TabState } | { ok: false; error: string };
export type TranslateResponse = { ok: true; summary: RunSummary } | { ok: false; error: string };
export type OkResponse = { ok: true } | { ok: false; error: string };
