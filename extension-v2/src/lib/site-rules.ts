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
}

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
    selectors: ['#nr1', '#chaptercontent', '#content', '.content', '.txtnav', 'div.txtnav'],
    containerSelectors: 'div.txtnav',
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
