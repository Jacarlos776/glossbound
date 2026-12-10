import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { TERM_CATEGORIES, type Term, type TermCategory } from '@glossbound/core';

import { glossary, type RunSummary } from '../../lib/db';
import { saveDraft, type TermDraft } from '../../lib/glossary-edit';
import type { NovelChoice } from '../../lib/messages';

import { OPEN_IN_TAB } from './icons';

const PAGE = 50;
const LABEL: Record<TermCategory, string> = {
  person: 'Person',
  place: 'Place',
  organization: 'Organization',
  title: 'Title',
  setting: 'Setting',
};

/**
 * The novel's glossary: search, filter, and edit. Rows open an inline
 * editor; "Select" turns on bulk delete. Used in the popup and, with
 * `layout="page"`, in the full-tab glossary page (which adds import/export).
 */
export default function GlossaryView(props: {
  novel: NovelChoice;
  lastRun: RunSummary | null;
  layout?: 'popup' | 'page';
  onBack?: () => void;
  onOpenTab?: () => void;
  /** Extra controls under the header (the page's import/export bar). */
  toolbar?: ReactNode;
  /** Bump to reload the terms (after an import). */
  reloadKey?: number;
}) {
  const { novel } = props;
  const page = props.layout === 'page';
  const [terms, setTerms] = useState<Term[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<TermCategory | ''>('');
  const [shown, setShown] = useState(PAGE);
  /** Term id being edited, 'new' for the add form, or null. */
  const [editing, setEditing] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmBulk, setConfirmBulk] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    glossary
      .listTerms(novel.id)
      .then((t) => setTerms(t.reverse())) // newest first, so this chapter's NEW terms lead
      .catch((err: Error) => setError(err.message));
  }, [novel.id]);

  useEffect(load, [load, props.reloadKey]);

  const fresh = useMemo(() => new Set(props.lastRun?.addedIds ?? []), [props.lastRun]);
  const filtered = useMemo(() => {
    const q = search.trim();
    const lq = q.toLowerCase();
    return (terms ?? []).filter(
      (t) =>
        (!category || t.category === category) &&
        (!q || t.zh.includes(q) || t.en.toLowerCase().includes(lq)),
    );
  }, [terms, search, category]);

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
    setConfirmBulk(false);
  };

  const deleteSelected = async () => {
    const n = await glossary.deleteTerms(novel.id, [...selected]);
    setNotice(`Deleted ${n} term${n === 1 ? '' : 's'}. They won't be added back automatically.`);
    stopSelecting();
    load();
  };

  const toggle = (id: string) => {
    setConfirmBulk(false); // the count changed: ask again
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div>
      <div className="top">
        <h1>
          {props.onBack ? (
            <button className="back" onClick={props.onBack} aria-label="Back">
              <span className="muted" style={{ fontWeight: 400 }}>
                &lsaquo;&nbsp;
              </span>
              Glossary
            </button>
          ) : (
            'Glossary'
          )}{' '}
          <span className="muted" style={{ fontWeight: 400 }}>
            &middot; <span className="zh">{novel.title}</span>
          </span>
        </h1>
        <span className="top-right">
          <span className="muted" style={{ fontSize: 12 }}>
            {terms?.length ?? '–'} terms
          </span>
          {props.onOpenTab && (
            <button
              className="icon-btn"
              title="Open in a tab (import and export)"
              aria-label="Open the glossary in a tab"
              onClick={props.onOpenTab}
            >
              {OPEN_IN_TAB}
            </button>
          )}
        </span>
      </div>

      {props.toolbar}

      <label className="search">
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setShown(PAGE);
          }}
          placeholder="Search Chinese or English"
          aria-label="Search Chinese or English"
        />
      </label>

      <div className="chips">
        {(['', ...TERM_CATEGORIES] as const).map((c) => (
          <button
            key={c || 'all'}
            className={`chip${category === c ? ' on' : ''}`}
            onClick={() => {
              setCategory(c);
              setShown(PAGE);
            }}
          >
            {c ? LABEL[c] : 'All'}
          </button>
        ))}
      </div>

      <div className="actions">
        {selecting ? (
          <>
            <button className="link" onClick={stopSelecting}>
              Cancel
            </button>
            <button
              className="link danger"
              disabled={selected.size === 0}
              onClick={() => (confirmBulk ? void deleteSelected() : setConfirmBulk(true))}
            >
              {confirmBulk
                ? `Confirm: delete ${selected.size}`
                : `Delete ${selected.size || ''} selected`}
            </button>
          </>
        ) : (
          <>
            <button
              className="link"
              onClick={() => {
                setEditing('new');
                setNotice(null);
              }}
            >
              + Add term
            </button>
            {(terms?.length ?? 0) > 0 && (
              <button
                className="link"
                onClick={() => {
                  setSelecting(true);
                  setEditing(null);
                  setNotice(null);
                }}
              >
                Select
              </button>
            )}
          </>
        )}
      </div>

      {notice && <div className="notice">{notice}</div>}

      {editing === 'new' && (
        <TermForm
          novelId={novel.id}
          draft={{ zh: '', en: '', category: 'person' }}
          onDone={(msg) => {
            setEditing(null);
            if (msg) setNotice(msg);
            load();
          }}
          onCancel={() => setEditing(null)}
        />
      )}

      {error && <div className="empty">{error}</div>}
      {!error && terms === null && <div className="empty">Loading…</div>}
      {terms !== null && terms.length === 0 && editing !== 'new' && (
        <div className="empty">
          No terms yet. Translate a chapter and the glossary fills itself, or add one above.
        </div>
      )}
      {terms !== null && terms.length > 0 && filtered.length === 0 && (
        <div className="empty">No matching terms.</div>
      )}

      {filtered.length > 0 && (
        <>
          <div className={`t head${selecting ? ' selecting' : ''}`}>
            {selecting && <span />}
            <span>Chinese</span>
            <span>English</span>
            <span style={{ textAlign: 'right' }}>Type</span>
          </div>
          {filtered.slice(0, shown).map((t) =>
            editing === t.id ? (
              <TermForm
                key={t.id}
                novelId={novel.id}
                draft={{ id: t.id, zh: t.zh, en: t.en, category: t.category }}
                onDone={(msg) => {
                  setEditing(null);
                  if (msg) setNotice(msg);
                  load();
                }}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <button
                key={t.id}
                className={`t row-btn${selecting ? ' selecting' : ''}${selected.has(t.id) ? ' picked' : ''}`}
                onClick={() => {
                  if (selecting) toggle(t.id);
                  else {
                    setEditing(t.id);
                    setNotice(null);
                  }
                }}
                aria-pressed={selecting ? selected.has(t.id) : undefined}
                title={selecting ? 'Select' : 'Edit'}
              >
                {selecting && (
                  <input type="checkbox" readOnly checked={selected.has(t.id)} tabIndex={-1} />
                )}
                <span className="zh">{t.zh}</span>
                <span>
                  {t.en}
                  {fresh.has(t.id) && <span className="new">NEW</span>}
                  {t.updatedAt && <span className="edited">edited</span>}
                </span>
                <span className="cat">{t.category}</span>
              </button>
            ),
          )}
          {filtered.length > shown && (
            <button className="more" onClick={() => setShown((n) => n + PAGE)}>
              {filtered.length - shown} more
            </button>
          )}
        </>
      )}
      {page && <div className="gap" />}
    </div>
  );
}

/** Inline editor for one term. Delete asks once more before it acts. */
function TermForm(props: {
  novelId: string;
  draft: TermDraft;
  onDone: (notice?: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<TermDraft>(props.draft);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = async () => {
    setBusy(true);
    const r = await saveDraft(glossary, props.novelId, draft);
    setBusy(false);
    if (r.ok) props.onDone(props.draft.id ? undefined : `Added ${r.term.zh}.`);
    else setError(r.error);
  };

  const remove = async () => {
    if (!props.draft.id) return;
    setBusy(true);
    await glossary.deleteTerms(props.novelId, [props.draft.id]);
    props.onDone(`Deleted ${props.draft.zh}. It won't be added back automatically.`);
  };

  return (
    <form
      className="term-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="term-fields">
        <input
          className="field zh"
          value={draft.zh}
          onChange={(e) => setDraft({ ...draft, zh: e.target.value })}
          placeholder="Chinese"
          aria-label="Chinese"
          autoFocus={!props.draft.id}
        />
        <input
          className="field"
          value={draft.en}
          onChange={(e) => setDraft({ ...draft, en: e.target.value })}
          placeholder="English"
          aria-label="English"
          autoFocus={!!props.draft.id}
        />
        <select
          className="field"
          value={draft.category}
          onChange={(e) => setDraft({ ...draft, category: e.target.value as TermCategory })}
          aria-label="Category"
        >
          {TERM_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {LABEL[c]}
            </option>
          ))}
        </select>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="term-buttons">
        {props.draft.id &&
          (confirmDelete ? (
            <button
              type="button"
              className="link danger"
              disabled={busy}
              onClick={() => void remove()}
            >
              Confirm delete
            </button>
          ) : (
            <button type="button" className="link danger" onClick={() => setConfirmDelete(true)}>
              Delete
            </button>
          ))}
        <span style={{ flex: 1 }} />
        <button type="button" className="link muted-link" onClick={props.onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn primary small" disabled={busy}>
          {props.draft.id ? 'Save' : 'Add'}
        </button>
      </div>
    </form>
  );
}
