import { findContentElement } from './extractor';

let originalParagraphs: string[] = [];
let translationCache: string[] = [];
let isOriginalShown = false;
const BATCH_SIZES = [5, 10, 20, 30];

export function getBatchSize(batchIndex: number): number {
  if (batchIndex < BATCH_SIZES.length) return BATCH_SIZES[batchIndex];
  return BATCH_SIZES[BATCH_SIZES.length - 1];
}

export function applyBatch(paragraphs: string[], isFirst: boolean): void {
  const contentEl = findContentElement();
  if (!contentEl) return;

  if (isFirst) {
    contentEl.innerHTML = '';
  }

  for (const text of paragraphs) {
    const p = document.createElement('p');
    p.textContent = text;
    contentEl.appendChild(p);
  }
}

export function toggleTranslation(): void {
  const contentEl = findContentElement();
  if (!contentEl) return;

  const paragraphs = contentEl.querySelectorAll('p');
  if (isOriginalShown) {
    for (let i = 0; i < Math.min(paragraphs.length, translationCache.length); i++) {
      paragraphs[i].textContent = translationCache[i];
    }
  } else {
    translationCache = Array.from(paragraphs).map((p) => p.textContent || '');
    for (let i = 0; i < Math.min(paragraphs.length, originalParagraphs.length); i++) {
      paragraphs[i].textContent = originalParagraphs[i];
    }
  }
  isOriginalShown = !isOriginalShown;
}

export function isShowingOriginal(): boolean {
  return isOriginalShown;
}

export function resetTranslationState(): void {
  originalParagraphs = [];
  translationCache = [];
  isOriginalShown = false;
}

export function setOriginalParagraphs(texts: string[]): void {
  originalParagraphs = [...texts];
}

export function appendToTranslationCache(texts: string[]): void {
  translationCache.push(...texts);
}

export function getOriginalParagraphs(): string[] {
  return originalParagraphs;
}

export function getTranslationCache(): string[] {
  return translationCache;
}

export function undoTranslation(): void {
  const contentEl = findContentElement();
  if (!contentEl) return;

  if (originalParagraphs.length > 0) {
    const paragraphs = contentEl.querySelectorAll('p');
    if (paragraphs.length > 0 && paragraphs.length === originalParagraphs.length) {
      for (let i = 0; i < paragraphs.length; i++) {
        paragraphs[i].textContent = originalParagraphs[i];
      }
    }
  }

  resetTranslationState();
}
