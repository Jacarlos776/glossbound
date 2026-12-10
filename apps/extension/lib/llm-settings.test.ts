import { DEFAULT_MODEL } from '@glossbound/core';
import { describe, expect, it } from 'vitest';

import { activeLlm, originPattern, resolveProviderSettings } from './llm-settings';

describe('resolveProviderSettings', () => {
  it('keeps the Gemini key saved before providers existed, then the baked key', () => {
    expect(resolveProviderSettings('gemini', {}, ' old-key ', 'baked')).toEqual({
      apiKey: 'old-key',
      model: DEFAULT_MODEL,
      baseUrl: '',
    });
    expect(resolveProviderSettings('gemini', {}, '', 'baked').apiKey).toBe('baked');
    expect(
      resolveProviderSettings('gemini', { gemini: { apiKey: 'new', model: 'm' } }, 'old', 'baked'),
    ).toMatchObject({ apiKey: 'new', model: 'm' });
  });

  it('never gives the Gemini key to another provider', () => {
    expect(resolveProviderSettings('openai', {}, 'old-key', 'baked')).toEqual({
      apiKey: '',
      model: '',
      baseUrl: '',
    });
    expect(resolveProviderSettings('deepseek', {}, '', '').model).toBe('deepseek-chat');
  });
});

describe('activeLlm', () => {
  it('is ready when complete and says what is missing otherwise', () => {
    const ready = activeLlm('ollama', { apiKey: '', model: 'qwen3' });
    expect(ready.missing).toBeNull();
    expect(ready.endpoint).toMatchObject({ kind: 'openai', baseUrl: 'http://localhost:11434/v1' });
    expect(activeLlm('openai', { apiKey: '', model: 'x' }).missing).toBe(
      'Enter your OpenAI API key.',
    );
  });
});

describe('originPattern', () => {
  it('drops the port and path, and needs nothing for Gemini', () => {
    expect(originPattern('ollama', { apiKey: '', model: '' })).toBe('http://localhost/*');
    expect(originPattern('openrouter', { apiKey: '', model: '' })).toBe('https://openrouter.ai/*');
    expect(originPattern('gemini', { apiKey: '', model: '' })).toBeNull();
    expect(originPattern('custom', { apiKey: '', model: '', baseUrl: 'not a url' })).toBeNull();
  });
});
