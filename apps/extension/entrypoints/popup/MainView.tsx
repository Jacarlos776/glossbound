import { useState } from 'react';

import type { StateResponse, TabState, TranslateResponse } from '../../lib/messages';
import { miningNote } from '../../lib/summary';

import type { View } from './App';
import { RUN_TIMEOUT_MS, withTimeout } from './async';

const GEAR = (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </svg>
);

const fmt = (n: number | null) => (n === null ? '–' : n.toLocaleString('en-US'));

export default function MainView(props: {
  tabId: number | null;
  state: TabState | null;
  error: string | null;
  onState: (s: TabState) => void;
  onRefresh: () => void;
  onOpen: (v: View) => void;
}) {
  const { tabId, state, onState, onOpen } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shownError = error ?? props.error;

  const translate = async () => {
    if (tabId === null) return;
    setBusy(true);
    setError(null);
    if (state?.status === 'ready') onState({ ...state, running: true });
    try {
      const res = (await withTimeout(
        chrome.runtime.sendMessage({ type: 'TRANSLATE_TAB', tabId }),
        'Translation',
        RUN_TIMEOUT_MS,
      )) as TranslateResponse;
      if (!res.ok) throw new Error(res.error);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
    props.onRefresh();
  };

  const changeNovel = async () => {
    if (tabId === null) return;
    setError(null);
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'UNBIND_NOVEL',
        tabId,
      })) as StateResponse;
      if (!res.ok) throw new Error(res.error);
      onState(res.state);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const toggleMode = async () => {
    if (tabId === null || state?.status !== 'ready') return;
    const mode = state.mode === 'original' ? 'translated' : 'original';
    await chrome.runtime.sendMessage({ type: 'SET_MODE', tabId, mode });
    onState({ ...state, mode });
  };

  return (
    <div>
      <div className="top">
        <h1>Glossbound</h1>
        <button
          className="icon-btn"
          title="Settings"
          aria-label="Settings"
          onClick={() => onOpen('settings')}
        >
          {GEAR}
        </button>
      </div>

      {!state && !shownError && <div className="sec muted">Reading the page…</div>}

      {state?.status === 'unsupported' && (
        <div className="sec">
          <div className="label">This page</div>
          <div className="muted">{state.reason}</div>
          <div className="note">Open a webnovel chapter and click the extension again.</div>
        </div>
      )}

      {state?.status === 'ready' && !state.novel && tabId !== null && (
        <NovelPicker tabId={tabId} state={state} onState={onState} />
      )}

      {state?.status === 'ready' && state.novel && (
        <>
          <div className="sec">
            <div className="label">This page</div>
            <div style={{ fontSize: 14, fontWeight: 600 }}>
              <span className="zh">{state.novel.title}</span>{' '}
              {state.novel.titleEn && (
                <span className="muted" style={{ fontWeight: 400 }}>
                  {state.novel.titleEn}
                </span>
              )}
            </div>
            <div className="muted" style={{ marginTop: 3 }}>
              {state.page.chapterNumber !== null
                ? `Chapter ${state.page.chapterNumber}`
                : state.page.chapterTitle || 'Chapter'}{' '}
              &middot; {state.page.paragraphCount} paragraphs
            </div>
            {state.bound && (
              <div className="note">
                Wrong novel?{' '}
                <button
                  className="link"
                  disabled={busy || state.running}
                  onClick={() => void changeNovel()}
                >
                  Change
                </button>
              </div>
            )}
          </div>

          <div className="sec tight">
            <button
              className="btn primary"
              disabled={busy || state.running || !state.hasKey}
              onClick={() => void translate()}
            >
              {busy || state.running ? 'Translating…' : 'Translate chapter'}
            </button>
            <div className="gap" />
            <button className="btn ghost" disabled={!state.mode} onClick={() => void toggleMode()}>
              {state.mode === 'original' ? 'Show translation' : 'Show original'}
            </button>
            {!state.hasKey && (
              <div className="note">
                Add your Gemini API key in{' '}
                <button className="link" onClick={() => onOpen('settings')}>
                  Settings
                </button>{' '}
                to translate.
              </div>
            )}
            {shownError && <div className="error">{shownError}</div>}
          </div>

          {state.lastRun && (
            <>
              <div className="hr" />
              <div className="sec">
                <div className="label">Last run</div>
                <div className="row">
                  <span>Glossary terms used</span>
                  <span className="strong">{state.lastRun.termsUsed}</span>
                </div>
                <div className="row">
                  <span>New terms added</span>
                  <span className="strong">{state.lastRun.addedIds.length}</span>
                </div>
                {miningNote(state.lastRun.mining) && (
                  <div className="note" style={{ marginTop: 0, marginBottom: 6 }}>
                    {miningNote(state.lastRun.mining)}
                  </div>
                )}
                <div className="row">
                  <span>Tokens</span>
                  <span className="muted">{fmt(state.lastRun.tokens)}</span>
                </div>
              </div>
            </>
          )}

          <div className="hr" />
          <div className="sec row" style={{ alignItems: 'center' }}>
            <span>
              <span className="strong">{state.novel.termCount}</span>{' '}
              <span className="muted">terms in glossary</span>
            </span>
            <button className="link" onClick={() => onOpen('glossary')}>
              View glossary &rsaquo;
            </button>
          </div>
        </>
      )}

      {shownError && state?.status !== 'ready' && (
        <div className="sec tight">
          <div className="error">{shownError}</div>
        </div>
      )}
    </div>
  );
}

/** Unknown site: say which novel this book is, once (D76). */
function NovelPicker(props: {
  tabId: number;
  state: Extract<TabState, { status: 'ready' }>;
  onState: (s: TabState) => void;
}) {
  const { tabId, state } = props;
  const [title, setTitle] = useState(state.page.novelTitle);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const bind = async (payload: { novelId?: string; newTitle?: string }) => {
    setBusy(true);
    setError(null);
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'BIND_NOVEL',
        tabId,
        ...payload,
      })) as StateResponse;
      if (!res.ok) throw new Error(res.error);
      props.onState(res.state);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  return (
    <div className="sec">
      <div className="label">Which novel is this?</div>
      <div className="muted" style={{ marginBottom: 10 }}>
        This site isn't one the extension knows. Pick the novel once and its glossary is used for
        every chapter here.
      </div>
      {state.novels.map((n) => (
        <button
          key={n.id}
          className="choice"
          disabled={busy}
          onClick={() => void bind({ novelId: n.id })}
        >
          <span className="zh">{n.title}</span>{' '}
          {n.titleEn && <span className="muted">{n.titleEn}</span>}
        </button>
      ))}
      <div className="label" style={{ marginTop: state.novels.length ? 14 : 0 }}>
        New novel
      </div>
      <input
        className="field zh"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Novel title"
      />
      <div className="gap" />
      <button
        className="btn primary"
        disabled={busy || !title.trim()}
        onClick={() => void bind({ newTitle: title })}
      >
        Start a glossary for this novel
      </button>
      {error && <div className="error">{error}</div>}
    </div>
  );
}
