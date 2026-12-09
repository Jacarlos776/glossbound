import { describe, expect, it } from 'vitest';

import { DEFAULT_MODEL, STATIC_GEMINI_MODELS, mergeLiveModels } from './models';

describe('mergeLiveModels', () => {
  it('maps live ids, drops dupes, keeps recommended flag', () => {
    const models = mergeLiveModels(
      ['gemini-3.5-flash-lite', 'gemini-3.5-flash-lite', 'gemini-2.0-flash'],
      STATIC_GEMINI_MODELS,
    );
    expect(models.map((m) => m.id)).toEqual(['gemini-3.5-flash-lite', 'gemini-2.0-flash']);
    expect(models[0]?.recommended).toBe(true);
    // NOTE: the caller (listModels) strips the "models/" prefix before merging.
  });

  it('marks the default model recommended when present unprefixed', () => {
    const models = mergeLiveModels(
      ['gemini-3.5-flash-lite', 'gemini-2.5-flash'],
      STATIC_GEMINI_MODELS,
    );
    const dflt = models.find((m) => m.id === DEFAULT_MODEL);
    expect(dflt?.recommended).toBe(true);
    expect(models).toHaveLength(2);
  });

  it('falls back to statics on an empty live set', () => {
    expect(mergeLiveModels([], STATIC_GEMINI_MODELS)).toEqual(STATIC_GEMINI_MODELS);
  });

  it('preserves the saved id when the live list omits it', () => {
    const models = mergeLiveModels(['some-new-model'], STATIC_GEMINI_MODELS, 'gemini-2.5-flash');
    expect(models.map((m) => m.id)).toContain('gemini-2.5-flash');
  });
});
