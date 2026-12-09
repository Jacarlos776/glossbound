// Minimal text helpers for the extractor. (The previous prototype had
// more here — escapeHtml/hashText/slugify were unused on this path and
// were dropped; slugify lives in @glossbound/core.)

/** Regex-entity decode (no DOM needed, jsdom-safe). */
export function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/** Heuristic: mostly-CJK text needs translation; mostly-Latin does not. */
export function needsTranslation(text: string, targetLang = 'en'): boolean {
  if (!text || text.length < 10) return false;

  const latinChars = (text.match(/[a-zA-Z]/g) || []).length;
  const totalChars = text.replace(/\s/g, '').length;

  if (totalChars === 0) return false;

  if (targetLang === 'en') {
    return latinChars / totalChars < 0.5;
  }

  return true;
}
