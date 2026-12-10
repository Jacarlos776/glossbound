import { useCallback, useEffect, useState } from 'react';

import type { StateResponse, TabState } from '../../lib/messages';

import { withTimeout } from './async';
import DebugView from './DebugView';
import GlossaryView from './GlossaryView';
import MainView from './MainView';
import SettingsView from './SettingsView';

export type View = 'main' | 'glossary' | 'settings' | 'debug';

/** Popup shell (design: figures/mockups/popup.html, glossary.html). */
export default function App() {
  const [view, setView] = useState<View>('main');
  const [tabId, setTabId] = useState<number | null>(null);
  const [state, setState] = useState<TabState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (id: number) => {
    try {
      const res = (await withTimeout(
        chrome.runtime.sendMessage({ type: 'GET_TAB_STATE', tabId: id }),
        'Reading the page',
        20_000,
      )) as StateResponse;
      if (!res.ok) throw new Error(res.error);
      setState(res.state);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id === undefined) {
        setError('No active tab.');
        return;
      }
      setTabId(tab.id);
      await refresh(tab.id);
    })();
  }, [refresh]);

  // Reopened while a run is going: poll until it finishes.
  useEffect(() => {
    if (tabId === null || state?.status !== 'ready' || !state.running) return;
    const t = setInterval(() => void refresh(tabId), 1500);
    return () => clearInterval(t);
  }, [tabId, state, refresh]);

  if (view === 'debug') return <DebugView onBack={() => setView('settings')} />;
  if (view === 'settings') {
    return (
      <SettingsView
        onOpenDebug={() => setView('debug')}
        onBack={() => {
          setView('main');
          if (tabId !== null) void refresh(tabId);
        }}
      />
    );
  }
  if (view === 'glossary' && state?.status === 'ready' && state.novel) {
    return (
      <GlossaryView
        novel={state.novel}
        lastRun={state.lastRun}
        onOpenTab={() => {
          const id = state.novel!.id;
          void chrome.tabs.create({
            url: chrome.runtime.getURL(`/glossary.html?novel=${encodeURIComponent(id)}`),
          });
        }}
        onBack={() => {
          setView('main');
          // Edits change the term count on the main view.
          if (tabId !== null) void refresh(tabId);
        }}
      />
    );
  }
  return (
    <MainView
      tabId={tabId}
      state={state}
      error={error}
      onState={setState}
      onRefresh={() => tabId !== null && void refresh(tabId)}
      onOpen={setView}
    />
  );
}
