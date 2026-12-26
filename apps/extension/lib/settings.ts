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

/** One provider's settings, with Gemini's older key as a fallback. */
export async function getProviderSettings(id: ProviderId) {
  const [saved, legacy] = await Promise.all([providersItem.getValue(), apiKeyItem.getValue()]);
  return resolveProviderSettings(id, saved, legacy);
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
