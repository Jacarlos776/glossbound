import { useEffect, useRef, useState } from 'react';
import { exportGlossary, glossaryFileName, type MergeMode, type Novel } from '@glossbound/core';

import { glossary, latestSummary, type RunSummary } from '../../lib/db';
import { importGlossary } from '../../lib/glossary-edit';
import GlossaryView from '../popup/GlossaryView';

/** The page's novel comes from ?novel=<id>; without one, the reader picks a novel. */
function novelIdFromUrl(): string | null {
  return new URLSearchParams(location.search).get('novel');
}

/**
 * Full-tab glossary. Same editor as the popup, plus import and export:
 * a file dialog would close the popup, so file work happens here.
 */
export default function GlossaryPage() {
  const [novelId, setNovelId] = useState<string | null>(novelIdFromUrl());
  const [novel, setNovel] = useState<Novel | null>(null);
  const [novels, setNovels] = useState<Novel[] | null>(null);
  const [lastRun, setLastRun] = useState<RunSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNovel(null);
    setError(null);
    if (!novelId) {
      void glossary.listNovels().then(setNovels);
      return;
    }
    glossary
      .requireNovel(novelId)
      .then(async (n) => {
        setNovel(n);
        document.title = `${n.titleEn || n.title} · Glossary · Glossbound`;
        setLastRun(await latestSummary(n.id));
      })
      .catch(() => setError('This novel was not found. It may have been deleted.'));
  }, [novelId]);

  const open = (id: string) => {
    history.replaceState(null, '', `?novel=${encodeURIComponent(id)}`);
    setNovelId(id);
  };

  if (error) return <div className="empty">{error}</div>;

  if (!novelId) {
    return (
      <div>
        <div className="top">
          <h1>Glossaries</h1>
        </div>
        {novels === null && <div className="empty">Loading…</div>}
        {novels?.length === 0 && (
          <div className="empty">No novels yet. Translate a chapter to start one.</div>
        )}
        <div className="sec">
          {novels?.map((n) => (
            <button key={n.id} className="choice" onClick={() => open(n.id)}>
              <span className="zh">{n.title}</span>{' '}
              {n.titleEn && <span className="muted">{n.titleEn}</span>}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (!novel) return <div className="empty">Loading…</div>;
  return <PageWithFiles novel={novel} lastRun={lastRun} />;
}

function PageWithFiles(props: { novel: Novel; lastRun: RunSummary | null }) {
  const { novel } = props;
  const [mode, setMode] = useState<MergeMode>('keep-mine');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const doExport = async () => {
    const file = await exportGlossary(glossary, novel.id);
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = glossaryFileName(file);
    a.click();
    URL.revokeObjectURL(url);
    setStatus({ ok: true, text: `Exported ${file.terms.length} terms.` });
  };

  const doImport = async (f: File) => {
    const r = await importGlossary(glossary, novel.id, await f.text(), mode);
    setStatus({ ok: r.ok, text: r.message });
    if (r.ok) setReloadKey((k) => k + 1);
  };

  const toolbar = (
    <div className="files">
      <button className="btn ghost small" onClick={() => void doExport()}>
        Export
      </button>
      <button className="btn ghost small" onClick={() => fileInput.current?.click()}>
        Import…
      </button>
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void doImport(f);
        }}
      />
      <label className="muted">
        When a term exists:{' '}
        <select
          className="field inline"
          value={mode}
          onChange={(e) => setMode(e.target.value as MergeMode)}
        >
          <option value="keep-mine">keep mine</option>
          <option value="use-file">use the file&apos;s</option>
        </select>
      </label>
      {status && <div className={status.ok ? 'notice wide' : 'error wide'}>{status.text}</div>}
    </div>
  );

  return (
    <GlossaryView
      novel={{
        id: novel.id,
        title: novel.title,
        ...(novel.titleEn ? { titleEn: novel.titleEn } : {}),
      }}
      lastRun={props.lastRun}
      layout="page"
      toolbar={toolbar}
      reloadKey={reloadKey}
    />
  );
}
