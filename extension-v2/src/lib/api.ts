import type { LLMProvider, ProviderConfig } from '../types';

import { OpenAICompatProvider } from './providers/openai-compat';
import { GeminiProvider } from './providers/gemini';

const providerCache = new Map<string, LLMProvider>();

export function createProvider(config: ProviderConfig): LLMProvider {
  const cacheKey = `${config.type}:${config.model}:${config.baseUrl || ''}`;

  const cached = providerCache.get(cacheKey);
  if (cached) return cached;

  let provider: LLMProvider;

  switch (config.type) {
    case 'gemini':
      provider = new GeminiProvider(config);
      break;
    case 'openai-compat':
    default:
      provider = new OpenAICompatProvider(config);
      break;
  }

  providerCache.set(cacheKey, provider);
  return provider;
}

export function clearProviderCache(): void {
  providerCache.clear();
}

export async function getActiveProvider(): Promise<LLMProvider | null> {
  const data = await chrome.storage.local.get(['providerSettings']);
  const settings = data.providerSettings;
  if (!settings?.activeProvider) return null;

  const config = settings.providers?.[settings.activeProvider];
  if (!config?.apiKey || !config?.model) return null;

  return createProvider(config);
}
