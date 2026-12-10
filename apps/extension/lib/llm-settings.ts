import {
  checkProviderSettings,
  providerBaseUrl,
  providerEndpoint,
  providerPreset,
  type LlmEndpoint,
  type ProviderId,
  type ProviderSettings,
} from '@glossbound/core';

/** Saved settings, one entry per provider, so switching back keeps the old key. */
export type SavedProviders = Partial<Record<ProviderId, ProviderSettings>>;

/**
 * A provider's settings as the form and the translator see them. Gemini
 * falls back to the key saved before providers existed, then to a key baked
 * into the build.
 */
export function resolveProviderSettings(
  id: ProviderId,
  saved: SavedProviders,
  legacyGeminiKey: string,
  bakedGeminiKey: string,
): ProviderSettings {
  const s = saved[id];
  const fallbackKey = id === 'gemini' ? legacyGeminiKey.trim() || bakedGeminiKey : '';
  return {
    apiKey: s?.apiKey.trim() || fallbackKey,
    model: s?.model.trim() || providerPreset(id).defaultModel,
    baseUrl: s?.baseUrl ?? '',
  };
}

export interface ActiveLlm {
  provider: ProviderId;
  name: string;
  apiKey: string;
  model: string;
  endpoint: LlmEndpoint;
  /** What still needs filling in, or null when ready to translate. */
  missing: string | null;
}

export function activeLlm(id: ProviderId, settings: ProviderSettings): ActiveLlm {
  return {
    provider: id,
    name: providerPreset(id).name,
    apiKey: settings.apiKey.trim(),
    model: settings.model.trim(),
    endpoint: providerEndpoint(id, settings),
    missing: checkProviderSettings(id, settings),
  };
}

/**
 * The host-permission pattern the extension needs to call a provider, or
 * null for Gemini (granted in the manifest). Match patterns cannot name a
 * port, so `http://localhost:11434` becomes `http://localhost/*`.
 */
export function originPattern(id: ProviderId, settings: ProviderSettings): string | null {
  if (id === 'gemini') return null;
  try {
    const u = new URL(providerBaseUrl(id, settings));
    return `${u.protocol}//${u.hostname}/*`;
  } catch {
    return null;
  }
}
