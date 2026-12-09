import type {
  LLMProvider,
  ModelInfo,
  TranslateParams,
  TranslationChunk,
  ProviderConfig,
  GlossaryEntry,
} from '../../types';

export interface RawNewTerm {
  name: string;
  chinese: string;
  description?: string;
  alternatives?: string[];
  category?: string;
}

interface StreamJsonResponse {
  paragraphs: string[];
  new_terms: RawNewTerm[];
  confidence?: number;
}

const RECOMMENDED_MODELS: ModelInfo[] = [
  {
    id: 'gpt-4o-mini',
    name: 'GPT-4o Mini',
    provider: 'openai',
    supportsStructuredOutput: true,
    supportsStreaming: true,
    contextWindow: 128000,
    recommended: true,
  },
  {
    id: 'gpt-4o',
    name: 'GPT-4o',
    provider: 'openai',
    supportsStructuredOutput: true,
    supportsStreaming: true,
    contextWindow: 128000,
  },
  {
    id: 'gpt-3.5-turbo',
    name: 'GPT-3.5 Turbo',
    provider: 'openai',
    supportsStructuredOutput: true,
    supportsStreaming: true,
    contextWindow: 16385,
  },
];

export class OpenAICompatProvider implements LLMProvider {
  readonly name: string;
  readonly supportsStreaming = true;
  readonly supportsStructuredOutput = true;
  readonly recommendedModels = RECOMMENDED_MODELS;

  private baseUrl: string;
  private apiKey: string;
  private model: string;

  constructor(config: ProviderConfig) {
    this.apiKey = config.apiKey;
    this.model = config.model;
    this.baseUrl = config.baseUrl || 'https://api.openai.com/v1';
    this.name = this.resolveName();
  }

  private resolveName(): string {
    if (this.baseUrl.includes('openrouter.ai')) return 'openrouter';
    if (this.baseUrl.includes('groq.com')) return 'groq';
    if (this.baseUrl.includes('openai.com')) return 'openai';
    return 'openai-compat';
  }

  validateConfig(config: ProviderConfig): boolean {
    return !!(config.apiKey && config.model);
  }

  async getModels(): Promise<ModelInfo[]> {
    return this.recommendedModels;
  }

  async *translate(params: TranslateParams): AsyncGenerator<TranslationChunk> {
    const resolved = await this.buildResolvedUrl();
    const url = `${resolved.replace(/\/+$/, '')}/chat/completions`;
    const { system, user } = buildPrompt(params);

    const body: Record<string, unknown> = {
      model: this.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature: 0.3,
      max_tokens: 4096,
      stream: true,
    };

    const supportsJsonMode = resolved.includes('openai.com') || resolved.includes('openrouter.ai');

    if (supportsJsonMode) {
      body.response_format = { type: 'json_object' };
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.apiKey}`,
    };

    if (resolved.includes('openrouter.ai') || resolved.includes('openrouter.ai/api/v1')) {
      headers['HTTP-Referer'] = 'https://xianxia-translator.local';
      headers['X-Title'] = 'Xianxia Translator';
    }

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`API error ${res.status}: ${text.slice(0, 200)}`);
    }

    if (!res.body) {
      throw new Error('No response body for streaming');
    }

    let buffer = '';
    const decoder = new TextDecoder();
    const reader = res.body.getReader();

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        buffer += chunk;

        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data: ')) continue;

          const data = trimmed.slice(6);
          if (data === '[DONE]') continue;

          try {
            const parsed = JSON.parse(data) as {
              choices?: Array<{ delta?: { content?: string } }>;
            };
            const content = parsed.choices?.[0]?.delta?.content;
            if (!content) continue;

            const completions = tryExtractCompletions(content);
            for (const completion of completions) {
              yield completion;
            }
          } catch {
            /* skip malformed chunks */
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  private async buildResolvedUrl(): Promise<string> {
    if (this.baseUrl) return this.baseUrl;
    const data = await chrome.storage.local.get(['providerSettings']);
    const settings = data.providerSettings;
    const config = settings?.providers?.[settings?.activeProvider];
    return config?.baseUrl || 'https://api.openai.com/v1';
  }
}

function buildPrompt(params: TranslateParams): { system: string; user: string } {
  const glossaryText = formatGlossary(params.glossary);

  const system = `You are a professional Chinese-to-English translator specializing in xianxia web novels.

Translate the following paragraphs maintaining the style and tone of the original.
Keep proper names (people, places, sects) in their standard romanized form.
Use established English translations for cultivation terms from the glossary.

[GLOSSARY — use these EXACT English translations]
${glossaryText}

For Chinese cultivation terms NOT in the glossary, translate them into descriptive
English and include them in new_terms with a description and alternatives.

You MUST return valid JSON. Do not wrap in markdown fences.`;

  const numbered = params.paragraphs.map((p, i) => `<p${i}>${p}</p${i}>`).join('\n\n');

  const contextBlock: string[] = [];
  if (params.context.previous) {
    contextBlock.push(`Previous paragraph (original Chinese):\n${params.context.previous}`);
  }
  if (params.context.next) {
    contextBlock.push(`Next paragraph (original Chinese):\n${params.context.next}`);
  }

  const user = [
    ...contextBlock,
    '',
    `Translate these ${params.paragraphs.length} paragraph(s):`,
    '',
    numbered,
    '',
    `Return JSON: { "paragraphs": ["translated 1", ...], "new_terms": [{ "name": "...", "chinese": "...", "description": "...", "alternatives": [...], "category": "character|technique|realm|location|item|faction|event|concept" }] }`,
  ].join('\n');

  return { system, user };
}

function formatGlossary(entries: GlossaryEntry[]): string {
  if (!entries || entries.length === 0) return '(No established terms yet.)';

  const active = entries.filter((e) => e.status !== 'pending');
  if (active.length === 0) return '(No active glossary terms yet.)';

  return active
    .map((e) => {
      let line = `- ${e.name} (${e.chinese}) [${e.category || 'concept'}]`;
      if (e.description) line += `: ${e.description}`;
      return line;
    })
    .join('\n');
}

interface PendingCompletion {
  paragraphIndex: number;
  text: string;
  done: boolean;
}

let streamBuffer = '';
const parsedParagraphs: Set<number> = new Set();

function tryExtractCompletions(chunk: string): PendingCompletion[] {
  streamBuffer += chunk;
  const completions: PendingCompletion[] = [];

  const json = tryPartialParse(streamBuffer) as StreamJsonResponse | null;
  if (!json || !Array.isArray(json.paragraphs)) return completions;

  for (let i = 0; i < json.paragraphs.length; i++) {
    if (!parsedParagraphs.has(i) && json.paragraphs[i]) {
      parsedParagraphs.add(i);
      completions.push({
        paragraphIndex: i,
        text: json.paragraphs[i] as string,
        done: false,
      });
    }
  }

  if (json.paragraphs.length > 0 && completions.length === 0) {
    completedChunkSpan.emitOnce(json);
  }

  return completions;
}

let completedChunkSpan: {
  emitted: boolean;
  emitOnce: (json: StreamJsonResponse) => void;
} = {
  emitted: false,
  emitOnce() {},
};

export function onStreamComplete(cb: (json: StreamJsonResponse) => void): void {
  completedChunkSpan = { emitted: false, emitOnce: cb };
}

export function resetStreamState(): void {
  streamBuffer = '';
  parsedParagraphs.clear();
  completedChunkSpan = { emitted: false, emitOnce() {} };
}

function tryPartialParse(json: string): Record<string, unknown> | null {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}
