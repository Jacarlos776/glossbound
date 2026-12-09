import type {
  GlossaryEntry,
  LocalSettings,
  ProviderConfig,
  LLMProvider,
  GlossaryStore,
} from '../types';

import { getActiveProvider, createProvider } from './api';

function filterGlossary(chapterText: string, entries: GlossaryEntry[]): GlossaryEntry[] {
  if (!entries || entries.length === 0) return [];
  return entries.filter((e) => {
    if (e.status !== 'active') return false;
    const chinese = e.chinese || '';
    return chinese.length > 0 && chapterText.includes(chinese);
  });
}

function newTermsToGlossaryEntries(
  terms: Array<{
    name: string;
    chinese: string;
    description?: string;
    alternatives?: string[];
    category?: string;
  }>,
): GlossaryEntry[] {
  const now = new Date().toISOString();
  return terms
    .filter((t) => t.name && t.chinese)
    .map((t) => ({
      id: `term_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name: t.name,
      chinese: t.chinese,
      description: t.description || '',
      alternatives: t.alternatives || [],
      category: t.category || 'concept',
      chapter_first_seen: 0,
      chapter_last_seen: 0,
      status: 'pending' as const,
      created_at: now,
    }));
}

export function mergeGlossaryTerms(
  existing: GlossaryEntry[],
  newTerms: GlossaryEntry[],
): GlossaryEntry[] {
  const existingChinese = new Set(existing.map((e) => e.chinese));
  const toAdd = newTerms.filter((t) => !existingChinese.has(t.chinese));
  return [...existing, ...toAdd];
}

async function loadLocalGlossary(novelId: string): Promise<GlossaryEntry[]> {
  const data = await chrome.storage.local.get(['localGlossary']);
  const store: GlossaryStore = data.localGlossary || {};
  return store[novelId] || [];
}

async function saveLocalGlossary(novelId: string, entries: GlossaryEntry[]): Promise<void> {
  const data = await chrome.storage.local.get(['localGlossary']);
  const store: GlossaryStore = data.localGlossary || {};
  store[novelId] = entries;
  await chrome.storage.local.set({ localGlossary: store });
}

async function hasLocalKeys(): Promise<boolean> {
  const data = await chrome.storage.local.get(['providerSettings']);
  const settings: LocalSettings = data.providerSettings || {
    providers: {},
    activeProvider: 'opencode-go',
  };
  const config = settings.providers[settings.activeProvider];
  return !!config?.apiKey;
}

async function resolveProviderConfig(): Promise<{
  settings: LocalSettings;
  config: ProviderConfig;
} | null> {
  const data = await chrome.storage.local.get(['providerSettings']);
  const settings: LocalSettings = data.providerSettings || {
    providers: {},
    activeProvider: 'opencode-go',
  };
  const config = settings.providers[settings.activeProvider];
  if (!config?.apiKey) return null;
  return { settings, config };
}

export async function canUseLocalLLM(): Promise<boolean> {
  return hasLocalKeys();
}

interface TranslateFullResult {
  translatedParagraphs: string[];
  newTerms: GlossaryEntry[];
  model: string;
}

export async function translateLocally(params: {
  novelId: string;
  novelTitle: string;
  chapterTitle: string;
  paragraphs: string[];
  chapterUrl: string;
}): Promise<TranslateFullResult> {
  const providerInfo = await resolveProviderConfig();
  if (!providerInfo) {
    throw new Error('No local API keys configured. Add keys in Settings.');
  }

  const { config } = providerInfo;
  const provider = createProvider(config);

  const localGlossary = await loadLocalGlossary(params.novelId);
  const chapterText = params.paragraphs.join('\n');
  const filteredGlossary = filterGlossary(chapterText, localGlossary);

  const context = {
    previous: undefined as string | undefined,
    next: undefined as string | undefined,
  };

  const result: string[] = [];
  const allNewTerms: GlossaryEntry[] = [];

  for await (const chunk of provider.translate({
    paragraphs: params.paragraphs,
    glossary: filteredGlossary,
    context,
    targetLang: 'English',
  })) {
    result[chunk.paragraphIndex] = chunk.text;
    if (chunk.newTerms && chunk.newTerms.length > 0) {
      const entries = newTermsToGlossaryEntries(
        chunk.newTerms.map((t) => ({
          name: t.name,
          chinese: t.chinese,
          description: t.description || '',
          alternatives: t.alternatives,
          category: t.category || 'concept',
        })),
      );
      allNewTerms.push(...entries);
    }
  }

  const translatedParagraphs = result.filter(Boolean);

  if (translatedParagraphs.length === 0) {
    throw new Error('Translation returned no paragraphs');
  }

  if (translatedParagraphs.length !== params.paragraphs.length) {
    console.warn(
      `Paragraph count mismatch: expected ${params.paragraphs.length}, got ${translatedParagraphs.length}`,
    );
  }

  if (allNewTerms.length > 0) {
    const merged = mergeGlossaryTerms(localGlossary, allNewTerms);
    await saveLocalGlossary(params.novelId, merged);
  }

  return {
    translatedParagraphs,
    newTerms: allNewTerms,
    model: config.model,
  };
}

export async function getProviderForStreaming(): Promise<{
  provider: LLMProvider;
  config: ProviderConfig;
} | null> {
  const providerInfo = await resolveProviderConfig();
  if (!providerInfo) return null;
  return {
    provider: createProvider(providerInfo.config),
    config: providerInfo.config,
  };
}

export { filterGlossary, getActiveProvider, loadLocalGlossary, saveLocalGlossary };
