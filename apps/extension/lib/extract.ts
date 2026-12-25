import type { PageInfo } from './messages';
import {
  getContainerSelectors,
  getSiteSelectors,
  matchSiteRule,
  type SiteRule,
} from './site-rules';
import { getMainContainer, isInLowPriorityArea } from './smart-content';
import { decodeEntities, needsTranslation, SHORT_LINE } from './utils';

// Ported from the previous prototype (diagnosed, working), adapted: the
// public API returns paragraph TEXTS (render is container-level in P5, so
// callers no longer need element refs).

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

/** "下一章" and other navigation: every bit of the text sits inside links. */
function isOnlyLinks(el: Element): boolean {
  const rest = el.cloneNode(true) as Element;
  const links = rest.querySelectorAll('a');
  if (links.length === 0) return false;
  links.forEach((a) => a.remove());
  return !/[\p{L}\p{N}]/u.test(rest.textContent || '');
}

// ─── Path A: Site-specific selectors ──────────────────────────

function extractViaSelectors(root: Element, rule: SiteRule): Paragraph[] {
  const selectors = getSiteSelectors(rule);
  const containerSelectors = getContainerSelectors(rule);

  for (const selector of selectors) {
    const nodes = root.querySelectorAll(selector);
    for (const node of nodes) {
      const paragraphs = extractParagraphsFromContainer(node, rule);
      if (paragraphs.length >= 3) return paragraphs;
    }
  }

  for (const sel of containerSelectors) {
    const container = root.querySelector(sel);
    if (container) {
      const paragraphs = extractParagraphsFromContainer(container, rule);
      if (paragraphs.length >= 3) return paragraphs;
    }
  }

  return [];
}

function extractParagraphsFromContainer(container: Element, rule: SiteRule): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  const excludeSelectors = rule.noTranslateSelectors || [];

  const blockChildren = container.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote');

  if (blockChildren.length >= 3) {
    let index = 0;
    for (const child of blockChildren) {
      if (!isValidNode(child)) continue;
      let excluded = false;
      for (const exSel of excludeSelectors) {
        if (child.closest?.(exSel)) {
          excluded = true;
          break;
        }
      }
      if (excluded) continue;
      const text = getTextContent(child);
      if (text.length < SHORT_LINE && isOnlyLinks(child)) continue;
      if (!needsTranslation(text)) continue;
      paragraphs.push({ element: child, text, index: index++, priority: 0 });
    }
    return paragraphs;
  }

  const parts = splitByBr(container, excludeSelectors);
  let index = 0;
  for (const part of parts) {
    const text = part.trim();
    if (!needsTranslation(text)) continue;

    const wrapper = document.createElement('span');
    wrapper.textContent = text;
    paragraphs.push({ element: wrapper, text, index: index++, priority: 0 });
  }
  return paragraphs;
}

/**
 * Lines of a chapter that uses <br> between them. Text inside inline tags
 * (bold, italics, links, ...) belongs to its line; block elements, ads and
 * hidden elements do not, and neither does a line made only of links.
 */
function splitByBr(container: Element, excludeSelectors: string[]): string[] {
  const results: string[] = [];
  let current = '';
  /** The same line without its link text, to spot navigation. */
  let outsideLinks = '';

  const flush = () => {
    const t = current.trim();
    if (t && (current === outsideLinks || /[\p{L}\p{N}]/u.test(outsideLinks))) results.push(t);
    current = '';
    outsideLinks = '';
  };

  const isStoryInline = (el: Element): boolean =>
    el.tagName !== 'INS' &&
    !BLOCK_TAGS.has(el.tagName) &&
    isValidNode(el) &&
    !el.querySelector('script, style, ins, iframe') &&
    !excludeSelectors.some((sel) => el.matches(sel)) &&
    getComputedStyle(el).display !== 'none';

  const walk = (parent: Element, inLink: boolean) => {
    for (const node of parent.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent || '';
        if (text.includes('　')) flush();
        current += text;
        if (!inLink) outsideLinks += text;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as Element;
        if (el.tagName === 'BR') flush();
        else if (isStoryInline(el)) walk(el, inLink || el.tagName === 'A');
      }
    }
  };
  walk(container, false);
  flush();
  return results;
}

// ─── Path B: Smart content detection ──────────────────────────

/**
 * On unknown sites a short line may be a menu label. It is story text when it
 * sits beside a full-length line with the same tag, outside navigation areas.
 */
function isShortStoryLine(el: Element, seen: WeakMap<Element, Map<string, boolean>>): boolean {
  const parent = el.parentElement;
  if (!parent || isOnlyLinks(el) || isInLowPriorityArea(el)) return false;
  const byTag = seen.get(parent) ?? new Map<string, boolean>();
  seen.set(parent, byTag);
  let result = byTag.get(el.tagName);
  if (result === undefined) {
    result = Array.from(parent.children).some((sibling) => {
      if (sibling.tagName !== el.tagName || isOnlyLinks(sibling)) return false;
      const text = getTextContent(sibling);
      return text.length >= SHORT_LINE && needsTranslation(text);
    });
    byTag.set(el.tagName, result);
  }
  return result;
}

function extractViaSmartDetection(root: Document): Paragraph[] {
  const container = getMainContainer(root);

  const allParagraphs: Paragraph[] = [];
  const longLineParents = new WeakMap<Element, Map<string, boolean>>();
  let index = 0;

  for (const tag of BLOCK_TAGS) {
    const elements = container.querySelectorAll(tag.toLowerCase());
    for (const el of elements) {
      if (!isValidNode(el)) continue;
      if (hasBlockChild(el) && !hasMainlyInlineContent(el)) continue;
      if (isDuplicatedChild(allParagraphs, el)) continue;

      const text = getTextContent(el);
      if (!needsTranslation(text)) continue;
      if (text.length < SHORT_LINE && !isShortStoryLine(el, longLineParents)) continue;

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

// ─── Public API ───────────────────────────────────────────────

function extractParagraphs(): Paragraph[] {
  const url = window.location.href;
  const rule = matchSiteRule(url);

  if (rule) {
    const result = extractViaSelectors(document.body, rule);
    if (result.length >= 3) return result;
  }

  return extractViaSmartDetection(document);
}

/** Paragraph texts for the translation pipeline (element refs stay internal). */
export function extractParagraphTexts(): string[] {
  return extractParagraphs().map((p) => p.text);
}

const CONTENT_SELECTORS = [
  '#nr1',
  'div.txtnav',
  '#chaptercontent',
  '#content',
  '.content',
  '.txtnav',
];

/**
 * The node render() hides and siblings against. Rule containers first,
 * then generic selectors, then smart detection. Null = nothing renderable.
 */
export function findChapterContainer(): Element | null {
  const rule = matchSiteRule(window.location.href);
  if (rule) {
    for (const sel of getContainerSelectors(rule)) {
      const el = document.querySelector(sel);
      if (el) return el;
    }
  }

  for (const sel of CONTENT_SELECTORS) {
    const el = document.querySelector(sel);
    if (el) return el;
  }

  const main = getMainContainer(document);
  if (main === (document as unknown as Element)) return null;
  if (main === document.body || main === document.documentElement) return null;
  return main;
}

export function extractNovelTitle(): string {
  const el = document.querySelector('div.booknav2 h1');
  if (el) return el.textContent?.trim() || '';

  const breadcrumb = document.querySelector('.breadcrumb, .booknav1');
  if (breadcrumb) {
    const links = breadcrumb.querySelectorAll('a');
    const second = links[1];
    if (links.length >= 2 && second) return second.textContent?.trim() || '';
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
        const prevLink = i > 0 ? links[i - 1] : undefined;
        const prevText = prevLink?.textContent?.trim() ?? '';
        if (links[i] === tocLink && i > 0 && prevText.length > 0 && prevText.length < 30) {
          return prevText;
        }
      }
    }
  }

  let title = document.title || '';
  const sepPatterns = [' - 69', '_69', '|69', '-69', '—69', '_', ' | '];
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

export function getPageInfo(): PageInfo {
  return {
    url: window.location.href,
    novelTitle: extractNovelTitle(),
    chapterTitle: extractChapterTitle(),
    paragraphs: extractParagraphTexts(),
  };
}
