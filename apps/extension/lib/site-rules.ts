export interface SiteRule {
  name?: string;
  hostname: string | string[];
  regex?: string | string[];
  selectors?: string[];
  containerSelectors?: string | string[];
  noTranslateSelectors?: string[];
  blockElements?: string[];
  detectLanguage?: boolean;
  iframeContainer?: string;
  /**
   * Regex with one capture group for the site's book id in a chapter URL.
   * When it matches, the glossary is keyed `${name}:${id}` automatically;
   * otherwise the user picks a novel as on an unknown site.
   */
  bookIdPattern?: string;
}

// Ported from the previous prototype (diagnosed, working). Add new sites
// here as the rater pool reports them; smart detection covers the rest.
const SITE_RULES: SiteRule[] = [
  {
    name: '69shuba',
    hostname: [
      '69shu.com',
      'www.69shu.com',
      '69shuba.com',
      'www.69shuba.com',
      '69shuba.tw',
      'www.69shuba.tw',
    ],
    containerSelectors: ['div.txtnav', '#txt', '#nr1'],
    // Chapter pages: /txt/<bookId>/<chapterId>; book pages: /book/<bookId>.htm.
    // From the URL shapes the old prototype targeted; check on a live page.
    bookIdPattern: '/(?:txt|book)/(\\d+)',
    noTranslateSelectors: [
      '#txtright',
      '.bottom-ad',
      '.page1',
      '#baocuo',
      'script',
      'ins',
      'h1',
      '.txtinfo',
    ],
  },
  {
    name: 'novelupdates-forum',
    hostname: ['forum.novelupdates.com'],
    containerSelectors: '.messageContent article, .message .messageContent',
    blockElements: ['P', 'H1', 'H2', 'H3', 'LI', 'BLOCKQUOTE'],
  },
  {
    name: 'wuxiaworld',
    hostname: ['wuxiaworld.com', 'www.wuxiaworld.com'],
    selectors: ['.chapter-content p', '.fr-view p', '#chapter-content p'],
  },
];

export function matchSiteRule(url: string): SiteRule | null {
  const urlObj = new URL(url);
  const hostname = urlObj.hostname;
  const urlWithoutSearch = urlObj.origin + urlObj.pathname;

  for (const rule of SITE_RULES) {
    if (rule.hostname) {
      const hosts = Array.isArray(rule.hostname) ? rule.hostname : [rule.hostname];
      if (hosts.includes(hostname)) return rule;
    }
    if (rule.regex) {
      const regexes = Array.isArray(rule.regex) ? rule.regex : [rule.regex];
      for (const regex of regexes) {
        if (new RegExp(regex).test(urlWithoutSearch)) return rule;
      }
    }
  }

  return null;
}

export function getSiteSelectors(rule: SiteRule): string[] {
  if (rule.selectors && rule.selectors.length > 0) {
    return rule.selectors;
  }
  return [];
}

export function getContainerSelectors(rule: SiteRule): string[] {
  if (!rule.containerSelectors) return [];
  return Array.isArray(rule.containerSelectors)
    ? rule.containerSelectors
    : [rule.containerSelectors];
}
