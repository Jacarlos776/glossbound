export interface Novel {
  id: string;
  title: string;
  termCount: number;
  pendingTerms: number;
  createdAt: string;
  lastTranslatedAt: string | null;
}

export interface GlossaryEntry {
  id: string;
  name: string;
  chinese: string;
  description: string;
  alternatives: string[];
  category: string;
  chapter_first_seen: number;
  chapter_last_seen: number;
  status: 'pending' | 'active';
  created_at: string;
}

export interface PageInfo {
  novelTitle: string;
  chapterTitle: string;
  paragraphs: string[];
  chapterUrl: string;
}

export interface TranslationResult {
  translatedParagraphs: string[];
  newTerms: GlossaryEntry[];
  model: string;
  glossaryTermsUsed?: number;
}

export interface AppState {
  currentNovel: string | null;
  autoTranslate: boolean;
  pageInfo: PageInfo | null;
  novel?: Novel;
}

export interface TranslatedChapterCache {
  [novelKey: string]: string[];
}

// ─── Provider types ────────────────────────────────────────────

export type ProviderType = 'openai-compat' | 'gemini';

export interface ProviderConfig {
  type: ProviderType;
  apiKey: string;
  model: string;
  baseUrl?: string;
}

export interface LocalSettings {
  providers: Record<string, ProviderConfig>;
  activeProvider: string;
}

export const BUILTIN_PROVIDER_PRESETS: Record<string, ProviderConfig> = {
  'opencode-go': {
    type: 'openai-compat',
    apiKey: '',
    model: 'deepseek-v4-pro',
    baseUrl: 'https://opencode.ai/zen/go/v1',
  },
  openrouter: {
    type: 'openai-compat',
    apiKey: '',
    model: 'deepseek/deepseek-v4-flash-free',
    baseUrl: 'https://openrouter.ai/api/v1',
  },
  openai: {
    type: 'openai-compat',
    apiKey: '',
    model: 'gpt-4o-mini',
    baseUrl: 'https://api.openai.com/v1',
  },
  groq: {
    type: 'openai-compat',
    apiKey: '',
    model: 'llama-3.1-8b-instant',
    baseUrl: 'https://api.groq.com/openai/v1',
  },
  gemini: {
    type: 'gemini',
    apiKey: '',
    model: 'gemini-2.5-flash',
  },
};

export interface GlossaryStore {
  [novelId: string]: GlossaryEntry[];
}

// ─── LLM Provider interface ─────────────────────────────────────

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  supportsStructuredOutput: boolean;
  supportsStreaming: boolean;
  contextWindow: number;
  recommended?: boolean;
}

export interface TranslateParams {
  paragraphs: string[];
  glossary: GlossaryEntry[];
  context: { previous?: string; next?: string };
  targetLang: string;
}

export interface TranslationChunk {
  paragraphIndex: number;
  text: string;
  done: boolean;
  newTerms?: GlossaryEntry[];
  confidence?: number;
}

export interface LLMProvider {
  readonly name: string;
  readonly supportsStreaming: boolean;
  readonly supportsStructuredOutput: boolean;
  readonly recommendedModels: ModelInfo[];

  translate(params: TranslateParams): AsyncGenerator<TranslationChunk>;
  getModels(): Promise<ModelInfo[]>;
  validateConfig(config: ProviderConfig): boolean;
}

// ─── Streaming message types ────────────────────────────────────

export interface StreamTranslateRequest {
  type: 'STREAM_TRANSLATE';
  payload: {
    novelId: string;
    novelTitle: string;
    chapterTitle: string;
    paragraphs: string[];
    chapterUrl: string;
  };
}

export interface StreamTranslateChunk {
  type: 'TRANSLATION_CHUNK';
  paragraphIndex: number;
  text: string;
  done: boolean;
}

export interface StreamTranslateDone {
  type: 'TRANSLATION_DONE';
  newTerms: GlossaryEntry[];
  model: string;
}

export interface StreamTranslateError {
  type: 'TRANSLATION_ERROR';
  message: string;
}

export type PortMessage =
  | { type: 'GET_PAGE_INFO' }
  | { type: 'START_TRANSLATE' }
  | { type: 'APPLY_TRANSLATION'; paragraphs: string[] }
  | { type: 'UNDO_TRANSLATION' }
  | StreamTranslateChunk
  | StreamTranslateDone
  | StreamTranslateError;
