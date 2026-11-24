/**
 * Витрина AI-генераций (ТЗ Т-4 + персист из плана 2026-10-15): записи
 * переживают F5 через localStorage-ключ `yume:feed` (макс 20 записей,
 * новые сверху). Использовать ТОЛЬКО через add/read API — прямого
 * мутирования массива нет.
 */

import type { ContentRating, ModelKind } from '@/constants/modelCatalog';

export interface GeneratedArt {
  id: string;
  prompt: string;
  modelId: string;
  rating: ContentRating;
  /** audio — музыка/озвучка из публичной галереи. */
  kind: ModelKind | 'audio';
  imageUrl: string;
  chargedY: number;
  createdAt: string; // ISO
  /** id строки user_files: по нему локальная работа склеивается с галереей. */
  fileId?: string;
  /** Работа из публичной галереи (прошла модерацию), а не локальная лента. */
  fromGallery?: boolean;
}

const MAX_FEED = 20;
const LS_FEED = 'yume:feed';

/** Восстановление ленты при загрузке страницы. Битый JSON игнорируем — лента просто пустая. */
function loadFeed(): GeneratedArt[] {
  try {
    const raw = window.localStorage.getItem(LS_FEED);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // грубая проверка формы: у записи должны быть id, createdAt и imageUrl
    return parsed.filter(
      (it): it is GeneratedArt =>
        typeof it === 'object' &&
        it !== null &&
        typeof (it as GeneratedArt).id === 'string' &&
        typeof (it as GeneratedArt).createdAt === 'string' &&
        typeof (it as GeneratedArt).imageUrl === 'string' &&
        typeof (it as GeneratedArt).prompt === 'string',
    );
  } catch {
    return []; // битый JSON не крашит сайт
  }
}

const store: { items: GeneratedArt[] } = { items: loadFeed() };
const listeners = new Set<(items: readonly GeneratedArt[]) => void>();

export function subscribeGenerations(listener: (items: readonly GeneratedArt[]) => void): () => void {
  listeners.add(listener);
  listener(store.items);
  return () => listeners.delete(listener);
}

export function getGenerations(): readonly GeneratedArt[] {
  return store.items;
}

export function addGeneration(art: Omit<GeneratedArt, 'id' | 'createdAt'>): GeneratedArt {
  const full: GeneratedArt = {
    ...art,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  store.items = [full, ...store.items].slice(0, MAX_FEED);
  try {
    window.localStorage.setItem(LS_FEED, JSON.stringify(store.items));
  } catch {
    // переполнение квоты (data-URI могут быть большими) не мешает основному потоку
  }
  listeners.forEach((l) => l(store.items));
  return full;
}

/**
 * Привязать локальную генерацию к строке user_files. Нужно, чтобы после
 * одобрения не показывать одну и ту же работу дважды: копию из галереи и
 * локальную копию с другим URL.
 */
export function setGenerationFileId(id: string, fileId: string): void {
  let changed = false;
  const items = store.items.map((item) => {
    if (item.id !== id || item.fileId === fileId) return item;
    changed = true;
    return { ...item, fileId };
  });
  if (!changed) return;
  store.items = items;
  try {
    window.localStorage.setItem(LS_FEED, JSON.stringify(store.items));
  } catch {
    /* квота localStorage не мешает дедупликации в памяти */
  }
  listeners.forEach((l) => l(store.items));
}

/** Очистка ленты из Настроек: сбрасывает и память, и localStorage. */
export function clearGenerations(): void {
  store.items = [];
  try {
    window.localStorage.removeItem(LS_FEED);
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l(store.items));
}
