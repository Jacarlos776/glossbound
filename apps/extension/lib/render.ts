/**
 * Non-destructive chapter render (design: figures/mockups/page.html). The
 * source container is never rewritten: it is marked and hidden by
 * stylesheet, the translation goes in a sibling container, and undo()
 * removes every trace. All page text is set with textContent / text nodes,
 * never innerHTML, so model output can never inject markup.
 */
import type { RenderTerm } from './messages';

export const MODE_ATTR = 'data-sp-mode';
export const SOURCE_ATTR = 'data-sp-source';
export const TRANS_ATTR = 'data-sp-trans';
/** On the translation while its paragraphs are still arriving. */
export const PARTIAL_ATTR = 'data-sp-partial';
export const STYLE_ID = 'sp-reader-style';
export const BANNER_ID = 'sp-reader-banner';
export const TOGGLE_ID = 'sp-reader-toggle';
export const APP_NAME = 'Glossbound';

export type ReaderMode = 'translated' | 'original';

const ACCENT = '#2b4c7e';
const CSS = `
html[data-sp-mode="translated"] [data-sp-source] { display: none !important; }
html[data-sp-mode="original"] [data-sp-trans] { display: none !important; }
[data-sp-trans] { box-sizing: border-box; margin-top: 24px; margin-bottom: 34px;
  font-family: Georgia, "Times New Roman", serif; font-size: 17px; line-height: 1.75; color: #222;
  text-align: left; }
/* Chinese sites often set word-break: break-all for CJK text, which splits English words
   mid-word. !important plus the :not(#id) chain (specificity 3,1,0) outranks site rules
   such as #content p { word-break: break-all !important }. */
[data-sp-trans]:not(#sp-x):not(#sp-x):not(#sp-x),
[data-sp-trans]:not(#sp-x):not(#sp-x):not(#sp-x) * { word-break: normal !important;
  overflow-wrap: break-word !important; letter-spacing: normal !important;
  white-space: normal !important; }
[data-sp-trans] .sp-title { font-family: Georgia, serif; font-weight: normal; font-size: 24px;
  line-height: 1.3; margin: 0 0 4px; color: #222; }
[data-sp-trans] .sp-byline { font-family: "Segoe UI", system-ui, sans-serif; font-size: 12px;
  color: #8a8a86; margin: 0 0 22px; }
[data-sp-trans] p { margin: 0 0 16px; text-indent: 0; }
[data-sp-trans] .sp-term { border-bottom: 1.5px dotted ${ACCENT}; position: relative; cursor: help; }
[data-sp-trans] .sp-term:hover::after { content: attr(data-sp-tip); position: absolute; left: 50%;
  bottom: calc(100% + 6px); transform: translateX(-50%); white-space: nowrap; z-index: 2147483646;
  background: #1f1f1f; color: #fff; font: 12px/1.4 "Segoe UI", system-ui, sans-serif;
  padding: 6px 9px; border-radius: 5px; pointer-events: none; }
#${TOGGLE_ID} { position: fixed; right: 28px; bottom: 26px; z-index: 2147483647; display: flex;
  background: #fff; border: 1px solid #d6d6d3; border-radius: 8px; overflow: hidden;
  box-shadow: 0 1px 3px rgba(0,0,0,.08); font: 12px "Segoe UI", system-ui, sans-serif; }
#${TOGGLE_ID} button { all: unset; padding: 7px 12px; cursor: pointer; color: #1f1f1f; }
#${TOGGLE_ID} button[aria-pressed="true"] { background: ${ACCENT}; color: #fff; font-weight: 600; }
#${BANNER_ID} { position: fixed; top: 12px; left: 50%; transform: translateX(-50%);
  z-index: 2147483647; background: #1f1f1f; color: #fff; font: 13px "Segoe UI", system-ui, sans-serif;
  padding: 8px 16px; border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,.3); }
#${BANNER_ID}[data-sp-error] { background: #7f1d1d; }
`;

export function ensureStyles(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  doc.head.appendChild(style);
}

export function getMode(doc: Document): ReaderMode | null {
  const v = doc.documentElement.getAttribute(MODE_ATTR);
  return v === 'translated' || v === 'original' ? v : null;
}

export function setMode(doc: Document, mode: ReaderMode): void {
  if (!doc.querySelector(`[${TRANS_ATTR}]`)) return; // nothing to switch to yet
  doc.documentElement.setAttribute(MODE_ATTR, mode);
  doc.querySelectorAll(`#${TOGGLE_ID} button`).forEach((b) => {
    b.setAttribute('aria-pressed', String(b.getAttribute('data-mode') === mode));
  });
}

export function showBanner(doc: Document, text: string, isError = false): void {
  ensureStyles(doc);
  let banner = doc.getElementById(BANNER_ID);
  if (!banner) {
    banner = doc.createElement('div');
    banner.id = BANNER_ID;
    doc.body.appendChild(banner);
  }
  banner.textContent = text;
  if (isError) banner.setAttribute('data-sp-error', '');
  else banner.removeAttribute('data-sp-error');
}

export function clearBanner(doc: Document): void {
  doc.getElementById(BANNER_ID)?.remove();
}

interface Span {
  start: number;
  end: number;
  term: RenderTerm;
}

const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

/**
 * Where the injected terms' English renderings occur in a translated
 * paragraph: case-insensitive, whole words only, longest first, no
 * overlaps. The model was told to use these exact renderings, so finding
 * the string is enough; a miss just means no underline.
 */
export function findTermSpans(text: string, terms: RenderTerm[]): Span[] {
  const lower = text.toLowerCase();
  const found: Span[] = [];
  for (const term of terms) {
    const needle = term.en.trim().toLowerCase();
    if (needle.length < 2) continue;
    for (let i = lower.indexOf(needle); i !== -1; i = lower.indexOf(needle, i + 1)) {
      const end = i + needle.length;
      if (isWordChar(text[i - 1]) || isWordChar(text[end])) continue;
      found.push({ start: i, end, term });
    }
  }
  found.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const out: Span[] = [];
  let cursor = 0;
  for (const s of found) {
    if (s.start < cursor) continue;
    out.push(s);
    cursor = s.end;
  }
  return out;
}

export function tipFor(term: RenderTerm): string {
  return `${term.zh} → ${term.en} · ${term.category}`;
}

function paragraphNode(doc: Document, text: string, terms: RenderTerm[]): HTMLParagraphElement {
  const p = doc.createElement('p');
  let cursor = 0;
  for (const s of findTermSpans(text, terms)) {
    if (s.start > cursor) p.appendChild(doc.createTextNode(text.slice(cursor, s.start)));
    const span = doc.createElement('span');
    span.className = 'sp-term';
    span.setAttribute('data-sp-tip', tipFor(s.term));
    span.textContent = text.slice(s.start, s.end);
    p.appendChild(span);
    cursor = s.end;
  }
  if (cursor < text.length) p.appendChild(doc.createTextNode(text.slice(cursor)));
  return p;
}

function ensureToggle(doc: Document): void {
  if (doc.getElementById(TOGGLE_ID)) return;
  const bar = doc.createElement('div');
  bar.id = TOGGLE_ID;
  for (const [mode, label] of [
    ['translated', 'English'],
    ['original', 'Original'],
  ] as const) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('data-mode', mode);
    b.addEventListener('click', () => setMode(doc, mode));
    bar.appendChild(b);
  }
  doc.body.appendChild(bar);
}

/**
 * Give the translation the same column as the source text: copy the
 * container's width limits and side margins/padding, so the English sits
 * where the Chinese was instead of in a fixed narrower column.
 */
function matchColumn(doc: Document, container: Element, holder: HTMLElement): void {
  const cs = doc.defaultView?.getComputedStyle(container);
  if (!cs) return;
  for (const prop of [
    'max-width',
    'margin-left',
    'margin-right',
    'padding-left',
    'padding-right',
  ] as const) {
    const v = cs.getPropertyValue(prop);
    if (v && v !== 'auto' && v !== 'none') holder.style.setProperty(prop, v);
  }
}

export interface RenderInput {
  title: string | null;
  paragraphs: string[];
  /** Terms injected into this chapter's prompts. */
  terms: RenderTerm[];
  /** More paragraphs are still on their way. */
  partial?: boolean;
}

function setByline(holder: Element, text: string): void {
  const byline = holder.querySelector('.sp-byline');
  if (byline) byline.textContent = text;
}

function bylineFor(input: RenderInput): string {
  if (input.partial) return `${APP_NAME} is translating this chapter…`;
  const n = input.terms.length;
  return `Translated by ${APP_NAME} · ${n} glossary ${n === 1 ? 'term' : 'terms'} applied`;
}

/**
 * Bring a partly shown translation up to date in place, so the page does not
 * jump under the reader and Original/English stays as they set it. Paragraphs
 * past the end of the list stay until the final render, because a retried
 * request starts again from the top.
 */
function updateChapter(doc: Document, holder: Element, input: RenderInput): void {
  const title = holder.querySelector('.sp-title');
  if (title && input.title) title.textContent = input.title;
  const shown = [...holder.querySelectorAll('p')];
  input.paragraphs.forEach((text, i) => {
    const old = shown[i];
    if (old && input.partial && old.textContent === text) return;
    const node = paragraphNode(doc, text, input.terms);
    if (!old) holder.appendChild(node);
    else if (!old.isEqualNode(node)) old.replaceWith(node);
  });
  setByline(holder, bylineFor(input));
  if (input.partial) return;
  shown.slice(input.paragraphs.length).forEach((p) => p.remove());
  holder.removeAttribute(PARTIAL_ATTR);
  clearBanner(doc);
}

/** The translation failed partway: say so above the paragraphs that did arrive. */
export function markInterrupted(doc: Document): void {
  const holder = doc.querySelector(`[${PARTIAL_ATTR}]`);
  if (holder) setByline(holder, 'Translation stopped early. Translate again to finish it.');
}

/**
 * Insert the translation as a sibling of the source container. Idempotent.
 * With `partial`, call it again as more paragraphs arrive, then once without.
 */
export function renderChapter(doc: Document, container: Element, input: RenderInput): void {
  const live = container.nextElementSibling;
  if (live?.hasAttribute(PARTIAL_ATTR)) return updateChapter(doc, live, input);
  clearRender(doc);
  // Show the source while measuring it (a re-render starts in translated mode).
  doc.documentElement.removeAttribute(MODE_ATTR);
  ensureStyles(doc);
  clearBanner(doc);
  container.setAttribute(SOURCE_ATTR, '');
  const holder = doc.createElement('div');
  holder.setAttribute(TRANS_ATTR, '');
  if (input.partial) holder.setAttribute(PARTIAL_ATTR, '');
  holder.setAttribute('lang', 'en');
  if (input.title) {
    const h = doc.createElement('h2');
    h.className = 'sp-title';
    h.textContent = input.title;
    holder.appendChild(h);
  }
  const byline = doc.createElement('div');
  byline.className = 'sp-byline';
  byline.textContent = bylineFor(input);
  holder.appendChild(byline);
  for (const text of input.paragraphs) holder.appendChild(paragraphNode(doc, text, input.terms));
  matchColumn(doc, container, holder);
  container.after(holder);
  ensureToggle(doc);
  setMode(doc, 'translated');
}

/** Translation nodes and source markers only (keeps styles and mode). */
function clearRender(doc: Document): void {
  doc.querySelectorAll(`[${TRANS_ATTR}]`).forEach((el) => el.remove());
  doc.querySelectorAll(`[${SOURCE_ATTR}]`).forEach((el) => el.removeAttribute(SOURCE_ATTR));
}

/** Remove every render trace: translation, markers, styles, mode, banner, toggle. */
export function undoChapter(doc: Document): void {
  clearRender(doc);
  doc.getElementById(STYLE_ID)?.remove();
  doc.getElementById(TOGGLE_ID)?.remove();
  doc.documentElement.removeAttribute(MODE_ATTR);
  clearBanner(doc);
}
