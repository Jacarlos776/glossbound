import type { Novel } from '../types';

import { slugify } from './utils';

const STORAGE_KEY = 'localNovels';

interface LocalNovelStore {
  [id: string]: {
    title: string;
    createdAt: string;
    lastTranslatedAt: string | null;
  };
}

async function loadAll(): Promise<LocalNovelStore> {
  const data = await chrome.storage.local.get([STORAGE_KEY]);
  return (data[STORAGE_KEY] as LocalNovelStore) || {};
}

async function saveAll(store: LocalNovelStore): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: store });
}

export async function listLocalNovels(): Promise<Novel[]> {
  const store = await loadAll();
  return Object.entries(store).map(([id, novel]) => ({
    id,
    title: novel.title,
    termCount: 0,
    pendingTerms: 0,
    createdAt: novel.createdAt,
    lastTranslatedAt: novel.lastTranslatedAt,
  }));
}

export async function createLocalNovel(title: string): Promise<Novel> {
  const store = await loadAll();
  let id = slugify(title) || 'untitled';

  if (store[id]) {
    let counter = 1;
    while (store[`${id}-${counter}`]) {
      counter++;
    }
    id = `${id}-${counter}`;
  }

  const now = new Date().toISOString();
  store[id] = { title, createdAt: now, lastTranslatedAt: null };
  await saveAll(store);

  return {
    id,
    title,
    termCount: 0,
    pendingTerms: 0,
    createdAt: now,
    lastTranslatedAt: null,
  };
}

export async function getLocalNovel(id: string): Promise<Novel | null> {
  const store = await loadAll();
  const novel = store[id];
  if (!novel) return null;
  return {
    id,
    title: novel.title,
    termCount: 0,
    pendingTerms: 0,
    createdAt: novel.createdAt,
    lastTranslatedAt: novel.lastTranslatedAt,
  };
}

export async function renameLocalNovel(id: string, newTitle: string): Promise<Novel | null> {
  const store = await loadAll();
  if (!store[id]) return null;
  store[id].title = newTitle;
  await saveAll(store);
  return {
    id,
    title: newTitle,
    termCount: 0,
    pendingTerms: 0,
    createdAt: store[id].createdAt,
    lastTranslatedAt: store[id].lastTranslatedAt,
  };
}

export async function deleteLocalNovel(id: string): Promise<boolean> {
  const store = await loadAll();
  if (!store[id]) return false;
  delete store[id];
  await saveAll(store);
  return true;
}

export async function touchLocalNovel(id: string): Promise<void> {
  const store = await loadAll();
  if (store[id]) {
    store[id].lastTranslatedAt = new Date().toISOString();
    await saveAll(store);
  }
}
