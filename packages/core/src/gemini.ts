import { STATIC_GEMINI_MODELS, mergeLiveModels, type ModelInfo } from './models';

// Zero chrome.* imports in this file by §6 decision: storage lives in the
// target adapters (wxt/storage in product, localStorage/file in harness).

export interface ModelListResult {
  models: ModelInfo[];
  /** false when the static fallback is shown (network/server failure). */
  live: boolean;
}

interface ModelsListResponse {
  models?: Array<{ name?: string }>;
}

/**
 * Live model list. Invalid keys (400/401/403) throw so the UI can say
 * "key rejected". Any other failure (offline, 5xx) returns the static
 * fallback with live:false instead of failing first-run.
 */
export async function listModels(apiKey: string, currentId?: string): Promise<ModelListResult> {
  if (!apiKey) throw new Error('Enter an API key first.');
  let res: Response;
  try {
    res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
      headers: { 'x-goog-api-key': apiKey },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { models: STATIC_GEMINI_MODELS, live: false };
  }
  if (!res.ok) {
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      const text = await res.text().catch(() => '');
      throw new Error(`Key rejected (HTTP ${res.status}): ${text.slice(0, 160)}`);
    }
    return { models: STATIC_GEMINI_MODELS, live: false };
  }
  const json = (await res.json()) as ModelsListResponse;
  const ids = (json.models ?? [])
    .map((m) => (m.name ?? '').replace(/^models\//, ''))
    .filter(Boolean);
  return { models: mergeLiveModels(ids, STATIC_GEMINI_MODELS, currentId), live: true };
}
