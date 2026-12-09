import { useEffect, useMemo, useState } from 'react';
import { TERM_CATEGORIES, type Term, type TermCategory } from '@glossbound/core';

import { glossary, type RunSummary } from '../../lib/db';
import type { NovelChoice } from '../../lib/messages';

const PAGE = 50;
const LABEL: Record<TermCategory, string> = {
  person: 'Person',
  place: 'Place',
  organization: 'Organization',
  title: 'Title',
  setting: 'Setting',
};

/** Read-only glossary viewer (design: figures/mockups/glossary.html). No editing (D39, D74). */
export default function GlossaryView(props: {
  novel: NovelChoice & { termCount: number };
  lastRun: RunSummary | null;
  onBack: () => void;
}) {
  const { novel } = props;
  const [terms, setTerms] = useState<Term[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<TermCategory | ''>('');
  const [shown, setShown] = useState(PAGE);

  useEffect(() => {
    glossary
      .listTerms(novel.id)
      .then((t) => setTerms(t.reverse())) // newest first, so this chapter's NEW terms lead
      .catch((err: Error) => setError(err.message));
  }, [novel.id]);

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

  return (
    <div>
      <div className="top">
        <h1>
          <button className="back" onClick={props.onBack} aria-label="Back">
            <span className="muted" style={{ fontWeight: 400 }}>
              &lsaquo;&nbsp;
            </span>
            Glossary
          </button>{' '}
          <span className="muted" style={{ fontWeight: 400 }}>
            &middot; <span className="zh">{novel.title}</span>
          </span>
        </h1>
        <span className="muted" style={{ fontSize: 12 }}>
          {terms?.length ?? novel.termCount} terms
        </span>
      </div>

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

      {error && <div className="empty">{error}</div>}
      {!error && terms === null && <div className="empty">Loading…</div>}
      {terms !== null && terms.length === 0 && (
        <div className="empty">
          No terms yet. Translate a chapter and the glossary fills itself.
        </div>
      )}
      {terms !== null && terms.length > 0 && filtered.length === 0 && (
        <div className="empty">No matching terms.</div>
      )}

      {filtered.length > 0 && (
        <>
          <div className="t head">
            <span>Chinese</span>
            <span>English</span>
            <span style={{ textAlign: 'right' }}>Type</span>
          </div>
          {filtered.slice(0, shown).map((t) => (
            <div className="t" key={t.id}>
              <span className="zh">{t.zh}</span>
              <span>
                {t.en}
                {fresh.has(t.id) && <span className="new">NEW</span>}
              </span>
              <span className="cat">{t.category}</span>
            </div>
          ))}
          {filtered.length > shown && (
            <button className="more" onClick={() => setShown((n) => n + PAGE)}>
              {filtered.length - shown} more
            </button>
          )}
        </>
      )}
    </div>
  );
}
