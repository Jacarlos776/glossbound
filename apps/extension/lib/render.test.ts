import { beforeEach, describe, expect, it } from 'vitest';

import type { RenderTerm } from './messages';
import {
  MODE_ATTR,
  PARTIAL_ATTR,
  SOURCE_ATTR,
  STYLE_ID,
  TOGGLE_ID,
  TRANS_ATTR,
  findTermSpans,
  getMode,
  markInterrupted,
  renderChapter,
  setMode,
  showBanner,
  undoChapter,
} from './render';

const BODY = [
  '<nav>Menu stuff here</nav>',
  '<div id="content"><p>甲。内容很长很长很长。</p><p>乙。内容很长很长很长。</p></div>',
  '<footer>Footer stuff here</footer>',
].join('');

const TERMS: RenderTerm[] = [
  { zh: '石小白', en: 'Shi Xiaobai', category: 'person' },
  { zh: '星辰学院', en: 'Starlight Academy', category: 'place' },
  { zh: '白夜', en: 'Bai Ye', category: 'person' },
];

let before: string;

beforeEach(() => {
  document.head.innerHTML = '<title>T</title>';
  document.body.innerHTML = BODY;
  document.documentElement.removeAttribute(MODE_ATTR);
  before = document.getElementById('content')!.outerHTML;
});

const content = () => document.getElementById('content')!;
const input = (paragraphs: string[], title: string | null = 'Chapter 12: The Third Option') => ({
  title,
  paragraphs,
  terms: TERMS,
});

describe('findTermSpans', () => {
  it('finds whole-word, case-insensitive renderings without overlaps', () => {
    const text = 'Bai Ye met shi xiaobai at Starlight Academy. Bai Yes is not a match.';
    expect(findTermSpans(text, TERMS).map((s) => text.slice(s.start, s.end))).toEqual([
      'Bai Ye',
      'shi xiaobai',
      'Starlight Academy',
    ]);
  });

  it('prefers the longer rendering where two overlap', () => {
    const terms: RenderTerm[] = [
      { zh: '学院', en: 'Academy', category: 'place' },
      { zh: '星辰学院', en: 'Starlight Academy', category: 'place' },
    ];
    const text = 'the Starlight Academy gate';
    expect(findTermSpans(text, terms).map((s) => s.term.zh)).toEqual(['星辰学院']);
  });
});

describe('renderChapter / undoChapter', () => {
  it('adds title, byline and paragraphs as a sibling and hides the source', () => {
    renderChapter(document, content(), input(['Shi Xiaobai stared.', 'Plain text.']));
    const holder = document.querySelector(`[${TRANS_ATTR}]`)!;
    expect(content().hasAttribute(SOURCE_ATTR)).toBe(true);
    expect(holder.previousElementSibling).toBe(content());
    expect(holder.querySelector('.sp-title')!.textContent).toBe('Chapter 12: The Third Option');
    expect(holder.querySelector('.sp-byline')!.textContent).toBe(
      'Translated by Glossbound · 3 glossary terms applied',
    );
    expect([...holder.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      'Shi Xiaobai stared.',
      'Plain text.',
    ]);
    expect(getMode(document)).toBe('translated');
  });

  it('underlines terms with a zh → en · category tooltip', () => {
    renderChapter(document, content(), input(['Bai Ye waited by Starlight Academy.']));
    const spans = [...document.querySelectorAll('.sp-term')];
    expect(spans.map((s) => s.textContent)).toEqual(['Bai Ye', 'Starlight Academy']);
    expect(spans[1]!.getAttribute('data-sp-tip')).toBe('星辰学院 → Starlight Academy · place');
    expect(document.querySelector(`[${TRANS_ATTR}] p`)!.textContent).toBe(
      'Bai Ye waited by Starlight Academy.',
    );
  });

  it('uses the source column: same side margins, padding and max width', () => {
    content().setAttribute(
      'style',
      'max-width: 900px; margin-left: 12px; margin-right: 12px; padding-left: 8px; padding-right: 8px',
    );
    renderChapter(document, content(), input(['A.']));
    renderChapter(document, content(), input(['B.'])); // re-render measures the source again
    const holder = document.querySelector<HTMLElement>(`[${TRANS_ATTR}]`)!;
    expect(holder.style.maxWidth).toBe('900px');
    expect(holder.style.marginLeft).toBe('12px');
    expect(holder.style.paddingRight).toBe('8px');
  });

  it('is idempotent: re-render leaves one translation container and one toggle', () => {
    renderChapter(document, content(), input(['A.']));
    renderChapter(document, content(), input(['B.']));
    expect(document.querySelectorAll(`[${TRANS_ATTR}]`)).toHaveLength(1);
    expect(document.querySelectorAll(`#${TOGGLE_ID}`)).toHaveLength(1);
  });

  it('switches modes from the page toggle and from setMode', () => {
    renderChapter(document, content(), input(['A.']));
    const [en, orig] = [...document.querySelectorAll<HTMLButtonElement>(`#${TOGGLE_ID} button`)];
    orig!.click();
    expect(getMode(document)).toBe('original');
    expect(orig!.getAttribute('aria-pressed')).toBe('true');
    setMode(document, 'translated');
    expect(en!.getAttribute('aria-pressed')).toBe('true');
  });

  it('ignores setMode before anything is rendered', () => {
    setMode(document, 'original');
    expect(getMode(document)).toBeNull();
  });

  it('undo restores the source byte-identically and clears all traces', () => {
    renderChapter(document, content(), input(['A.']));
    showBanner(document, 'x');
    undoChapter(document);
    expect(content().outerHTML).toBe(before);
    expect(document.querySelector(`[${TRANS_ATTR}]`)).toBeNull();
    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(document.getElementById(TOGGLE_ID)).toBeNull();
    expect(getMode(document)).toBeNull();
  });

  it('never interprets translated text or titles as markup', () => {
    renderChapter(document, content(), input(['<img src=x onerror=alert(1)>'], '<b>t</b>'));
    expect(document.querySelector(`[${TRANS_ATTR}] img`)).toBeNull();
    expect(document.querySelector(`[${TRANS_ATTR}] b`)).toBeNull();
    expect(document.querySelector(`[${TRANS_ATTR}] p`)!.textContent).toBe(
      '<img src=x onerror=alert(1)>',
    );
  });

  it('omits the title when there is none and says "term" for one', () => {
    renderChapter(document, content(), { title: null, paragraphs: ['A.'], terms: [TERMS[0]!] });
    expect(document.querySelector('.sp-title')).toBeNull();
    expect(document.querySelector('.sp-byline')!.textContent).toMatch(/1 glossary term applied$/);
  });
});

describe('partial renders', () => {
  const partial = (paragraphs: string[]) =>
    renderChapter(document, content(), { ...input(paragraphs), partial: true });
  const shown = () => [...document.querySelectorAll(`[${TRANS_ATTR}] p`)].map((p) => p.textContent);
  const byline = () => document.querySelector('.sp-byline')!.textContent;

  it('adds paragraphs in place and keeps the reader on the original if they chose it', () => {
    partial(['One.']);
    const first = document.querySelector(`[${TRANS_ATTR}] p`);
    expect(byline()).toMatch(/is translating/);
    setMode(document, 'original');
    partial(['One.', 'Two.']);
    renderChapter(document, content(), input(['One.', 'Two.', 'Three.']));
    expect(shown()).toEqual(['One.', 'Two.', 'Three.']);
    expect(document.querySelector(`[${TRANS_ATTR}] p`)).toBe(first);
    expect(getMode(document)).toBe('original');
    expect(byline()).toMatch(/3 glossary terms applied$/);
    expect(document.querySelector(`[${PARTIAL_ATTR}]`)).toBeNull();
  });

  it('keeps text on screen through a retry, then drops leftovers and adds underlines', () => {
    renderChapter(document, content(), {
      ...input(['Bai Ye.', 'B.', 'C.']),
      terms: [],
      partial: true,
    });
    partial(['Bai Ye.']);
    expect(shown()).toEqual(['Bai Ye.', 'B.', 'C.']);
    renderChapter(document, content(), input(['Bai Ye.', 'B2.']));
    expect(shown()).toEqual(['Bai Ye.', 'B2.']);
    expect(document.querySelectorAll('.sp-term')).toHaveLength(1);
  });

  it('says so when the translation stops partway, and only then', () => {
    partial(['One.']);
    markInterrupted(document);
    expect(byline()).toMatch(/stopped early/);
    expect(shown()).toEqual(['One.']);
    renderChapter(document, content(), input(['One.']));
    markInterrupted(document);
    expect(byline()).toMatch(/^Translated by/);
  });
});
