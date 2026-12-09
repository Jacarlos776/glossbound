import { matchSiteRule, getSiteSelectors, type SiteRule } from '../lib/site-rules';
import { getMainContainer, isInLowPriorityArea } from '../lib/smart-content';
import { decodeEntities, needsTranslation } from '../lib/utils';

const BLACKLIST_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'CODE',
  'PRE',
  'SVG',
  'MATH',
  'KBD',
  'SAMP',
  'VAR',
  'CANVAS',
  'VIDEO',
  'AUDIO',
  'IMG',
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'BUTTON',
  'FORM',
  'META',
  'LINK',
  'HEAD',
  'TITLE',
]);

const BLOCK_TAGS = new Set([
  'P',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'LI',
  'BLOCKQUOTE',
  'TD',
  'TH',
  'DIV',
  'ARTICLE',
  'SECTION',
  'FIGCAPTION',
  'CAPTION',
  'DD',
  'DT',
  'SUMMARY',
  'DETAILS',
]);

const MARKER_ATTR = 'data-xt-processed';
const SOURCE_MARKER = 'data-xt-source';

interface Paragraph {
  element: Element;
  text: string;
  index: number;
  priority: number;
}

function isValidNode(node: Element): boolean {
  if (node.hasAttribute(MARKER_ATTR)) return false;
  if (node.hasAttribute(SOURCE_MARKER)) return false;

  if (BLACKLIST_TAGS.has(node.tagName)) return false;

  const contentEditable = node.getAttribute('contenteditable');
  if (contentEditable === 'true') return false;

  if (node.classList.contains('notranslate')) return false;
  if (node.getAttribute('translate') === 'no') return false;

  let parent = node.parentElement;
  while (parent) {
    if (parent.hasAttribute(MARKER_ATTR)) return false;
    if (parent.hasAttribute(SOURCE_MARKER)) return false;
    parent = parent.parentElement;
  }

  const closer = node.closest?.('[data-xt-processed]');
  if (closer) return false;

  return true;
}

function hasBlockChild(el: Element): boolean {
  for (const child of el.children) {
    if (BLOCK_TAGS.has(child.tagName)) return true;
  }
  return false;
}

function hasMainlyInlineContent(el: Element): boolean {
  let inlineCount = 0;
  let blockCount = 0;
  for (const child of el.children) {
    if (BLOCK_TAGS.has(child.tagName)) {
      blockCount++;
    } else {
      inlineCount++;
    }
  }
  return inlineCount > blockCount * 2;
}

function isDuplicatedChild(selected: Paragraph[], candidate: Element): boolean {
  for (const item of selected) {
    if (item.element.contains(candidate)) return true;
    if (candidate.contains(item.element)) return true;
  }
  return false;
}

function getTextContent(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  const blacklisted = clone.querySelectorAll([...BLACKLIST_TAGS].join(','));
  blacklisted.forEach((b) => b.remove());
  return decodeEntities(clone.textContent || '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ─── Path A: Site-specific selectors ──────────────────────────

function extractViaSelectors(root: Element, rule: SiteRule): Paragraph[] {
  const selectors = getSiteSelectors(rule);
  if (selectors.length === 0) return [];

  const allParagraphs: Paragraph[] = [];
  let index = 0;

  for (const selector of selectors) {
    const nodes = root.querySelectorAll(selector);
    for (const node of nodes) {
      if (!isValidNode(node)) continue;
      if (isDuplicatedChild(allParagraphs, node)) continue;

      const text = getTextContent(node);
      if (text.length < 10) continue;
      if (!needsTranslation(text)) continue;

      allParagraphs.push({ element: node, text, index: index++, priority: 0 });
    }
  }

  return allParagraphs;
}

// ─── Path B: Smart content detection ──────────────────────────

function extractViaSmartDetection(root: Document): Paragraph[] {
  const container = getMainContainer(root);

  const allParagraphs: Paragraph[] = [];
  let index = 0;

  for (const tag of BLOCK_TAGS) {
    const elements = container.querySelectorAll(tag.toLowerCase());
    for (const el of elements) {
      if (!isValidNode(el)) continue;
      if (hasBlockChild(el) && !hasMainlyInlineContent(el)) continue;
      if (isDuplicatedChild(allParagraphs, el)) continue;

      const text = getTextContent(el);
      if (text.length < 10) continue;
      if (!needsTranslation(text)) continue;

      const priority = isInLowPriorityArea(el) ? 1 : 0;
      allParagraphs.push({ element: el, text, index: index++, priority });
    }
  }

  if (allParagraphs.length === 0) {
    const bodyText = getTextContent(container);
    if (bodyText.length > 50) {
      return [{ element: container, text: bodyText, index: 0, priority: 0 }];
    }
  }

  allParagraphs.sort((a, b) => a.priority - b.priority || a.index - b.index);
  return allParagraphs;
}

// ─── Orchestrator ─────────────────────────────────────────────

export function extractParagraphs(): Paragraph[] {
  const url = window.location.href;
  const rule = matchSiteRule(url);

  if (rule) {
    const result = extractViaSelectors(document.body, rule);
    if (result.length >= 3) return result;
  }

  return extractViaSmartDetection(document);
}

export function extractPageTexts(): string[] {
  return extractParagraphs().map((p) => p.text);
}

export function extractParagraphElements(): { text: string; element: Element }[] {
  return extractParagraphs().map((p) => ({ text: p.text, element: p.element }));
}

// ─── Page metadata extraction ─────────────────────────────────

const CONTENT_SELECTORS = [
  '#nr1',
  'div.txtnav',
  '#chaptercontent',
  '#content',
  '.content',
  '.txtnav',
];

export function extractNovelTitle(): string {
  const el = document.querySelector('div.booknav2 h1');
  if (el) return el.textContent?.trim() || '';

  const breadcrumb = document.querySelector('.breadcrumb, .booknav1');
  if (breadcrumb) {
    const links = breadcrumb.querySelectorAll('a');
    if (links.length >= 2) return links[1].textContent?.trim() || '';
  }

  const tocLink = document.querySelector('a[href*="dir"], a[href*="index"], a[href*="catalog"]');
  if (tocLink) {
    const prev = tocLink.previousElementSibling;
    if (
      prev &&
      prev.textContent &&
      prev.textContent.trim().length > 0 &&
      prev.textContent.trim().length < 30
    ) {
      return prev.textContent.trim();
    }
    const parent = tocLink.closest('div, nav, p');
    if (parent) {
      const links = parent.querySelectorAll('a');
      for (let i = 0; i < links.length; i++) {
        if (
          links[i] === tocLink &&
          i > 0 &&
          links[i - 1].textContent &&
          links[i - 1].textContent!.trim().length < 30
        ) {
          return links[i - 1].textContent!.trim();
        }
      }
    }
  }

  let title = document.title || '';
  const sepPatterns = [' - 69', '_69', '|69', '-69', '\u201469', '_', ' | '];
  for (const sep of sepPatterns) {
    if (title.includes(sep)) {
      const parts = title.split(sep);
      const novelPart = parts[parts.length - 2] || parts[0];
      if (novelPart && novelPart.trim().length > 1) {
        title = novelPart.trim();
        break;
      }
    }
  }
  title = title.replace(/第[一二三四五六七八九十百千\d]+[章节回].*/g, '').trim();
  title = title.replace(/^[\s\-–—|]+/, '').replace(/[\s\-–—|]+$/, '');
  return title || 'Unknown Novel';
}

export function extractChapterTitle(): string {
  const el = document.querySelector('#nr_title');
  if (el) return el.textContent?.trim() || '';

  const h1 = document.querySelector('h1');
  if (h1 && h1.textContent && h1.textContent.trim().length < 100) {
    return h1.textContent.trim();
  }

  return document.title.trim();
}

export function extractChapterUrl(): string {
  return window.location.href;
}

export function findContentElement(): Element | null {
  for (const sel of CONTENT_SELECTORS) {
    const el = document.querySelector(sel);
    if (el) return el;
  }
  return null;
}

export function getPageInfo() {
  return {
    novelTitle: extractNovelTitle(),
    chapterTitle: extractChapterTitle(),
    paragraphs: extractPageTexts(),
    chapterUrl: extractChapterUrl(),
  };
}
