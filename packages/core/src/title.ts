import { generateJson, type LlmEndpoint, type LlmUsage } from './llm';

/**
 * Plain English title for a novel, asked once per novel by the extension
 * (D76; logged as call kind 'title'). Kept apart from the translation
 * prompt so the experiment prompts in Appendix A stay unchanged.
 */
export function buildTitlePrompt(title: string): string {
  return [
    'Translate this Chinese webnovel title into plain English.',
    'Keep it short, like a published English title.',
    '',
    `Title: ${title}`,
    '',
    'Return only JSON: {"title": "..."}',
  ].join('\n');
}

export async function translateTitle(params: {
  apiKey: string;
  model: string;
  endpoint?: LlmEndpoint;
  title: string;
}): Promise<{ title: string | null; usage: LlmUsage; latencyMs: number }> {
  const r = await generateJson({
    ...params,
    prompt: buildTitlePrompt(params.title),
    temperature: 0.3,
    step: 'title',
    timeoutMs: 60_000,
  });
  const t = (r.json as { title?: unknown } | null)?.title;
  return {
    title: typeof t === 'string' && t.trim() ? t.trim() : null,
    usage: r.usage,
    latencyMs: r.latencyMs,
  };
}
