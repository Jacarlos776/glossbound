/**
 * The LLM services a reader can pick. Gemini has its own API; the rest are
 * OpenAI-compatible, so one client serves them all and "Custom" covers any
 * other compatible server (LM Studio, Groq, a self-hosted gateway).
 */
import { listModels } from './gemini';
import type { LlmEndpoint } from './llm';
import { DEFAULT_MODEL } from './models';
import { listOpenAiModels, trimBaseUrl } from './openai-compat';

export type ProviderId = 'gemini' | 'openai' | 'openrouter' | 'deepseek' | 'ollama' | 'custom';

export interface ProviderPreset {
  id: ProviderId;
  name: string;
  /** Fixed server address; empty for Custom, where the reader types one. */
  baseUrl: string;
  /** Local servers run without a key. */
  needsKey: boolean;
  /** Pre-filled model; empty means "pick one from the list". */
  defaultModel: string;
  /** Where to get a key, or how to set the server up. */
  help: string;
}

export const PROVIDERS: ProviderPreset[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    needsKey: true,
    defaultModel: DEFAULT_MODEL,
    help: 'Get a free key from Google AI Studio.',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    needsKey: true,
    defaultModel: '',
    help: 'Create a key at platform.openai.com.',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    needsKey: true,
    defaultModel: '',
    help: 'One key for models from many companies. Create it at openrouter.ai.',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    needsKey: true,
    defaultModel: 'deepseek-chat',
    help: 'Create a key at platform.deepseek.com.',
  },
  {
    id: 'ollama',
    name: 'Ollama (on this computer)',
    baseUrl: 'http://localhost:11434/v1',
    needsKey: false,
    defaultModel: '',
    help: 'Start Ollama with OLLAMA_ORIGINS=chrome-extension://* so the extension may call it.',
  },
  {
    id: 'custom',
    name: 'Other (OpenAI-compatible)',
    baseUrl: '',
    needsKey: false,
    defaultModel: '',
    help: 'Any server with an OpenAI-style /chat/completions endpoint.',
  },
];

export function providerPreset(id: ProviderId): ProviderPreset {
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0]!;
}

/** What the reader saved for one provider. */
export interface ProviderSettings {
  apiKey: string;
  model: string;
  /** Only used by Custom. */
  baseUrl?: string;
}

/** The server address calls go to: the preset's, or the reader's for Custom. */
export function providerBaseUrl(
  id: ProviderId,
  settings: Pick<ProviderSettings, 'baseUrl'>,
): string {
  const preset = providerPreset(id);
  return trimBaseUrl(preset.id === 'custom' ? (settings.baseUrl ?? '') : preset.baseUrl);
}

export function providerEndpoint(id: ProviderId, settings: ProviderSettings): LlmEndpoint {
  if (id === 'gemini') return { kind: 'gemini' };
  return { kind: 'openai', baseUrl: providerBaseUrl(id, settings), name: providerPreset(id).name };
}

/**
 * Check saved settings before use. Returns a message for the reader, or
 * null when they are complete.
 */
export function checkProviderSettings(id: ProviderId, settings: ProviderSettings): string | null {
  const preset = providerPreset(id);
  if (preset.needsKey && !settings.apiKey.trim()) return `Enter your ${preset.name} API key.`;
  if (id === 'custom') {
    const url = providerBaseUrl(id, settings);
    if (!url) return 'Enter the server address.';
    if (!/^https?:\/\/[^/]+/i.test(url))
      return 'The server address must start with http:// or https://.';
  }
  if (!settings.model.trim()) return 'Choose a model.';
  return null;
}

/**
 * Model ids the provider offers, for the picker. Throws when the key is
 * rejected or the server cannot be reached; may return [] when the server
 * does not list models (the reader can still type one).
 */
export async function listProviderModels(
  id: ProviderId,
  settings: ProviderSettings,
): Promise<string[]> {
  if (id === 'gemini') {
    const r = await listModels(settings.apiKey.trim(), settings.model || undefined);
    return r.models.map((m) => m.id);
  }
  return listOpenAiModels({
    baseUrl: providerBaseUrl(id, settings),
    name: providerPreset(id).name,
    apiKey: settings.apiKey.trim(),
  });
}
