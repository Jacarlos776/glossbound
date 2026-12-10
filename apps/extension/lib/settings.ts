import { storage } from 'wxt/utils/storage';
import { DEFAULT_BATCH_SIZE, type BatchSize } from '@glossbound/core';

/** Paragraphs per translation request, or the whole chapter in one request. */
export type BatchSetting = BatchSize;
export const BATCH_OPTIONS: BatchSetting[] = ['chapter', 16, 8];

export const apiKeyItem = storage.defineItem<string>('local:apiKey', { defaultValue: '' });
export const batchSizeItem = storage.defineItem<BatchSetting>('local:batchSize', {
  defaultValue: DEFAULT_BATCH_SIZE,
});

/**
 * Rater build (D65 A8): `WXT_GEMINI_API_KEY=... npm run build` bakes the
 * study key in, so SUS testers need no key of their own. Anyone holding the
 * build can extract it; revoke the key after the study.
 */
export const BAKED_API_KEY: string =
  (import.meta.env.WXT_GEMINI_API_KEY as string | undefined) ?? '';

/** The user's own key wins; the baked study key is the fallback. */
export async function getApiKey(): Promise<string> {
  return (await apiKeyItem.getValue()).trim() || BAKED_API_KEY;
}

/** Popup reopened mid-run: which tabs are translating right now. */
export const runningTabsItem = storage.defineItem<number[]>('session:runningTabs', {
  defaultValue: [],
});
