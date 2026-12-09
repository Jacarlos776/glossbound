import { matchSiteRule } from './site-rules';

/**
 * Which glossary a page belongs to (D76). Known sites with a book-id
 * pattern map to `${site}:${bookId}` with no user step. Everything else
 * uses a binding the user makes once per book: the chapter URL minus its
 * last path segment, which on most novel sites is the book's folder.
 */
export type NovelIdentity =
  | { kind: 'known'; novelId: string; siteName: string }
  | { kind: 'binding'; bindingKey: string; siteName: string | null };

export function identifyNovel(url: string): NovelIdentity {
  const u = new URL(url);
  const rule = matchSiteRule(url);
  if (rule?.name && rule.bookIdPattern) {
    const m = u.pathname.match(new RegExp(rule.bookIdPattern));
    if (m?.[1]) return { kind: 'known', novelId: `${rule.name}:${m[1]}`, siteName: rule.name };
  }
  return { kind: 'binding', bindingKey: bookPrefix(u), siteName: rule?.name ?? null };
}

/** origin + path without its last segment: https://site/book/12/345.html -> https://site/book/12/ */
export function bookPrefix(u: URL): string {
  const dir = u.pathname.replace(/[^/]*$/, '');
  return `${u.origin}${dir || '/'}`;
}

/** Stable per-chapter key for "already mined": URL without hash. */
export function chapterKeyFor(url: string): string {
  const u = new URL(url);
  u.hash = '';
  return u.toString();
}

const CN_DIGITS: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};
const CN_UNITS: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 万: 10000 };

/** 十二 -> 12, 一百零五 -> 105, 两千三百 -> 2300. Returns null if not a numeral. */
export function parseChineseNumber(s: string): number | null {
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  let total = 0;
  let section = 0;
  let digit = 0;
  for (const ch of s) {
    if (ch in CN_DIGITS) {
      digit = CN_DIGITS[ch]!;
    } else if (ch in CN_UNITS) {
      const unit = CN_UNITS[ch]!;
      if (unit === 10000) {
        total += (section + digit) * unit;
        section = 0;
      } else {
        section += (digit || 1) * unit;
      }
      digit = 0;
    } else {
      return null;
    }
  }
  return total + section + digit;
}

/** Chapter number from a title like 第十二章 / 第12章 / 第105回; null when absent. */
export function chapterNumberFromTitle(title: string): number | null {
  const m = title.match(/第\s*([0-9０-９零〇一二两三四五六七八九十百千万]+)\s*[章节回话]/);
  if (!m) return null;
  const raw = m[1]!.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0));
  return parseChineseNumber(raw);
}
