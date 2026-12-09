import type { GlossaryEntry, GlossaryStore } from '../types';

const STORAGE_KEY = 'localGlossary';

async function loadAll(): Promise<GlossaryStore> {
  const data = await chrome.storage.local.get([STORAGE_KEY]);
  return (data[STORAGE_KEY] as GlossaryStore) || {};
}

async function saveAll(store: GlossaryStore): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: store });
}

async function loadEntryCounts(): Promise<Record<string, { total: number; pending: number }>> {
  const store = await loadAll();
  const counts: Record<string, { total: number; pending: number }> = {};
  for (const [id, entries] of Object.entries(store)) {
    counts[id] = {
      total: entries.length,
      pending: entries.filter((e) => e.status === 'pending').length,
    };
  }
  return counts;
}

export async function getGlossary(
  novelId: string,
  filters?: { search?: string; status?: string; category?: string },
): Promise<{ entries: GlossaryEntry[]; total: number }> {
  const store = await loadAll();
  const allEntries = store[novelId] || [];

  let entries = allEntries;

  if (filters?.search) {
    const q = filters.search.toLowerCase();
    entries = entries.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.chinese.includes(q) ||
        e.description.toLowerCase().includes(q),
    );
  }

  if (filters?.status) {
    entries = entries.filter((e) => e.status === filters.status);
  }

  if (filters?.category) {
    entries = entries.filter((e) => e.category === filters.category);
  }

  return { entries, total: allEntries.length };
}

export async function updateTerm(
  novelId: string,
  termId: string,
  updates: Record<string, unknown>,
): Promise<GlossaryEntry | null> {
  const store = await loadAll();
  const entries = store[novelId] || [];
  const idx = entries.findIndex((e) => e.id === termId);
  if (idx === -1) return null;

  const allowed = new Set(['name', 'chinese', 'description', 'alternatives', 'category', 'status']);
  for (const key of Object.keys(updates)) {
    if (allowed.has(key)) {
      (entries[idx] as unknown as Record<string, unknown>)[key] = updates[key];
    }
  }

  store[novelId] = entries;
  await saveAll(store);
  return entries[idx];
}

export async function deleteTerm(novelId: string, termId: string): Promise<boolean> {
  const store = await loadAll();
  const entries = store[novelId];
  if (!entries) return false;

  const idx = entries.findIndex((e) => e.id === termId);
  if (idx === -1) return false;

  entries.splice(idx, 1);
  store[novelId] = entries;
  await saveAll(store);
  return true;
}

export async function approveAll(novelId: string): Promise<number> {
  const store = await loadAll();
  const entries = store[novelId];
  if (!entries) return 0;

  let count = 0;
  for (const entry of entries) {
    if (entry.status === 'pending') {
      entry.status = 'active';
      count++;
    }
  }

  store[novelId] = entries;
  await saveAll(store);
  return count;
}

export async function addTerms(novelId: string, newTerms: GlossaryEntry[]): Promise<void> {
  const store = await loadAll();
  const entries = store[novelId] || [];
  const existingChinese = new Set(entries.map((e) => e.chinese));

  for (const term of newTerms) {
    if (!existingChinese.has(term.chinese)) {
      entries.push(term);
      existingChinese.add(term.chinese);
    }
  }

  store[novelId] = entries;
  await saveAll(store);
}

export async function deleteNovelGlossary(novelId: string): Promise<void> {
  const store = await loadAll();
  delete store[novelId];
  await saveAll(store);
}

export { loadEntryCounts };
