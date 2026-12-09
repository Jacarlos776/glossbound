// Ported from the previous prototype (diagnosed, working).
// NOTE: offsetHeight-based visibility checks read 0 under jsdom, so this
// module is covered by the live-page demo, not unit tests.

const BLACKLIST_WORDS = [
  'comment',
  'footer',
  'nav',
  'sidebar',
  'aside',
  'menu',
  'widget',
  'related',
];

function checkBlacklist(el: Element | null, level: number): Element | null {
  if (!el || el === document.body) return null;
  const className = el.className;
  const id = el.id;
  const classStr = typeof className === 'string' ? className : '';
  const idStr = typeof id === 'string' ? id : '';

  const isBlacklisted = BLACKLIST_WORDS.some(
    (word) => classStr.toLowerCase().includes(word) || idStr.toLowerCase().includes(word),
  );
  if (isBlacklisted) return null;
  if (level > 0 && el.parentElement) {
    return checkBlacklist(el.parentElement, level - 1);
  }
  return el;
}

export function getMainContainer(root: Document | Element): Element {
  const numWordsOnPage = ((root as Element).textContent || '').match(/\S+/g)?.length || 0;
  if (numWordsOnPage === 0) return root as Element;

  let ps = (root as Element).querySelectorAll('p');
  if (ps.length === 0) {
    ps = (root as Element).querySelectorAll('div');
  }

  let pWithMostWords: Element = root as Element;
  let highestWordCount = 0;

  ps.forEach((p) => {
    const el = p as HTMLElement;
    if (!checkBlacklist(el, 3)) return;
    if (el.offsetHeight === 0) return;

    const wordCount = (el.textContent || '').match(/\S+/g)?.length || 0;
    if (wordCount > highestWordCount) {
      highestWordCount = wordCount;
      pWithMostWords = el;
    }
  });

  let selectedContainer: Element = pWithMostWords;
  let wordCountSelected = highestWordCount;

  while (
    wordCountSelected / numWordsOnPage < 0.4 &&
    selectedContainer !== (root as Element) &&
    selectedContainer.parentElement
  ) {
    selectedContainer = selectedContainer.parentElement;
    wordCountSelected = (selectedContainer.textContent || '').match(/\S+/g)?.length || 0;
  }

  if (selectedContainer.tagName === 'P' && selectedContainer.parentElement) {
    selectedContainer = selectedContainer.parentElement;
  }

  return selectedContainer;
}

export function isInLowPriorityArea(el: Element): boolean {
  const LOW_PRIORITY_TAGS = ['NAV', 'FOOTER', 'HEADER', 'ASIDE', 'MENU', 'MENUITEM'];
  let current: Element | null = el;
  while (current) {
    if (LOW_PRIORITY_TAGS.includes(current.tagName)) return true;
    const className = (current as HTMLElement).className || '';
    const id = current.id || '';
    const combined = `${className} ${id}`.toLowerCase();
    if (
      combined.includes('comment') ||
      combined.includes('sidebar') ||
      combined.includes('footer') ||
      combined.includes('nav')
    ) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}
