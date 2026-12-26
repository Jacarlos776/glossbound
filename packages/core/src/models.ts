export interface ModelInfo {
  id: string;
  name: string;
  contextWindow: number;
  recommended?: boolean;
}

/** Gemini model used until the reader picks another in Settings. */
export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

/**
 * Static fallback shown only when the live models.list call fails.
 * Deliberately short: no dead or unverified IDs. The live list is
 * the source of truth whenever the network allows.
 */
export const STATIC_GEMINI_MODELS: ModelInfo[] = [
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash Lite',
    contextWindow: 1048576,
    recommended: true,
  },
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', contextWindow: 1048576 },
];

/**
 * Merge a live models.list id set over the static fallback.
 * Pure function (no chrome/fetch) so it is unit-testable.
 * - Empty live set (should not normally happen) -> fallback copy.
 * - Unknown live ids are listed by id with contextWindow 0.
 * - The currently-saved id is preserved even if the live list omits it,
 *   so a saved config never renders as a blank select.
 */
export function mergeLiveModels(
  liveIds: string[],
  fallback: ModelInfo[],
  currentId: string = DEFAULT_MODEL,
): ModelInfo[] {
  const unique = [...new Set(liveIds.filter(Boolean))];
  if (unique.length === 0) return [...fallback];
  const models: ModelInfo[] = unique.map(
    (id) => fallback.find((f) => f.id === id) ?? { id, name: id, contextWindow: 0 },
  );
  if (!unique.includes(currentId)) {
    const known = fallback.find((f) => f.id === currentId);
    if (known) models.push(known);
  }
  return models;
}
