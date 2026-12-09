import type {
  LLMProvider,
  ModelInfo,
  TranslateParams,
  TranslationChunk,
  ProviderConfig,
  GlossaryEntry,
} from '../../types';

const RECOMMENDED_MODELS: ModelInfo[] = [
  {
    id: 'gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    provider: 'gemini',
    supportsStructuredOutput: true,
    supportsStreaming: true,
    contextWindow: 1048576,
    recommended: true,
  },
  {
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    provider: 'gemini',
    supportsStructuredOutput: true,
    supportsStreaming: true,
    contextWindow: 1048576,
  },
  {
    id: 'gemini-2.0-flash',
    name: 'Gemini 2.0 Flash',
    provider: 'gemini',
    supportsStructuredOutput: true,
    supportsStreaming: true,
    contextWindow: 1048576,
  },
];

export class GeminiProvider implements LLMProvider {
  readonly name = 'gemini';
  readonly supportsStreaming = true;
  readonly supportsStructuredOutput = true;
  readonly recommendedModels = RECOMMENDED_MODELS;

  private apiKey: string;
  private model: string;

  constructor(config: ProviderConfig) {
    this.apiKey = config.apiKey;
    this.model = config.model;
  }

  validateConfig(config: ProviderConfig): boolean {
    return !!(config.apiKey && config.model);
  }

  async getModels(): Promise<ModelInfo[]> {
    return this.recommendedModels;
  }

  async *translate(params: TranslateParams): AsyncGenerator<TranslationChunk> {
    const prompt = buildFullPrompt(params);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:streamGenerateContent?key=${this.apiKey}&alt=sse`;

    const body = {
      contents: [
        {
          parts: [{ text: prompt }],
        },
      ],
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 4096,
      },
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Gemini API error ${res.status}: ${text.slice(0, 200)}`);
    }

    if (!res.body) {
      throw new Error('No response body for streaming');
    }

    const parsedParagraphs: Set<number> = new Set();
    let jsonBuffer = '';

    const decoder = new TextDecoder();
    const reader = res.body.getReader();

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        jsonBuffer += chunk;

        const lines = jsonBuffer.split('\n');
        jsonBuffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data: ')) continue;

          const data = trimmed.slice(6);
          try {
            const parsed = JSON.parse(data) as {
              candidates?: Array<{
                content?: { parts?: Array<{ text?: string }> };
              }>;
            };

            const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
            if (!text) continue;

            const json = tryPartialParse(text);
            if (!json || !Array.isArray(json.paragraphs)) continue;

            for (let i = 0; i < json.paragraphs.length; i++) {
              if (!parsedParagraphs.has(i) && json.paragraphs[i]) {
                parsedParagraphs.add(i);
                yield {
                  paragraphIndex: i,
                  text: json.paragraphs[i] as string,
                  done: false,
                };
              }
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
}

function buildFullPrompt(params: TranslateParams): string {
  const glossaryText = formatGlossary(params.glossary);

  const contextBlock: string[] = [];
  if (params.context.previous) {
    contextBlock.push(`Previous paragraph (original Chinese):\n${params.context.previous}`);
  }
  if (params.context.next) {
    contextBlock.push(`Next paragraph (original Chinese):\n${params.context.next}`);
  }

  const numbered = params.paragraphs.map((p, i) => `<p${i}>${p}</p${i}>`).join('\n\n');

  return [
    'You are a professional Chinese-to-English translator specializing in xianxia web novels.',
    '',
    'Translate the following paragraphs maintaining the style and tone of the original.',
    'Keep proper names (people, places, sects) in their standard romanized form.',
    'Use established English translations for cultivation terms from the glossary.',
    '',
    '[GLOSSARY — use these EXACT English translations]',
    glossaryText,
    '',
    'For Chinese cultivation terms NOT in the glossary, translate them into descriptive',
    'English and include them in new_terms with a description and alternatives.',
    '',
    ...contextBlock,
    '',
    `Translate these ${params.paragraphs.length} paragraph(s):`,
    '',
    numbered,
    '',
    'Return ONLY a valid JSON object (no markdown fences, no other text):',
    '{',
    '  "paragraphs": ["translated 1", ...],',
    '  "new_terms": [',
    '    {',
    '      "name": "Abyss Water",',
    '      "chinese": "坎水",',
    '      "description": "Water of the Kan trigram...",',
    '      "alternatives": ["Chasm Water", "Deep Water"],',
    '      "category": "technique"',
    '    }',
    '  ]',
    '}',
    '',
    'IMPORTANT: The paragraphs array must have EXACTLY the same number of',
    `entries as the input paragraphs (${params.paragraphs.length}), in the same order.`,
  ].join('\n');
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

function tryPartialParse(text: string): Record<string, unknown> | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
