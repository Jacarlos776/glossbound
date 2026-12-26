import { storage } from 'wxt/utils/storage';
import { DEFAULT_BATCH_SIZE, type BatchSize, type ProviderId } from '@glossbound/core';

import {
  activeLlm,
  resolveProviderSettings,
  type ActiveLlm,
  type SavedProviders,
} from './llm-settings';
import type { DebugEntry } from './debug-log';

/** Paragraphs per translation request, or the whole chapter in one request. */
export type BatchSetting = BatchSize;
export const BATCH_OPTIONS: BatchSetting[] = ['chapter', 16, 8];

/** The Gemini key from before providers existed; read as Gemini's fallback. */
export const apiKeyItem = storage.defineItem<string>('local:apiKey', { defaultValue: '' });
export const providerItem = storage.defineItem<ProviderId>('local:provider', {
  defaultValue: 'gemini',
});
export const providersItem = storage.defineItem<SavedProviders>('local:providers', {
  defaultValue: {},
});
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

/** One provider's settings, with Gemini's older key and the baked key as fallbacks. */
export async function getProviderSettings(id: ProviderId) {
  const [saved, legacy] = await Promise.all([providersItem.getValue(), apiKeyItem.getValue()]);
  return resolveProviderSettings(id, saved, legacy, BAKED_API_KEY);
}

/** The provider translations go to right now. */
export async function getActiveLlm(): Promise<ActiveLlm> {
  const id = await providerItem.getValue();
  return activeLlm(id, await getProviderSettings(id));
}

/** Which version of the privacy notice the reader agreed to; 0 = none yet. */
export const consentItem = storage.defineItem<number>('local:consent', { defaultValue: 0 });

/** Debug mode: record every model call and error. Kept across extension reloads. */
export const debugItem = storage.defineItem<boolean>('local:debug', { defaultValue: false });
export const debugLogItem = storage.defineItem<DebugEntry[]>('local:debugLog', {
  defaultValue: [],
});

/** Popup reopened mid-run: which tabs are translating right now. */
export const runningTabsItem = storage.defineItem<number[]>('session:runningTabs', {
  defaultValue: [],
});
