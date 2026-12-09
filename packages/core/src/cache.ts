/**
 * Translation cache keys. FNV-1a 32-bit hex over model + the exact prompt.
 * The prompt already contains the paragraphs, the arm's glossary block and
 * the instructions, so any change to what the model would see is a miss and
 * an unchanged prompt is a hit, however the glossary grew elsewhere.
 * Collision risk is negligible at experiment scale.
 *
 * Benchmark runs pass no cache (Ch. 3: caching is disabled so token and call
 * counts reflect each arm's full cost); the extension uses one.
 */
export function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function hashPrompt(model: string, prompt: string): string {
  return fnv1a(JSON.stringify({ m: model, p: prompt }));
}

/** Read-before-send / write-after-success. Dexie adapter in the extension. */
export interface BatchCache {
  get(key: string): Promise<string[] | undefined>;
  put(key: string, texts: string[]): Promise<void>;
}

export class InMemoryBatchCache implements BatchCache {
  private map = new Map<string, string[]>();

  constructor(private cap: number = 500) {}

  async get(key: string): Promise<string[] | undefined> {
    const hit = this.map.get(key);
    return hit ? [...hit] : undefined;
  }

  async put(key: string, texts: string[]): Promise<void> {
    this.map.set(key, [...texts]);
    while (this.map.size > this.cap) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }
}
